import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { joinAsMember, setUp } from "./helpers";

test("members send notices to one person or to everyone", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await setUp(page, "notices");
  const ana = await joinAsMember(browser, page);
  const bia = await joinAsMember(browser, page);
  const anaName = ana.email.split("@")[0]!;

  // One person: the owner writes to Ana only.
  await page.goto("/en/notices");
  const composer = page.getByTestId("notice-composer");
  await composer.getByRole("radio", { name: anaName }).click();
  await composer.getByRole("button", { name: `Send to ${anaName}` }).click();
  await expect(composer.getByText("Write the notice before sending.")).toBeVisible();
  await composer.getByLabel("Message").fill("Pay the power bill today, please");
  await composer.getByRole("button", { name: `Send to ${anaName}` }).click();
  await expect(page.getByText(`Notice sent to ${anaName}`)).toBeVisible();
  const sent = page.getByTestId("notice-sent");
  await expect(sent.first()).toContainText(`To ${anaName}`);
  await expect(sent.first().getByTestId("notice-status")).toHaveText("Not seen yet");

  // Ana sees it on the home page with the unread count; Bia does not.
  await ana.page.goto("/en");
  await expect(ana.page.getByTestId("notices-bell")).toHaveAccessibleName("Notices: 1 new");
  const card = ana.page.getByTestId("home-notices");
  await expect(card.getByTestId("home-notice")).toContainText("Pay the power bill today, please");
  await bia.page.goto("/en");
  await expect(bia.page.getByTestId("home-notices")).toHaveCount(0);

  // Ana replies from the card: the composer starts on the sender.
  await card.getByRole("link", { name: "Reply" }).click();
  await expect(ana.page).toHaveURL(/\/en\/notices\?to=/);
  await expect(ana.page.getByTestId("notice-received")).toContainText("Pay the power bill today, please");
  await ana.page.getByLabel("Message").fill("Done, paid!");
  await ana.page.getByTestId("notice-send").click();
  await expect(ana.page.getByText(/Notice sent to/)).toBeVisible();

  // Opening the list marked it read for the sender, and the reply arrives live.
  await expect(page.getByText(/sent a notice/)).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(sent.first().getByTestId("notice-status")).toHaveText(`Seen by ${anaName}`);
  await expect(page.getByTestId("notice-received")).toContainText("Done, paid!");

  // The page with a composer, received and sent notices passes an automated WCAG scan in both themes.
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .exclude("[data-testid=splash]")
      .exclude("[data-sonner-toaster]")
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Everyone: both members get it; unsending takes it back from both.
  await composer.getByRole("radio", { name: "Everyone" }).click();
  await composer.getByLabel("Message").fill("Family meeting about the budget tonight");
  await composer.getByRole("button", { name: "Send to everyone" }).click();
  await expect(page.getByText("Notice sent to 2 people")).toBeVisible();
  for (const member of [ana, bia]) {
    await member.page.goto("/en");
    await expect(member.page.getByTestId("home-notice").first()).toContainText(
      "Family meeting about the budget tonight",
    );
    await expect(member.page.getByTestId("home-notice").first()).toContainText("to everyone");
  }
  await bia.page.getByTestId("home-notice").first().getByRole("button", { name: "Got it" }).click();
  await expect(bia.page.getByTestId("home-notices")).toHaveCount(0);

  page.once("dialog", (dialog) => void dialog.accept());
  await sent.filter({ hasText: "Family meeting" }).getByRole("button", { name: "Unsend" }).click();
  await expect(page.getByText("Notice unsent")).toBeVisible();
  await ana.page.goto("/en/notices");
  await expect(ana.page.getByTestId("notice-received").filter({ hasText: "Family meeting" })).toHaveCount(0);

  // The household page links straight to a notice for each member.
  await bia.page.goto("/en/household");
  await bia.page.getByRole("link", { name: `Send ${ana.email} a notice` }).click();
  await expect(bia.page.getByRole("radio", { name: anaName })).toHaveAttribute("aria-checked", "true");

  await ana.context.close();
  await bia.context.close();
});

