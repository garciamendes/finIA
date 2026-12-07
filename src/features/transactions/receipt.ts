/** Pure helpers for "Did you receive it?" on expected income (ADR-059). */

export type ReceiptAccount = { id: string; name: string };
export type ExpectedIncome = {
  id: string;
  amountMinor: number;
  accountId: string;
  occurredOn: string;
  /** What the income is ("Salary"), shown in the sheet when opened from a list. */
  label?: string | null;
};

/**
 * Day suggested in "When did it arrive?": the expected day when it has come
 * (people often confirm a few days late), else today (it came early).
 */
export function defaultReceivedOn(entry: Pick<ExpectedIncome, "occurredOn">, today: string): string {
  return entry.occurredOn <= today ? entry.occurredOn : today;
}

/** Days after the expected day when the push asks once more. */
export const RECEIPT_REMINDER_DAYS = 3;

/**
 * Which push an expected income gets today: "due" from its day on (sent once),
 * "reminder" from `RECEIPT_REMINDER_DAYS` later (sent once), nothing before
 * its day. The notification log keeps each from repeating.
 */
export function receiptPushStage(occurredOn: string, today: string, reminderOn: string): "due" | "reminder" | null {
  if (occurredOn > today) return null;
  return today >= reminderOn ? "reminder" : "due";
}

/** Key under which the home card remembers "Not yet" until the end of the day. */
export function snoozeKey(id: string, today: string): string {
  return `bm-receipt-later:${id}:${today}`;
}
