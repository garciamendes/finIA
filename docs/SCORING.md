# Health score, forecast and action plan

Everything on the Insights page and the home dashboard is computed on the server from the household's entries, recurring rules, budgets, card limits and goals. The rules are deterministic and live in plain functions with unit tests:

| What        | Code                                                | Tests                                    |
| ----------- | --------------------------------------------------- | ---------------------------------------- |
| Score       | `src/features/insights/score.ts`                    | `src/features/insights/insights.test.ts` |
| Forecast    | `src/features/insights/forecast.ts`                 | same                                     |
| Action plan | `src/features/insights/action-plan.ts`              | same                                     |
| Goal pace   | `src/features/goals/plan.ts`                        | `src/features/goals/plan.test.ts`        |
| Data        | `src/features/insights/queries.ts` (`loadInsights`) | e2e `e2e/goals.spec.ts`                  |

## Inputs

- **History window**: the last 90 days up to today (household time zone), or fewer if the first entry is more recent. Daily income and expense come from `public.daily_flows`, which counts other members' private entries as amounts only and leaves transfers out. Each day is split into _scheduled_ (posted by a recurring rule or an installment plan) and _variable_ (everything else).
- **Monthly figures** use 30.44 days per month: `monthly = total / windowDays × 30.44`.
- **Fixed monthly cost**: active recurring expense rules converted to a monthly amount (amount ÷ the rule's interval; weekly × 52 ÷ 12, yearly ÷ 12) plus this month's installments.
- **Liquid money**: today's balance of every non-archived account except credit cards.
- **Card usage**: current committed balance owed on all cards ÷ their total limit (cards with a limit only).
- **Budget adherence**: share of budgeted top-level categories whose spending stayed within the budget, for last month if it had budgets, otherwise the current month so far.

## Health score (0–100)

Each component is scored linearly between a _worst_ value (0 points) and a _best_ value (100 points), clamped to 0–100:

`score = clamp((value − worst) / (best − worst), 0, 1) × 100`

| Component        | Value measured                          | Worst | Best     | Weight |
| ---------------- | --------------------------------------- | ----- | -------- | ------ |
| Savings rate     | (income − expense) ÷ income             | 0%    | 20%      | 25     |
| Fixed costs      | fixed monthly cost ÷ monthly income     | 80%   | 50%      | 20     |
| Emergency fund   | liquid money ÷ monthly expense (months) | 0     | 6 months | 25     |
| Budget adherence | categories within budget ÷ budgeted     | 0%    | 100%     | 15     |
| Credit usage     | card balance ÷ card limit               | 90%   | 30%      | 15     |

- A component with no data (no income, no budgets, no cards with a limit, no expenses) is left out and the remaining weights are rescaled to 100.
- The total is the weighted average, rounded. It is only shown with **at least 14 days** of history and **at least 50 of the 100 weight points** with data; otherwise the components are shown on their own.
- Bands: **Great** ≥ 80, **Good** ≥ 60, **Fair** ≥ 40, **Needs attention** below 40.

## Forecast

For each day _d_ after today:

`expected(d) = balance today + scheduled items after today up to d + average daily variable net × days(today, d)`

- _Balance today_ is the liquid money above.
- _Scheduled items_ are future-dated entries (installments, already-posted future entries) plus the upcoming occurrences of active recurring rules, up to 6 months ahead.
- _Average daily variable net_ is the mean of (variable income − variable expense) over every day of the history window, including days with no entries.
- The band is an 80% interval: `expected ± 1.28 × σ × √days`, where σ is the standard deviation of the daily variable net. It assumes days are independent, which is a simplification; it is labeled "likely range".
- Points are drawn for today and each month end; the end of the current month is shown as a headline.
- The page lists these assumptions next to the chart.

## Action plan

Rules run in priority order and the top 5 are shown. Amounts are rounded up to 10 units of the household currency.

| Priority | Rule             | When                                               | Suggestion                                           |
| -------- | ---------------- | -------------------------------------------------- | ---------------------------------------------------- |
| 100      | forecastNegative | end-of-month forecast below zero                   | free up the missing amount                           |
| 90, 89   | overBudget       | a category is over budget this month (top 2)       | hold back by the amount over                         |
| 70       | emergencyFund    | liquid money below 3 months of expenses            | save the gap ÷ 12 per month                          |
| 60       | goalFaster       | an active goal and a top variable expense category | cut 15% of that category; months saved (only if ≥ 1) |
| 55       | goalPace         | an active goal with a deadline                     | save the suggested monthly amount                    |
| 50       | lowSavings       | savings rate below 10%                             | save the amount needed to reach 10%                  |
| 40       | cardUsage        | card usage above 50%                               | pay down to 30% of the limit                         |

## Goals

- Saved = sum of contributions (withdrawals are negative and cannot take the goal below zero). The money stays in the household's accounts (ADR-025).
- Suggested monthly amount = remaining ÷ whole months until the target date (at least 1), rounded up to the currency's smallest unit.
- Status: archived, completed (saved ≥ target), paused, overdue (target date passed), active.
