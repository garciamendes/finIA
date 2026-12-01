-- Local development seed (runs after migrations on `pnpm db:reset`).
--
-- Demo users (sign in with the email code; codes appear in Mailpit at
-- http://localhost:54324):
--   ana@demo.finia.local    owner of "Casa Demo"
--   bruno@demo.finia.local  member
--   carla@demo.finia.local  viewer
--   diego@demo.finia.local  no household yet: open the demo invite as Diego
--
-- Demo invite link (member, valid for 30 days after seeding):
--   http://localhost:3000/invite/demoInviteTokenForLocalDevelopmentOnly00001
-- Only its SHA-256 hash is stored, like every real invite.
--
-- Never run this against production.

-- Users ---------------------------------------------------------------------
-- Token columns must be '' (not NULL) or Supabase Auth fails to load the user.
INSERT INTO auth.users (
  instance_id, id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
SELECT
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('locale', u.locale), now(), now(),
  '', '', '', ''
FROM (VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'ana@demo.finia.local', 'pt-BR'),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'bruno@demo.finia.local', 'pt-BR'),
  ('a0000000-0000-4000-8000-000000000003'::uuid, 'carla@demo.finia.local', 'en'),
  ('a0000000-0000-4000-8000-000000000004'::uuid, 'diego@demo.finia.local', 'en')
) AS u(id, email, locale)
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
SELECT u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now()
FROM auth.users u
WHERE u.email LIKE '%@demo.finia.local'
ON CONFLICT (provider_id, provider) DO NOTHING;

-- Profiles are created by the on_auth_user_created trigger; add names.
UPDATE public.profiles p SET display_name = n.name
FROM (VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'Ana'),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'Bruno'),
  ('a0000000-0000-4000-8000-000000000003'::uuid, 'Carla'),
  ('a0000000-0000-4000-8000-000000000004'::uuid, 'Diego')
) AS n(id, name)
WHERE p.id = n.id;

-- Household and members ----------------------------------------------------
INSERT INTO public.households (id, name, currency, timezone, created_by)
VALUES ('b0000000-0000-4000-8000-000000000001', 'Casa Demo', 'BRL', 'America/Sao_Paulo',
        'a0000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.household_members (household_id, user_id, role, joined_at) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'owner', now() - interval '30 days'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'member', now() - interval '20 days'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'viewer', now() - interval '10 days')
ON CONFLICT DO NOTHING;

UPDATE public.profiles SET current_household_id = 'b0000000-0000-4000-8000-000000000001'
WHERE id IN ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
             'a0000000-0000-4000-8000-000000000003');

-- Invites: one active (token above), one used by Carla, one revoked.
INSERT INTO public.invites (id, household_id, token_hash, role, label, created_by, created_at, expires_at, used_by, used_at, revoked_at) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
   'b02ffd3620f117d51603a92f14fbba647bfaadb9ccfab8ffe282743c2f748ca8', 'member', 'For Diego',
   'a0000000-0000-4000-8000-000000000001', now(), now() + interval '30 days', NULL, NULL, NULL),
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
   repeat('0', 63) || '2', 'viewer', 'For Carla',
   'a0000000-0000-4000-8000-000000000001', now() - interval '11 days', now() - interval '4 days',
   'a0000000-0000-4000-8000-000000000003', now() - interval '10 days', NULL),
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
   repeat('0', 63) || '3', 'member', 'Old link',
   'a0000000-0000-4000-8000-000000000001', now() - interval '25 days', now() - interval '18 days',
   NULL, NULL, now() - interval '24 days')
ON CONFLICT (id) DO NOTHING;

-- Audit trail matching the data above.
INSERT INTO public.audit_log (household_id, actor_id, action, target_user_id, metadata, created_at)
SELECT 'b0000000-0000-4000-8000-000000000001', a.actor, a.action, a.target, a.metadata, now() - a.age
FROM (VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'household.created', NULL::uuid, '{"name":"Casa Demo"}'::jsonb, interval '30 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.created', NULL, '{"role":"member","label":"Old link"}', interval '25 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.revoked', NULL, '{}', interval '24 days'),
  ('a0000000-0000-4000-8000-000000000002', 'invite.accepted', 'a0000000-0000-4000-8000-000000000002', '{"role":"member"}', interval '20 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.created', NULL, '{"role":"viewer","label":"For Carla"}', interval '11 days'),
  ('a0000000-0000-4000-8000-000000000003', 'invite.accepted', 'a0000000-0000-4000-8000-000000000003', '{"role":"viewer"}', interval '10 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.created', NULL, '{"role":"member","label":"For Diego"}', interval '0 days')
) AS a(actor, action, target, metadata, age)
WHERE NOT EXISTS (SELECT 1 FROM public.audit_log WHERE household_id = 'b0000000-0000-4000-8000-000000000001');

