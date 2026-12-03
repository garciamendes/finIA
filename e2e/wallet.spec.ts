import { expect, test } from "@playwright/test";
import { chooseCategory, joinAsMember, openQuickEntry, setUp, typeAmount } from "./helpers";

test("household wallet adds everyone up and shows who is behind on bills", async ({ page, browser }) => {
  await setUp(page, "wallet");
  const partner = await joinAsMember(browser, page);

  // A split dinner and an unsplit grocery run, both paid by the owner from the shared account.
  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "4000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Dinner out");
  await page.getByRole("switch", { name: "Split equally" }).click();
  await chooseCategory(page, "Restaurants");
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Dinner out" })).toHaveCount(1);

  await openQuickEntry(page);
  await typeAmount(page, "3000");
  await chooseCategory(page, "Groceries");
  await expect(page.getByTestId("transaction-row")).toHaveCount(2);

  // A private entry is personal: it is not a household bill.
  await openQuickEntry(page);
  await typeAmount(page, "1000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByRole("switch", { name: "Only I see details" }).click();
  await chooseCategory(page, "Gifts & donations");
  await expect(page.getByTestId("transaction-row")).toHaveCount(3);

  await partner.page.goto("/en/wallet");
  await expect(partner.page.getByTestId("wallet-total")).toHaveText("-$80.00");
  await expect(partner.page.getByTestId("wallet-bucket")).toHaveCount(3);
  const bills = partner.page.getByTestId("bills-by-member");
  await expect(bills).toContainText("$70.00 in household bills");
  const mine = bills.getByTestId("bill-contribution").filter({ hasText: "You" });
  await expect(mine.getByTestId("contribution-status")).toHaveAttribute("data-status", "behind");
  await expect(mine).toContainText("Owes $35.00");
  await expect(partner.page.getByTestId("pending-debts")).toContainText("You owe");

  // The owner sees the mirror image.
  await page.goto("/en/wallet");
  const owner = page.getByTestId("bill-contribution").filter({ hasText: "You" });
  await expect(owner.getByTestId("contribution-status")).toHaveAttribute("data-status", "ahead");
  await expect(owner).toContainText("$35.00 over");
  await partner.context.close();
});
