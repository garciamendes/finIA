/** Small helpers shared by the SVG charts (no chart library). */

/** Round, evenly spaced ticks covering [min, max] (always including 0 when in range). */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? 10 * magnitude;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

export function linear(domain: [number, number], range: [number, number]) {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  return (v: number) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));
}

/** Compact currency for axis ticks (R$ 1 mil, $10K). */
export function compactMoney(minor: number, currency: string, locale: string, digits: number): string {
  // `|| 0` turns -0 into 0, and the explicit fraction digits keep Node's ICU and
  // the browser's in agreement: they rendered -0 as "-$0" vs "-$0.0", which broke
  // hydration of the forecast chart and re-rendered the whole Insights page.
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(minor / 10 ** digits || 0);
}