test("remind if not seen sends one more push only to who has not opened it", async ({ page, browser, request }) => {
  test.setTimeout(120_000);
  const text = `Water bill is due tomorrow (${Date.now()})`;
  await setUp(page, "remind");
  const ana = await joinAsMember(browser, page);
  const bia = await joinAsMember(browser, page);

  await page.goto("/en/notices");
  const composer = page.getByTestId("notice-composer");
  await composer.getByRole("radio", { name: "Everyone" }).click();
  await composer.getByLabel("Message").fill(text);
  await composer.getByRole("switch", { name: "Remind if not seen" }).click();
  await composer.getByRole("button", { name: "Send to everyone" }).click();
  await expect(page.getByText("Notice sent to 2 people")).toBeVisible();
  const sent = page.getByTestId("notice-sent").filter({ hasText: "Water bill" });
  await expect(sent.getByTestId("notice-reminder")).toContainText(/Reminder (today |tomorrow )?at .+ if not seen/);
  // The switch goes back off for the next notice.
  await expect(composer.getByRole("switch", { name: "Remind if not seen" })).toHaveAttribute("aria-checked", "false");

  // Ana opens it; Bia does not.
  await ana.page.goto("/en/notices");
  await expect(ana.page.getByTestId("notice-received")).toContainText("Water bill");

  // Four hours later (moved back here), the reminder sweep runs.
  // Same database as the app under test.
  const env = readFileSync(".env.local", "utf8");
  const sql = postgres(env.match(/^DATABASE_URL=(.+)$/m)![1]!, { max: 1 });
  const run = async (q: string) => String((await sql.unsafe(q))[0]?.v ?? "");
  // Opening the list marks it read in the background.
  await expect
    .poll(async () =>
      run(
        `select count(*)::text as v from public.household_notices n join public.profiles p on p.id = n.recipient_id where p.email = '${ana.email}' and n.read_at is not null`,
      ),
    )
    .toBe("1");
  run(`update public.household_notices set remind_at = now() - interval '1 minute' where body = '${text}'`);
  const secret = env.match(/^CRON_SECRET=(.+)$/m)?.[1];
  expect((await request.get("/api/cron/notices")).status()).toBe(401);
  const swept = await request.get("/api/cron/notices", { headers: { authorization: `Bearer ${secret}` } });
  expect(swept.ok()).toBe(true);
  const reminded = await run(
    `select string_agg(p.email || '=' || (n.reminded_at is not null)::text, ',' order by p.email) as v from public.household_notices n join public.profiles p on p.id = n.recipient_id where n.body = '${text}'`,
  );
  expect(reminded).toBe([`${ana.email}=false`, `${bia.email}=true`].sort().join(","));
  // A second run does not remind again.
  await request.get("/api/cron/notices", { headers: { authorization: `Bearer ${secret}` } });
  expect(
    await run(
      `select count(*)::text as v from public.household_notices where reminded_at is not null and body = '${text}'`,
    ),
  ).toBe("1");

  await page.reload();
  await expect(sent.getByTestId("notice-reminder")).toHaveText("Reminder sent");

  // The sender picks when: the default is 4 hours, "tomorrow" is 8:00 and a chosen time is read on the household clock.
  const timeZone = await run(
    `select timezone as v from public.households h join public.household_notices n on n.household_id = h.id where n.body = '${text}' limit 1`,
  );
  const remindAt = async (body: string) =>
    run(
      `select to_char(remind_at at time zone '${timeZone}', 'YYYY-MM-DD"T"HH24:MI') as v from public.household_notices where body = '${body}' limit 1`,
    );
  const later = async (option: string, extra?: (composer: typeof page) => Promise<void>) => {
    const body = `${option} (${Date.now()})`;
    await composer.getByRole("radio", { name: "Everyone" }).click();
    await composer.getByLabel("Message").fill(body);
    await composer.getByRole("switch", { name: "Remind if not seen" }).click();
    await expect(composer.getByRole("radio", { name: "In 4 hours" })).toHaveAttribute("aria-checked", "true");
    await composer.getByRole("radio", { name: option }).click();
    if (extra) await extra(page);
    await composer.getByRole("button", { name: "Send to everyone" }).click();
    // The composer clears once the notice is saved.
    await expect(composer.getByLabel("Message")).toHaveValue("");
    return body;
  };
  const tomorrow = await later("Tomorrow at 08:00");
  const today = await run(`select to_char(now() at time zone '${timeZone}', 'YYYY-MM-DD') as v`);
  const next = new Date(`${today}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  expect(await remindAt(tomorrow)).toBe(`${next.toISOString().slice(0, 10)}T08:00`);

  const chosen = `${next.toISOString().slice(0, 10)}T19:30`;
  const custom = await later("Pick a time", async (p) => {
    await p.getByLabel("Reminder date and time").fill(chosen);
  });
  expect(await remindAt(custom)).toBe(chosen);
  await expect(
    page.getByTestId("notice-sent").filter({ hasText: custom }).getByTestId("notice-reminder"),
  ).toContainText(/Reminder tomorrow at 7:30\sPM if not seen/);
  await sql.end();
  await ana.context.close();
  await bia.context.close();
});