-- Finance demo data (Phase 3) ---------------------------------------------------
-- Default categories + "Conta principal" come from the same function new households use.
SELECT private.seed_household_defaults('b0000000-0000-4000-8000-000000000001', 'pt-BR');

INSERT INTO public.accounts (id, household_id, name, type, ownership, owner_user_id, initial_balance_minor, color, created_by) VALUES
  ('d0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Poupança', 'savings', 'shared', NULL, 1500000, 'green', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'Cartão Roxo', 'credit_card', 'shared', NULL, 0, 'violet', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', 'Carteira do Bruno', 'cash', 'personal', 'a0000000-0000-4000-8000-000000000002', 12000, 'amber', 'a0000000-0000-4000-8000-000000000002')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.credit_card_details (account_id, household_id, closing_day, due_day, limit_minor)
VALUES ('d0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 3, 10, 800000)
ON CONFLICT (account_id) DO NOTHING;

UPDATE public.accounts SET initial_balance_minor = 420000
WHERE household_id = 'b0000000-0000-4000-8000-000000000001' AND name = 'Conta principal' AND initial_balance_minor = 0;

-- About two months of entries, dated relative to today.
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, to_account_id, category_id, occurred_on, description, created_by)
SELECT 'b0000000-0000-4000-8000-000000000001', e.type, e.amount,
       CASE e.account
         WHEN 'main' THEN (SELECT id FROM public.accounts WHERE household_id = 'b0000000-0000-4000-8000-000000000001' AND name = 'Conta principal')
         WHEN 'card' THEN 'd0000000-0000-4000-8000-000000000003'::uuid
         WHEN 'cash' THEN 'd0000000-0000-4000-8000-000000000004'::uuid
       END,
       CASE WHEN e.type = 'transfer' THEN 'd0000000-0000-4000-8000-000000000002'::uuid END,
       (SELECT c.id FROM public.categories c WHERE c.household_id = 'b0000000-0000-4000-8000-000000000001' AND c.name = e.category),
       current_date - e.days_ago, e.description,
       CASE e.who WHEN 'ana' THEN 'a0000000-0000-4000-8000-000000000001'::uuid ELSE 'a0000000-0000-4000-8000-000000000002'::uuid END
FROM (VALUES
  ('income', 850000, 'main', 'Salário', 55, 'Salário novembro', 'ana'),
  ('income', 620000, 'main', 'Salário', 55, 'Salário Bruno', 'bruno'),
  ('expense', 280000, 'main', 'Aluguel', 52, 'Aluguel', 'ana'),
  ('expense', 18990, 'main', 'Contas da casa', 50, 'Conta de luz', 'ana'),
  ('expense', 11990, 'card', 'Internet e celular', 48, 'Internet fibra', 'ana'),
  ('expense', 45870, 'card', 'Mercado', 47, 'Compra do mês', 'bruno'),
  ('expense', 8950, 'card', 'Restaurantes', 45, 'Pizza sexta', 'bruno'),
  ('expense', 25000, 'card', 'Combustível', 43, 'Posto', 'ana'),
  ('expense', 3990, 'card', 'Assinaturas', 41, 'Streaming', 'ana'),
  ('expense', 6720, 'card', 'Farmácia', 38, NULL, 'bruno'),
  ('expense', 3200, 'cash', 'Restaurantes', 37, 'Café', 'bruno'),
  ('expense', 15430, 'card', 'Mercado', 33, NULL, 'ana'),
  ('transfer', 100000, 'main', NULL, 30, 'Reserva do mês', 'ana'),
  ('expense', 12000, 'card', 'Lazer', 28, 'Cinema', 'bruno'),
  ('income', 850000, 'main', 'Salário', 25, 'Salário dezembro', 'ana'),
  ('income', 620000, 'main', 'Salário', 25, 'Salário Bruno', 'bruno'),
  ('expense', 280000, 'main', 'Aluguel', 22, 'Aluguel', 'ana'),
  ('expense', 21340, 'main', 'Contas da casa', 20, 'Conta de luz', 'ana'),
  ('expense', 11990, 'card', 'Internet e celular', 18, 'Internet fibra', 'ana'),
  ('expense', 51210, 'card', 'Mercado', 16, 'Compra do mês', 'bruno'),
  ('expense', 4500, 'card', 'Aplicativos de corrida', 14, NULL, 'bruno'),
  ('expense', 13800, 'card', 'Restaurantes', 12, 'Aniversário', 'ana'),
  ('expense', 3990, 'card', 'Assinaturas', 11, 'Streaming', 'ana'),
  ('income', 90000, 'main', 'Freelance', 9, 'Projeto site', 'bruno'),
  ('expense', 24000, 'card', 'Combustível', 7, 'Posto', 'ana'),
  ('expense', 9870, 'card', 'Pets', 6, 'Ração', 'bruno'),
  ('expense', 2150, 'cash', 'Mercado', 4, 'Feira', 'bruno'),
  ('expense', 18760, 'card', 'Mercado', 2, NULL, 'ana'),
  ('expense', 7490, 'card', 'Restaurantes', 1, 'Almoço', 'bruno'),
  ('expense', 1290, 'main', 'Transporte público', 0, 'Metrô', 'ana')
) AS e(type, amount, account, category, days_ago, description, who)
WHERE NOT EXISTS (SELECT 1 FROM public.transactions WHERE household_id = 'b0000000-0000-4000-8000-000000000001');

INSERT INTO public.tags (household_id, name) VALUES ('b0000000-0000-4000-8000-000000000001', 'casa')
ON CONFLICT DO NOTHING;
INSERT INTO public.transaction_tags (transaction_id, tag_id, household_id)
SELECT t.id, g.id, t.household_id
FROM public.transactions t
JOIN public.tags g ON g.household_id = t.household_id AND g.name = 'casa'
WHERE t.household_id = 'b0000000-0000-4000-8000-000000000001' AND t.description IN ('Aluguel', 'Conta de luz', 'Internet fibra')
ON CONFLICT DO NOTHING;

-- Money logic demo data (Phase 4) ----------------------------------------------
-- Ids are fixed so the seed can run twice. Every write is one statement: split
-- totals are checked at the end of each statement.

-- A TV bought 40 days ago on the card, in 6 installments.
INSERT INTO public.installment_plans (id, household_id, account_id, total_minor, installments, first_on, description, created_by)
VALUES ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003',
        360000, 6, current_date - 40, 'TV da sala', 'a0000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, category_id, occurred_on, description, created_by,
                                 installment_plan_id, installment_number)
