/**
 * Discreet mode (ADR-054): one tap hides every amount in the app, remembered per
 * device in localStorage.
 *
 * Amounts are formatted in ~90 places, many inside translated sentences, so the
 * mode does not touch the formatting. A tiny script, inlined at the top of
 * <body>, finds amounts in the page's text and hides them before the first
 * paint, and keeps doing it as the page changes:
 *
 * - With the CSS Custom Highlight API (Safari 17.2+, Chrome 105+, Firefox 140+)
 *   each amount becomes a range in the `discreet` highlight, painted as a solid
 *   bar by `::highlight(discreet)`. The DOM is not changed, so React is not
 *   disturbed and only the amount is hidden, not the sentence around it.
 * - Without it, and for SVG chart labels, the element holding the amount gets
 *   `data-money` and CSS blurs (or, in SVG, hides) it.
 *
 * Everything here must stay self-contained: the functions are inlined with
 * `Function.prototype.toString`, so they cannot reference imports or other
 * module-level values.
 */

/** localStorage key holding "1" while discreet mode is on. */
export const DISCREET_KEY = "byemoney-discreet";

/** Window event fired after the mode changes (the toggle buttons listen to it). */
export const DISCREET_EVENT = "bm-discreet";

/** Name of the CSS highlight (`::highlight(discreet)` in globals.css). */
export const DISCREET_HIGHLIGHT = "discreet";

/**
 * Regex source matching a formatted amount for any of the given currency
 * symbols: "R$ 1.234,56", "-R$ 5,00", "US$1,234.56", "R$ 1,2 mil", "$10K",
 * "1.234,56 €". Kept free of outside references (inlined with toString).
 */
export function amountPattern(symbols: readonly string[]): string {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sym = [...new Set(symbols)]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join("|");
  const space = "[\\s\\u00a0\\u202f]";
  // Digits with grouping/decimal separators; a space only when a digit follows (fr-style grouping).
  const num = `\\d(?:[\\d.,]|${space}(?=\\d))*`;
  // Compact notation used on chart axes (pt-BR "mil", "mi", "bi"; en "K", "M", "B").
  const compact = `(?:${space}(?:mil|mi|bi|tri)(?![\\p{L}])|[KMBT](?![\\p{L}]))?`;
  return `(?:[-−+]${space}?)?(?:${sym})${space}?[-−]?${num}${compact}|${num}${space}?(?:${sym})`;
}

/**
 * The runtime installed by the inline script. Exposes `window.__bmDiscreet`
 * with `set(on)` for the toggle buttons.
 */
export function discreetRuntime(codes: readonly string[], key: string, event: string, highlightName: string): void {
  const w = window as unknown as {
    __bmDiscreet?: { set: (on: boolean) => void; on: () => boolean };
    Highlight?: new (...ranges: Range[]) => unknown;
    CSS?: { highlights?: Map<string, unknown> };
  };
  if (w.__bmDiscreet) return;
  const doc = document;
  const root = doc.documentElement;
  const lang = root.lang || "en";
  const symbols: string[] = [];
  for (const currency of codes) {
    for (const currencyDisplay of ["symbol", "narrowSymbol"] as const) {
      try {
        const part = new Intl.NumberFormat(lang, { style: "currency", currency, currencyDisplay })
          .formatToParts(1)
          .find((p) => p.type === "currency");
        if (part) symbols.push(part.value);
      } catch {
        // Unknown currency in this engine: skip it.
      }
    }
  }
  const re = new RegExp(PATTERN(symbols), "gu");
  const IGNORE = "script,style,textarea,[data-discreet-ignore]";
  const highlights = w.CSS?.highlights;
  const HighlightCtor = w.Highlight;
  const useHighlight = !!highlights && typeof HighlightCtor === "function";
  let marked = new Set<Element>();
  let observer: MutationObserver | null = null;

  function scan() {
    const ranges: Range[] = [];
    const next = new Set<Element>();
    const walker = doc.createTreeWalker(doc.body ?? root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const text = node.data;
      if (!/\d/.test(text)) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest(IGNORE)) continue;
      const inSvg = parent instanceof SVGElement;
      re.lastIndex = 0;
      let hit = false;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        hit = true;
        if (useHighlight && !inSvg) {
          const range = doc.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          ranges.push(range);
        }
      }
      if (hit && (inSvg || !useHighlight)) next.add(parent);
    }
    for (const el of marked) if (!next.has(el)) el.removeAttribute("data-money");
    for (const el of next) if (!marked.has(el)) el.setAttribute("data-money", "");
    marked = next;
    if (useHighlight && HighlightCtor && highlights) highlights.set(highlightName, new HighlightCtor(...ranges));
  }

  function on() {
    root.setAttribute("data-discreet", "");
    if (!observer) {
      // Attributes are not observed, so marking elements does not re-trigger a scan.
      observer = new MutationObserver(scan);
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    }
    scan();
  }

  function off() {
    root.removeAttribute("data-discreet");
    observer?.disconnect();
    observer = null;
    for (const el of marked) el.removeAttribute("data-money");
    marked = new Set();
    highlights?.delete(highlightName);
  }

  w.__bmDiscreet = {
    on: () => root.hasAttribute("data-discreet"),
    set(value: boolean) {
      try {
        if (value) localStorage.setItem(key, "1");
        else localStorage.removeItem(key);
      } catch {
        // Private mode without storage: the mode still applies to this page.
      }
      if (value) on();
      else off();
      window.dispatchEvent(new Event(event));
    },
  };

  let saved = false;
  try {
    saved = localStorage.getItem(key) === "1";
  } catch {
    saved = false;
  }
  if (saved) on();
}

// Placeholder name inside discreetRuntime, swapped for amountPattern when inlined.
declare const PATTERN: typeof amountPattern;

/** The inline script for the root layout (a plain string for the server). */
export function discreetScript(codes: readonly string[]): string {
  return `(function(){var PATTERN=${amountPattern.toString()};(${discreetRuntime.toString()})(${JSON.stringify(
    codes,
  )},${JSON.stringify(DISCREET_KEY)},${JSON.stringify(DISCREET_EVENT)},${JSON.stringify(DISCREET_HIGHLIGHT)})})()`;
}
