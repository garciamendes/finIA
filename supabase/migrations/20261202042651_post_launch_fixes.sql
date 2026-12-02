-- Post-launch fixes.
--
-- 1. Monthly rules that start on the last day of a month stay on the last day
--    of every month (Nov 30 -> Dec 31 -> Jan 31 -> Feb 28), so "rent at the end
--    of the month" is one rule. Other start days keep clamping as before
--    (Jan 31 -> Feb 28 -> Mar 31). Mirrors occurrenceDate() in
--    src/features/recurring/schedule.ts.
CREATE OR REPLACE FUNCTION private.recurrence_date(p_start date, p_frequency text, p_interval integer, p_n integer)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT (CASE
    WHEN p_frequency = 'weekly' THEN p_start + (7 * p_interval * p_n)
    WHEN p_frequency = 'monthly' AND p_start = (date_trunc('month', p_start) + interval '1 month - 1 day')::date
      THEN (date_trunc('month', p_start) + make_interval(months => p_interval * p_n + 1) - interval '1 day')::date
    WHEN p_frequency = 'monthly' THEN (p_start + make_interval(months => p_interval * p_n))::date
    WHEN p_frequency = 'yearly' THEN (p_start + make_interval(years => p_interval * p_n))::date
  END)::date
$$;

-- 2. Default categories follow the language the household was created in (the
--    UI language at that moment), not the profile's stored locale, which is
--    'en' until the person changes it in Settings.
-- A new four-argument overload; the three-argument version stays for older
-- callers and keeps using the profile's locale.
CREATE OR REPLACE FUNCTION public.create_household(p_name text, p_currency text, p_timezone text, p_locale text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_id uuid;
BEGIN
  INSERT INTO public.households (name, currency, timezone, created_by)
  VALUES (p_name, upper(p_currency), p_timezone, v_uid)
  RETURNING id INTO v_id;

  INSERT INTO public.household_members (household_id, user_id, role) VALUES (v_id, v_uid, 'owner');
  UPDATE public.profiles SET current_household_id = v_id WHERE id = v_uid;
  PERFORM private.seed_household_defaults(
    v_id,
    CASE WHEN p_locale IN ('en', 'pt-BR') THEN p_locale
         ELSE (SELECT p.locale FROM public.profiles p WHERE p.id = v_uid) END
  );
  PERFORM private.audit(v_id, 'household.created', NULL, jsonb_build_object('name', btrim(p_name)));
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_household(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_household(text, text, text, text) TO authenticated;

-- 3. Households created by a Portuguese speaker before this fix got English
--    defaults. Rename the defaults the household has not renamed yet.
UPDATE public.categories c
SET name = d.pt
FROM (VALUES
    ('expense', 'Housing', 'Moradia'),
    ('expense', 'Rent', 'Aluguel'),
    ('expense', 'Utilities', 'Contas da casa'),
    ('expense', 'Internet & phone', 'Internet e celular'),
    ('expense', 'Groceries', 'Mercado'),
    ('expense', 'Restaurants', 'Restaurantes'),
    ('expense', 'Transport', 'Transporte'),
    ('expense', 'Fuel', 'Combustível'),
    ('expense', 'Public transport', 'Transporte público'),
    ('expense', 'Ride-hailing', 'Aplicativos de corrida'),
    ('expense', 'Health', 'Saúde'),
    ('expense', 'Pharmacy', 'Farmácia'),
    ('expense', 'Health insurance', 'Plano de saúde'),
    ('expense', 'Education', 'Educação'),
    ('expense', 'Leisure', 'Lazer'),
    ('expense', 'Shopping', 'Compras'),
    ('expense', 'Subscriptions', 'Assinaturas'),
    ('expense', 'Personal care', 'Cuidados pessoais'),
    ('expense', 'Taxes & fees', 'Impostos e taxas'),
    ('expense', 'Gifts & donations', 'Presentes e doações'),
    ('expense', 'Other expenses', 'Outras despesas'),
    ('income', 'Salary', 'Salário'),
    ('income', 'Investments', 'Investimentos'),
    ('income', 'Refunds', 'Reembolsos'),
    ('income', 'Other income', 'Outras receitas')
  ) AS d(kind, en, pt),
  public.households h
  JOIN public.profiles p ON p.id = h.created_by
WHERE c.household_id = h.id
  AND p.locale = 'pt-BR'
  AND c.kind = d.kind
  AND c.name = d.en;

UPDATE public.accounts a
SET name = 'Conta principal'
FROM public.households h
JOIN public.profiles p ON p.id = h.created_by
WHERE a.household_id = h.id AND p.locale = 'pt-BR' AND a.name = 'Main account';