SELECT 'b0000000-0000-4000-8000-000000000001', 'expense', 60000, 'd0000000-0000-4000-8000-000000000003',
       (SELECT id FROM public.categories WHERE household_id = 'b0000000-0000-4000-8000-000000000001' AND name = 'Compras' AND parent_id IS NULL),
       (current_date - 40 + make_interval(months => n - 1))::date, 'TV da sala', 'a0000000-0000-4000-8000-000000000001',
       'e0000000-0000-4000-8000-000000000001', n
FROM generate_series(1, 6) AS n
WHERE NOT EXISTS (SELECT 1 FROM public.transactions WHERE installment_plan_id = 'e0000000-0000-4000-8000-000000000001');

-- Recurring entries that start in the coming days (the cron posts them).
INSERT INTO public.recurring_rules (id, household_id, type, amount_minor, account_id, category_id, description, frequency, start_on, created_by)
SELECT v.id, 'b0000000-0000-4000-8000-000000000001', 'expense', v.amount,
       (SELECT id FROM public.accounts WHERE household_id = 'b0000000-0000-4000-8000-000000000001' AND name = 'Conta principal'),
       (SELECT id FROM public.categories WHERE household_id = 'b0000000-0000-4000-8000-000000000001' AND name = v.category),
       v.description, 'monthly', current_date + v.days, 'a0000000-0000-4000-8000-000000000001'
