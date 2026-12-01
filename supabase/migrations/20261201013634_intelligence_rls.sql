-- Phase 5: goals (savings pots) and the daily flows the health score and the
-- forecast are computed from. Permissions come from private.can() (ADR-013).

-- ---------------------------------------------------------------------------
-- Goals
-- ---------------------------------------------------------------------------

-- Sum of contributions to a goal (withdrawals are negative).
CREATE OR REPLACE FUNCTION private.goal_saved(p_goal_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(sum(c.amount_minor), 0)::bigint FROM public.goal_contributions c WHERE c.goal_id = p_goal_id
$$;

CREATE OR REPLACE FUNCTION private.validate_goal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_account public.accounts;
  v_saved bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(v_uid, NEW.created_by);
    IF v_uid IS NOT NULL THEN
      NEW.created_at := now();
      NEW.completed_at := NULL;
      NEW.archived_at := NULL;
    END IF;
  ELSIF NEW.household_id <> OLD.household_id OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
  END IF;
  NEW.updated_at := now();

  IF NEW.account_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.account_id IS DISTINCT FROM OLD.account_id) THEN
    SELECT * INTO v_account FROM public.accounts a WHERE a.id = NEW.account_id;
    IF v_account.type = 'credit_card' THEN
      RAISE EXCEPTION 'invalid_account' USING ERRCODE = '22023';
    END IF;
    IF v_account.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'account_archived' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Completion follows the saved amount: reached once, it keeps its date
  -- until the saved amount drops below the target again.
  IF TG_OP = 'UPDATE' THEN
    v_saved := private.goal_saved(NEW.id);
    IF v_saved >= NEW.target_minor THEN
      NEW.completed_at := coalesce(OLD.completed_at, now());
    ELSE
      NEW.completed_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER goals_validate
  BEFORE INSERT OR UPDATE ON public.goals
  FOR EACH ROW EXECUTE FUNCTION private.validate_goal();

CREATE OR REPLACE FUNCTION private.validate_goal_contribution()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_goal public.goals;
BEGIN
  NEW.user_id := coalesce(v_uid, NEW.user_id);
  IF v_uid IS NOT NULL THEN
    NEW.created_at := now();
  END IF;
  SELECT * INTO v_goal FROM public.goals g WHERE g.id = NEW.goal_id;
  IF v_goal.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'goal_archived' USING ERRCODE = '22023';
  END IF;
  -- A withdrawal cannot take more than the goal holds.
  IF NEW.amount_minor < 0 AND private.goal_saved(NEW.goal_id) + NEW.amount_minor < 0 THEN
    RAISE EXCEPTION 'insufficient_goal_balance' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER goal_contributions_validate
  BEFORE INSERT ON public.goal_contributions
  FOR EACH ROW EXECUTE FUNCTION private.validate_goal_contribution();

-- Touch the goal so its BEFORE UPDATE trigger recomputes completion.
CREATE OR REPLACE FUNCTION private.refresh_goal_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.goals SET updated_at = now()
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.goal_id ELSE NEW.goal_id END;
  RETURN NULL;
END;
$$;

CREATE TRIGGER goal_contributions_refresh_goal
  AFTER INSERT OR DELETE ON public.goal_contributions
  FOR EACH ROW EXECUTE FUNCTION private.refresh_goal_completion();

REVOKE EXECUTE ON FUNCTION
  private.goal_saved(uuid),
  private.validate_goal(),
  private.validate_goal_contribution(),
  private.refresh_goal_completion()
FROM PUBLIC;

REVOKE ALL ON TABLE public.goals, public.goal_contributions FROM anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.goals, public.goal_contributions TO authenticated;
GRANT UPDATE (name, icon, color, target_minor, target_date, account_id, paused_at, archived_at)
  ON TABLE public.goals TO authenticated;
GRANT DELETE ON TABLE public.goal_contributions TO authenticated;

CREATE POLICY goals_select_member ON public.goals
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY goals_insert_capable ON public.goals
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'goals.manage'));
CREATE POLICY goals_update_capable ON public.goals
  FOR UPDATE TO authenticated
  USING (private.can(household_id, 'goals.manage'))
  WITH CHECK (private.can(household_id, 'goals.manage'));

CREATE POLICY goal_contributions_select_member ON public.goal_contributions
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY goal_contributions_insert_capable ON public.goal_contributions
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'goals.contribute'));
-- Members undo their own contributions; owners can remove any.
CREATE POLICY goal_contributions_delete_author ON public.goal_contributions
  FOR DELETE TO authenticated USING (
    (user_id = (SELECT auth.uid()) AND private.can(household_id, 'goals.contribute'))
    OR private.can(household_id, 'goals.manage')
  );

-- ---------------------------------------------------------------------------
-- Daily income and expense (other members' private entries included as
-- amounts only), split into scheduled (recurring or installment) and the rest.
-- Feeds the health score, the forecast and the dashboard charts.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.daily_flows(p_household_id uuid, p_from date, p_to date)
RETURNS TABLE (
  day date, income_minor bigint, expense_minor bigint, scheduled_income_minor bigint, scheduled_expense_minor bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_to < p_from OR p_to - p_from > 800 THEN
    RAISE EXCEPTION 'invalid_range' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT t.occurred_on,
    coalesce(sum(t.amount_minor) FILTER (WHERE t.type = 'income'), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (WHERE t.type = 'expense'), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (
      WHERE t.type = 'income' AND (t.recurring_rule_id IS NOT NULL OR t.installment_plan_id IS NOT NULL)
    ), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (
      WHERE t.type = 'expense' AND (t.recurring_rule_id IS NOT NULL OR t.installment_plan_id IS NOT NULL)
    ), 0)::bigint
  FROM public.transactions t
  WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.type <> 'transfer'
    AND t.occurred_on BETWEEN p_from AND p_to
  GROUP BY t.occurred_on
  ORDER BY t.occurred_on;
END;
$$;

-- First day with any entry (for how much history the averages can use).
CREATE OR REPLACE FUNCTION public.first_entry_day(p_household_id uuid)
RETURNS date
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT min(t.occurred_on) FROM public.transactions t
          WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.type <> 'transfer');
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.daily_flows(uuid, date, date),
  public.first_entry_day(uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.daily_flows(uuid, date, date),
  public.first_entry_day(uuid)
TO authenticated;
