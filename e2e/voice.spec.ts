import { expect, test } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

// Voice commands (ADR-058) against the AI stub: the Siri endpoint with a
// personal key, edits by voice, and the in-app deep link.

test("voice key adds and edits entries; the deep link opens the edit card", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, uniqueEmail("voice"));
  await createHousehold(page, "voice home");

  await page.goto("/en/settings/voice");
  await page.getByTestId("assistant-name").fill("Junior");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Name saved")).toBeVisible();
  await expect(page.getByText("Say “hey Junior, bakery 30”", { exact: false })).toBeVisible();

  await page.getByTestId("voice-key-create").click();
  const token = await page.getByTestId("voice-token").inputValue();
  expect(token).toMatch(/^bmv_/);
  const url = await page.getByTestId("voice-url").inputValue();
  expect(url).toMatch(/\/api\/voice$/);

  const say = (text: string, json = true, answer?: string) =>
    page.request.post(`/api/voice${json ? "?format=json" : ""}`, {
      headers: { authorization: `Bearer ${token}`, "accept-language": "en-US" },
      data: answer ? { text, answer } : { text },
    });

  // The assistant's name at the start is dropped; the entry is saved right away.
  const added = await say("hey Junior, bakery 30");
  expect(added.status()).toBe(200);
  const body = await added.json();
  expect(body).toMatchObject({ ok: true, entry: { action: "add", amountMinor: 3000, description: "Bakery" } });
  expect(body.speech).toBe("Added Bakery, $30.00.");

  // "change bakery to 45" edits that entry; plain text is what Siri speaks.
  const edited = await say("change bakery to 45", false);
  expect(edited.headers()["content-type"]).toContain("text/plain");
  expect(await edited.text()).toBe("Bakery updated from $30.00 to $45.00.");

  await page.goto("/en/transactions");
  const row = page.getByTestId("transaction-row").filter({ hasText: "Bakery" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("45.00");

  // Deep link from a shortcut: the text is read and the edit is confirmed in the app.
  await page.goto(`/en?text=${encodeURIComponent("Junior, bakery mais 5")}`);
  const card = page.getByTestId("ai-edit-proposal");
  await expect(card).toBeVisible();
  await expect(page.getByTestId("ai-edit-amount")).toHaveText("−$50.00");
  await page.getByTestId("ai-edit-confirm").click();
  await expect(page.getByText("Bakery updated to $50.00")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");

  // Another plain "bakery" this month: Siri asks before turning it into a running tab.
  const asked = await say("bakery 10", false);
  expect(await asked.text()).toBe(
    "You already have Bakery this month, at $50.00. Should I turn it into a running tab and add $10.00? Answer yes or no.",
  );
  const declined = await say("bakery 10", true, "no");
  expect(await declined.json()).toMatchObject({ ok: false, speech: expect.stringContaining("nothing was noted") });
  const accepted = await say("bakery 10", true, "Yes.");
  expect(accepted.status()).toBe(200);
  expect((await accepted.json()).speech).toBe("Noted $10.00 on the Bakery tab. Total: $60.00.");

  // Turning the shortcut off stops the old key; Siri still gets a sentence to say.
  await page.goto("/en/settings/voice");
  await page.getByRole("button", { name: "Turn shortcut off" }).click();
  await expect(page.getByText("Shortcut turned off")).toBeVisible();
  const refused = await say("bakery 10");
  expect(refused.status()).toBe(401);
  expect((await refused.json()).speech).toContain("no longer works");
  const anonymous = await page.request.post("/api/voice", { data: { text: "bakery 10" } });
  expect(anonymous.status()).toBe(200);
  // Without a known user, the phone's language decides (Portuguese by default).
  expect(await anonymous.text()).toContain("chave");
});

test("with a running tab open, a plain phrase is noted on the tab", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, uniqueEmail("voice-tab"));
  await createHousehold(page, "voice tab home");

  await page.goto("/en/tabs");
  await page.getByRole("button", { name: "New tab" }).click();
  const form = page.getByTestId("tab-new-form");
  await form.getByLabel("Where").fill("Bakery");
  await form.getByLabel("First purchase").fill("12.50");
  await form.getByRole("button", { name: "Start tab" }).click();
  await expect(page.getByText("Bakery tab started")).toBeVisible();

  // Siri: "bakery 30" goes on the open tab, not a new entry.
  await page.goto("/en/settings/voice");
  await page.getByTestId("voice-key-create").click();
  const token = await page.getByTestId("voice-token").inputValue();
  const said = await page.request.post("/api/voice", {
    headers: { authorization: `Bearer ${token}`, "accept-language": "en-US" },
    data: { text: "bakery 30" },
  });
  expect(await said.text()).toBe("Noted $30.00 on the Bakery tab. Total: $42.50.");

  // In the app: the card offers to note it on the tab.
  await page.goto(`/en?text=${encodeURIComponent("bakery 5")}`);
  await expect(page.getByTestId("ai-tab-purchase")).toHaveText("+$5.00");
  await page.getByTestId("ai-edit-confirm").click();
  await expect(page.getByText("$5.00 noted on Bakery. Total: $47.50")).toBeVisible();

  await page.goto("/en/tabs");
  const tab = page.getByTestId("tab-card");
  await expect(tab.getByTestId("tab-total")).toHaveText("$47.50");
  await expect(tab.getByTestId("tab-items").getByRole("listitem")).toHaveCount(3);
});
