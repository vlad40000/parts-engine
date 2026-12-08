/** Public sold-listing evidence only; never an authoritative unit count or sell-through. */
export const MAX_HTML_BYTES = 2 * 1024 * 1024;
export type RawSoldCard = { id: string; title: string; condition: string; soldText: string; priceText: string; shippingText: string; offerUnknown: boolean };
export type SoldEvidence = { id: string; title: string; soldDate: string; price: number | null; shipping: number | null; offerUnknown: boolean };
export type SoldPreview = { mpn: string; source: "public_page" | "uploaded_page"; observedAt: string; inspected: number; excluded: number; duplicateCards: number; listings: SoldEvidence[]; visiblePriceCount: number; averageVisiblePrice: number | null; medianVisiblePrice: number | null; lowVisiblePrice: number | null; highVisiblePrice: number | null; coverage: "sample_only" };

export function validResearchMpn(raw: unknown): string | null {
  // Single OEM identifier, not a free-form search. No silent alias conversion.
  if (typeof raw !== "string") return null;
  const mpn = raw.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/.test(mpn) ? mpn : null;
}

export function soldSearchUrl(mpn: string): string {
  if (!validResearchMpn(mpn)) throw new Error("Invalid MPN.");
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(mpn.trim())}&LH_Sold=1&LH_Complete=1`;
}

function titleMatches(title: string, mpn: string): boolean {
  const escaped = mpn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^A-Z0-9])${escaped}(?![A-Z0-9])`, "i").test(title);
}
function soldDate(text: string): string | null {
  const m = /\bsold\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(text);
  if (!m) return null;
  const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const month = months.indexOf(m[1].toLowerCase());
  const d = new Date(Date.UTC(Number(m[3]), month, Number(m[2])));
  return d.getUTCMonth() === month && d.getUTCDate() === Number(m[2]) ? d.toISOString().slice(0,10) : null;
}
function usd(text: string): number | null {
  const m = /^(?:US\s*)?\$\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1].replaceAll(",", ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function shipping(text: string): number | null {
  if (/^free (?:shipping|delivery)$/i.test(text.trim())) return 0;
  return usd(text.trim().replace(/^\+\s*/, "").replace(/\s+(?:shipping|delivery)$/i, ""));
}
const rounded = (n: number) => Math.round(n * 100) / 100;

export function summarizeSoldCards(mpn: string, cards: RawSoldCard[], source: SoldPreview["source"], now = new Date()): SoldPreview {
  if (!validResearchMpn(mpn)) throw new Error("Invalid MPN.");
  const today = now.toISOString().slice(0,10);
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - 89 * 86400000).toISOString().slice(0,10);
  const listings: SoldEvidence[] = [];
  const seen = new Set<string>();
  let excluded = 0, duplicateCards = 0;
  for (const card of cards) {
    const date = soldDate(card.soldText);
    // Conservative title match only: no claim of independently verified physical identity.
    const ambiguous = /\b(?:for parts|not working|repair service|core return|lot of|pack of|set of|compatible with|fits|replacement for)\b/i.test(card.title);
    if (!/^\d{9,15}$/.test(card.id) || !date || date < cutoff || date > today || !titleMatches(card.title, mpn) || ambiguous || !/^(?:pre-owned|used)$/i.test(card.condition.trim())) { excluded++; continue; }
    if (seen.has(card.id)) { duplicateCards++; continue; }
    seen.add(card.id);
    listings.push({ id: card.id, title: card.title, soldDate: date, price: card.offerUnknown ? null : usd(card.priceText), shipping: shipping(card.shippingText), offerUnknown: card.offerUnknown });
  }
  listings.sort((a,b) => b.soldDate.localeCompare(a.soldDate));
  const prices = listings.flatMap(l => l.price !== null && l.price > 0 ? [l.price] : []).sort((a,b) => a-b);
  const mid = Math.floor(prices.length/2);
  return { mpn, source, observedAt: now.toISOString(), inspected: cards.length, excluded, duplicateCards, listings, visiblePriceCount: prices.length,
    averageVisiblePrice: prices.length ? rounded(prices.reduce((a,b)=>a+b,0)/prices.length) : null,
    medianVisiblePrice: prices.length ? rounded(prices.length % 2 ? prices[mid] : (prices[mid-1]+prices[mid])/2) : null,
    lowVisiblePrice: prices[0] ?? null, highVisiblePrice: prices.at(-1) ?? null, coverage: "sample_only" };
}
