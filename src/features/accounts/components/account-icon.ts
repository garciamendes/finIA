import { Banknote, CreditCard, Landmark, PiggyBank, TrendingUp, type LucideIcon } from "lucide-react";
import type { ACCOUNT_TYPES } from "@/db/schema";

export const ACCOUNT_ICONS: Record<(typeof ACCOUNT_TYPES)[number], LucideIcon> = {
  checking: Landmark,
  savings: PiggyBank,
  cash: Banknote,
  investment: TrendingUp,
  credit_card: CreditCard,
};
