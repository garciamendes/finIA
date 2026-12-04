import {
  Bitcoin,
  Building2,
  CircleDollarSign,
  Landmark,
  Layers,
  TrendingUp,
  Umbrella,
  type LucideIcon,
} from "lucide-react";
import type { INVESTMENT_KINDS } from "@/db/schema";

export const KIND_ICONS: Record<(typeof INVESTMENT_KINDS)[number], LucideIcon> = {
  fixed_income: Landmark,
  stocks: TrendingUp,
  funds: Layers,
  crypto: Bitcoin,
  pension: Umbrella,
  real_estate: Building2,
  other: CircleDollarSign,
};
