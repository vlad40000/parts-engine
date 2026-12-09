import { z } from "zod";
import { validResearchMpn } from "./ebay-sold-preview";
import { canonicalizeMpn } from "./mpn";
import { rowReviewSchema, type RowReview } from "./product-research-rows";

// Browser navigation only, deliberately initiated by the operator. Never fetch either URL.
export const PRODUCT_RESEARCH_URL = "https://www.ebay.com/sh/research?marketplace=EBAY-US&tabName=SOLD";
const dayMs = 86400000;
const RESEARCH_TZ = "America/New_York";
const easternDateFormat = new Intl.DateTimeFormat("en-US", {timeZone:RESEARCH_TZ,year:"numeric",month:"2-digit",day:"2-digit"});
const easternHourFormat = new Intl.DateTimeFormat("en-US", {timeZone:RESEARCH_TZ,hour:"2-digit",hourCycle:"h23"});
/** Reproduce the 03:00 Eastern wall-clock date anchors observed in the operator's
 * Product Research URL. Derive each date independently so DST is respected.
 * The observed parameter format is not a published API contract. */
function researchDateAnchor(dayUtc: number): number {
  const probe = dayUtc + 8 * 3600000;
  const easternHour = Number(easternHourFormat.format(probe));
  return probe + (3 - easternHour) * 3600000;
}
export function productResearchWindow(now = new Date()) {
  if (!Number.isFinite(now.getTime())) throw new Error("Invalid research date.");
  const parts = easternDateFormat.formatToParts(now);
  const part = (kind: Intl.DateTimeFormatPartTypes) => Number(parts.find(p=>p.type===kind)?.value);
  const end = Date.UTC(part("year"),part("month")-1,part("day"));
  const start = end - 90 * dayMs;
  return {windowStart:new Date(start).toISOString().slice(0,10),windowEnd:new Date(end).toISOString().slice(0,10),
    startDate:researchDateAnchor(start),endDate:researchDateAnchor(end)};
}
export function productResearchSearchUrl(mpn:string, now = new Date()):string {
  if (!validResearchMpn(mpn) || validResearchMpn(mpn)!==mpn) throw new Error("Invalid exact MPN.");
  const {startDate,endDate} = productResearchWindow(now);
  const params = new URLSearchParams({
    marketplace:"EBAY-US",keywords:mpn,dayRange:"90",endDate:String(endDate),startDate:String(startDate),
    conditionId:"3000",offset:"0",limit:"50",tabName:"SOLD",tz:RESEARCH_TZ
  });
  return "https://www.ebay.com/sh/research?" + params.toString();
}
const date = z.string().refine(s => {
  const d = new Date(s + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !s.startsWith("0000") && Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s;
}, "Enter a valid calendar date.");
const quantity = z.number().int().nonnegative().max(100000000).nullable();
const cents = z.number().int().nonnegative().max(100000000).nullable();
const percent = z.number().int().nonnegative().max(10000).nullable(); // hundredths of one percentage point
export const productObservationSchema = z.object({
  mpn: z.string().refine(s => validResearchMpn(s) === s && Boolean(canonicalizeMpn(s)), "Invalid exact MPN"),
  source: z.literal("ebay_product_research_manual"),
  marketplace: z.literal("EBAY-US"), condition: z.literal("used"), currency: z.literal("USD"),
  observedAt: z.string().datetime(), windowStart: date, windowEnd: date,
  operatorReviewed: z.literal(true),
  scope: z.literal("query_results_unverified").default("query_results_unverified"),
  rowReview: rowReviewSchema.optional(),
  batchScreening: z.object({queryMpns:z.array(z.string().refine(s=>validResearchMpn(s)===s)).min(2).max(5),windowBasis:z.enum(["copied_dates","operator_confirmed_dates","last90_calendar_estimate"])}).strict().optional(),
  sold90: quantity, averageItemCents: cents, averageShippingCents: cents,
  sellThroughBps: percent, freeShippingBps: percent, sellerCount: quantity
}).strict().superRefine((o,ctx) => {
  // Read legacy draft observations as unverified; new entries use the observed eBay date convention.
  if (![89,90].includes((Date.parse(o.windowEnd) - Date.parse(o.windowStart))/dayMs))
    ctx.addIssue({code:"custom",message:"Enter the date range shown in Product Research."});
  const age = Date.parse(o.observedAt.slice(0,10)) - Date.parse(o.windowEnd);
  if (age < -dayMs || age > dayMs)
    ctx.addIssue({code:"custom",message:"The last-90-days window must end today or an adjacent calendar day (time zone allowance)."});
  if (!o.rowReview && [o.sold90,o.averageItemCents,o.averageShippingCents,o.sellThroughBps,o.freeShippingBps,o.sellerCount].every(v => v === null))
    ctx.addIssue({code:"custom",message:"Enter at least one explicitly reported metric."});
  if (o.sold90 === 0 && (o.averageItemCents !== null || o.averageShippingCents !== null || (o.sellerCount !== null && o.sellerCount !== 0)))
    ctx.addIssue({code:"custom",message:"Zero reported units cannot have sale-price/shipping averages or positive seller count."});
  if (o.rowReview?.selected.some(r=>r.lastSold<o.windowStart||r.lastSold>o.windowEnd))
    ctx.addIssue({code:"custom",message:"Selected last-sold dates must be within the displayed window."});
  if(o.batchScreening){
    const keys=o.batchScreening.queryMpns.map(canonicalizeMpn);
    if(new Set(keys).size!==keys.length||!keys.includes(canonicalizeMpn(o.mpn))||!o.rowReview||[o.sold90,o.averageItemCents,o.averageShippingCents,o.sellThroughBps,o.freeShippingBps,o.sellerCount].some(v=>v!==null))ctx.addIssue({code:"custom",message:"Batch evidence requires distinct exact query MPNs, reviewed rows, and no combined headline metrics."});
  }
  if (o.averageItemCents === 0)
    ctx.addIssue({code:"custom",message:"Enter a positive reported item price or leave it unknown."});
});
export type ProductObservation = z.infer<typeof productObservationSchema>;
export type ProductFields = {windowStart:string;windowEnd:string;sold90:string;averageItem:string;averageShipping:string;sellThrough:string;freeShipping:string;sellerCount:string};
function metric(raw:string, kind:"quantity"|"money"|"percent"):number|null {
  let s=raw.trim();
  if(!s)return null;
  if(kind==="money")s=s.replace(/^\$\s*/,"");
  if(kind==="percent")s=s.replace(/\s*%$/,"");
  const m=/^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if(!m || (kind==="quantity" && m[2]))throw new Error("Enter only reported numeric metrics, or leave blank for unknown.");
  const n=Number(m[1].replaceAll(",",""));
  const value=kind==="quantity"?n:n*100+Number((m[2]??"").padEnd(2,"0"));
  if(!Number.isSafeInteger(value))throw new Error("Metric outside supported range.");
  return value;
}
export function makeProductObservation(mpn:string,f:ProductFields,reviewed:boolean,now=new Date(),rowReview?:RowReview):ProductObservation {
  if (Date.parse(f.windowEnd) - Date.parse(f.windowStart) !== 90 * dayMs)
    throw new Error("Enter the actual dates shown for Last 90 days (end minus start = 90 calendar days).");
  return productObservationSchema.parse({
    mpn,source:"ebay_product_research_manual",marketplace:"EBAY-US",condition:"used",currency:"USD",
    observedAt:now.toISOString(),windowStart:f.windowStart,windowEnd:f.windowEnd,operatorReviewed:reviewed,scope:"query_results_unverified",rowReview,
    sold90:metric(f.sold90,"quantity"),averageItemCents:metric(f.averageItem,"money"),
    averageShippingCents:metric(f.averageShipping,"money"),sellThroughBps:metric(f.sellThrough,"percent"),
    freeShippingBps:metric(f.freeShipping,"percent"),sellerCount:metric(f.sellerCount,"quantity")
  });
}
