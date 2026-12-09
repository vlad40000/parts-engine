import { z } from "zod";
import { validResearchMpn } from "./ebay-sold-preview";
import { canonicalizeMpn } from "./mpn";
import { productObservationSchema, type ProductObservation } from "./product-research";

export const MAX_SAMPLE = 500;
export const MAX_OBSERVATIONS = 1000;
const mpnSchema = z.string().refine(s => validResearchMpn(s) === s, "Invalid exact MPN");
const priceSchema = z.number().int().positive().max(100000000).nullable();
const observationSchema = z.object({
  mpn: mpnSchema, observedAt: z.string().datetime(),
  source: z.enum(["manual_price_sample", "logged_out_html_sample"]),
  pricesCents: z.array(priceSchema).max(MAX_SAMPLE),
  noMatchesObserved: z.boolean()
}).strict().refine(o => o.noMatchesObserved === (o.pricesCents.length === 0), "Empty samples require explicit confirmation");
export type SampleObservation = z.infer<typeof observationSchema>;
const sessionSchema = z.object({
  version: z.literal(1),
  queue: z.array(mpnSchema).max(5000),
  index: z.number().int().nonnegative(),
  outcomes: z.array(z.object({mpn: mpnSchema, outcome: z.enum(["reviewed","skipped"])}).strict()).max(5000),
  observations: z.array(observationSchema).max(MAX_OBSERVATIONS),
  productObservations: z.array(productObservationSchema).max(MAX_OBSERVATIONS).default([])
}).strict().superRefine((s, ctx) => {
  const keys = new Set(s.queue.map(canonicalizeMpn));
  const outcomeKeys = new Set(s.outcomes.map(o => o.mpn));
  if (keys.size !== s.queue.length || outcomeKeys.size !== s.outcomes.length || s.outcomes.some(o => !s.queue.includes(o.mpn))
      || s.index >= Math.max(1,s.queue.length)) ctx.addIssue({code:"custom",message:"Invalid saved queue"});
});
export type ResearchSession = z.infer<typeof sessionSchema>;
export const emptyResearchSession = (): ResearchSession => ({version:1,queue:[],index:0,outcomes:[],observations:[],productObservations:[]});
export function readResearchSession(raw: string | null): ResearchSession {
  if (raw === null) return emptyResearchSession();
  if (raw.length > 3_000_000) throw new Error("Saved research exceeds the supported size.");
  return sessionSchema.parse(JSON.parse(raw));
}
export function encodeResearchSession(session: ResearchSession): string {
  const raw = JSON.stringify(sessionSchema.parse(session));
  if (raw.length > 3_000_000) throw new Error("Research storage limit reached. Export your observations before continuing.");
  return raw;
}
export function parseSamplePrices(raw: string): (number | null)[] {
  if (raw.length > 12000) throw new Error("Paste only up to 500 reviewed prices, one per line.");
  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length > MAX_SAMPLE) throw new Error("At most 500 listings per sample.");
  return lines.map((line, i) => {
    if (line === "?") return null;
    const m = /^(?:\$\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(line);
    if (!m) throw new Error("Line " + (i+1) + ": enter one USD item price or ? for a hidden price.");
    const cents = Number(m[1].replaceAll(",","")) * 100 + Number((m[2] ?? "").padEnd(2,"0"));
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 100000000) throw new Error("Line " + (i+1) + ": price outside allowed range.");
    return cents;
  });
}
export function makeObservation(mpn:string, pricesCents:(number|null)[], noMatchesObserved:boolean, source:SampleObservation["source"], now = new Date()): SampleObservation {
  return observationSchema.parse({mpn,pricesCents,noMatchesObserved,source,observedAt:now.toISOString()});
}
export function sampleStats(prices: readonly (number|null)[]) {
  const known = prices.filter((p):p is number => p !== null).sort((a,b)=>a-b);
  const n=known.length, mid=Math.floor(n/2);
  return {observed:prices.length, known:n, unknown:prices.length-n,
    average:n ? Math.round(known.reduce((a,b)=>a+b,0)/n)/100 : null,
    median:n ? Math.round(n%2 ? known[mid] : (known[mid-1]+known[mid])/2)/100 : null,
    low:n ? known[0]/100 : null, high:n ? known[n-1]/100 : null};
}
export function beginResearchSession(s:ResearchSession, queue:string[]):ResearchSession {
  return sessionSchema.parse({...s,queue,index:0,outcomes:[]});
}
export function finishResearchItem(s:ResearchSession,outcome:"reviewed"|"skipped",observation?:SampleObservation, productObservation?:ProductObservation):ResearchSession {
  const mpn=s.queue[s.index];
  if (!mpn || (observation && productObservation) || (observation && (observation.mpn !== mpn || outcome !== "reviewed")) || (productObservation && (productObservation.mpn !== mpn || outcome !== "reviewed"))) throw new Error("Observation does not match selected MPN.");
  const outcomes=[...s.outcomes.filter(o=>o.mpn!==mpn),{mpn,outcome}];
  const pending=s.queue.findIndex((p,i)=>i>s.index&&!outcomes.some(o=>o.mpn===p));
  const first=s.queue.findIndex(p=>!outcomes.some(o=>o.mpn===p));
  return sessionSchema.parse({...s,outcomes,index:pending>=0?pending:first>=0?first:s.index,
    observations:observation?[...s.observations,observation]:s.observations,
    productObservations:productObservation?[...s.productObservations,productObservation]:s.productObservations});
}
