import { z } from "zod";
import { validResearchMpn } from "./ebay-sold-preview";
import { canonicalizeMpn } from "./mpn";

// Fixed destination only; never fetch this URL or construct authenticated requests.
export const PRODUCT_RESEARCH_URL = "https://www.ebay.com/sh/research?marketplace=EBAY-US&tabName=SOLD";
const dayMs = 86400000;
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
  sold90: quantity, averageItemCents: cents, averageShippingCents: cents,
  sellThroughBps: percent, freeShippingBps: percent, sellerCount: quantity
}).strict().superRefine((o,ctx) => {
  if (Date.parse(o.windowEnd) - Date.parse(o.windowStart) !== 89 * dayMs)
    ctx.addIssue({code:"custom",message:"Enter the actual 90-day inclusive date range shown in Product Research."});
  const age = Date.parse(o.observedAt.slice(0,10)) - Date.parse(o.windowEnd);
  if (age < -dayMs || age > dayMs)
    ctx.addIssue({code:"custom",message:"The last-90-days window must end today or an adjacent calendar day (time zone allowance)."});
  if ([o.sold90,o.averageItemCents,o.averageShippingCents,o.sellThroughBps,o.freeShippingBps,o.sellerCount].every(v => v === null))
    ctx.addIssue({code:"custom",message:"Enter at least one explicitly reported metric."});
  if (o.sold90 === 0 && (o.averageItemCents !== null || o.averageShippingCents !== null || (o.sellerCount !== null && o.sellerCount !== 0)))
    ctx.addIssue({code:"custom",message:"Zero reported units cannot have sale-price/shipping averages or positive seller count."});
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
export function makeProductObservation(mpn:string,f:ProductFields,reviewed:boolean,now=new Date()):ProductObservation {
  return productObservationSchema.parse({
    mpn,source:"ebay_product_research_manual",marketplace:"EBAY-US",condition:"used",currency:"USD",
    observedAt:now.toISOString(),windowStart:f.windowStart,windowEnd:f.windowEnd,operatorReviewed:reviewed,
    sold90:metric(f.sold90,"quantity"),averageItemCents:metric(f.averageItem,"money"),
    averageShippingCents:metric(f.averageShipping,"money"),sellThroughBps:metric(f.sellThrough,"percent"),
    freeShippingBps:metric(f.freeShipping,"percent"),sellerCount:metric(f.sellerCount,"quantity")
  });
}
