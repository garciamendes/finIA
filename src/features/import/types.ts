/** One statement line, normalized. `amountMinor` is signed: money in > 0, money out < 0. */
export type ImportRow = {
  date: string;
  amountMinor: number;
  description: string;
  /** Bank id (OFX FITID) or a hash of the CSV line, used to skip re-imports. */
  externalId: string;
};

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