FROM (VALUES
  ('e1000000-0000-4000-8000-000000000001'::uuid, 280000, 'Aluguel', 'Aluguel', 8),
  ('e1000000-0000-4000-8000-000000000002'::uuid, 12990, 'Saúde', 'Academia', 3)
) AS v(id, amount, category, description, days)
ON CONFLICT (id) DO NOTHING;

-- Budgets from this month on: groceries near the limit, restaurants over it.
INSERT INTO public.budgets (household_id, category_id, month, amount_minor, updated_by)
SELECT 'b0000000-0000-4000-8000-000000000001', c.id, date_trunc('month', current_date)::date, v.amount,
       'a0000000-0000-4000-8000-000000000001'
FROM (VALUES ('Mercado', 90000), ('Restaurantes', 15000), ('Lazer', 30000)) AS v(category, amount)
JOIN public.categories c ON c.household_id = 'b0000000-0000-4000-8000-000000000001' AND c.name = v.category AND c.parent_id IS NULL
ON CONFLICT DO NOTHING;

-- A dinner Bruno paid, split equally with Ana, and a partial settle-up.
WITH t AS (
  INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, category_id, occurred_on, description,
                                   created_by, paid_by, split_mode)
  SELECT 'e2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'expense', 24000,
         'd0000000-0000-4000-8000-000000000003',
         (SELECT id FROM public.categories WHERE household_id = 'b0000000-0000-4000-8000-000000000001' AND name = 'Restaurantes' AND parent_id IS NULL),
         current_date - 3, 'Jantar de aniversário', 'a0000000-0000-4000-8000-000000000002',
         'a0000000-0000-4000-8000-000000000002', 'equal'
  WHERE NOT EXISTS (SELECT 1 FROM public.transactions WHERE id = 'e2000000-0000-4000-8000-000000000001')
  RETURNING id, household_id
)
INSERT INTO public.transaction_splits (transaction_id, household_id, user_id, share_minor)
SELECT t.id, t.household_id, u.id, 12000
FROM t CROSS JOIN (VALUES ('a0000000-0000-4000-8000-000000000001'::uuid), ('a0000000-0000-4000-8000-000000000002'::uuid)) AS u(id);

INSERT INTO public.settlements (id, household_id, from_user_id, to_user_id, amount_minor, settled_on, note, created_by)
VALUES ('e3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
        'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 5000, current_date - 1, 'Pix',
        'a0000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

-- A private purchase by Bruno: Ana sees only its amount inside totals.
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, category_id, occurred_on, description, created_by, is_private)
SELECT 'e2000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'expense', 15000,
       'd0000000-0000-4000-8000-000000000003',
       (SELECT id FROM public.categories WHERE household_id = 'b0000000-0000-4000-8000-000000000001' AND name = 'Presentes e doações' AND parent_id IS NULL),
       current_date - 5, 'Presente surpresa', 'a0000000-0000-4000-8000-000000000002', true
WHERE NOT EXISTS (SELECT 1 FROM public.transactions WHERE id = 'e2000000-0000-4000-8000-000000000002');

-- Intelligence demo data (Phase 5) ---------------------------------------------
-- Two goals: an emergency fund kept in the savings account, and a trip with a
-- deadline. Contributions by Ana and Bruno; the goal rows recompute completion.
INSERT INTO public.goals (id, household_id, name, icon, color, target_minor, target_date, account_id, created_by) VALUES
  ('e4000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Reserva de emergência', 'shield-plus', 'green',
   2400000, NULL, 'd0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001'),
  ('e4000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Viagem para Lisboa', 'plane', 'sky',
   1200000, (date_trunc('month', current_date) + interval '10 months')::date, NULL, 'a0000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.goal_contributions (id, household_id, goal_id, user_id, amount_minor, contributed_on, note) VALUES
  ('e5000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001', 1000000, current_date - 50, 'Saldo inicial'),
  ('e5000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000002', 200000, current_date - 20, NULL),
  ('e5000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000001', 150000, current_date - 35, NULL),
  ('e5000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000002', 100000, current_date - 6, 'Bônus')
ON CONFLICT (id) DO NOTHING;
