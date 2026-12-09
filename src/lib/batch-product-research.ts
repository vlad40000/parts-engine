import { canonicalizeMpn } from "./mpn";
import { validResearchMpn } from "./ebay-sold-preview";
import { parseBatchPlainRows,buildRowReview,summarizeProductRows,type ProductResearchRow } from "./product-research-rows";
import { productResearchWindow,productObservationSchema,type ProductObservation } from "./product-research";

export type BatchWindowBasis="copied_dates"|"operator_confirmed_dates"|"last90_calendar_estimate";
export type BatchRow=ProductResearchRow&{matches:string[];reason:string|null;blocked:boolean;recommended:boolean};
export type BatchPreview={rows:BatchRow[];windowStart:string;windowEnd:string;windowBasis:BatchWindowBasis;combinedAverageCents:number|null;reconciles:boolean|null};
export function batchMpns(input:readonly string[]):string[]{
  if(input.length<2||input.length>5||input.some(s=>validResearchMpn(s)!==s)||new Set(input.map(canonicalizeMpn)).size!==input.length)throw Error("Choose 2–5 distinct exact MPNs.");
  return [...input];
}
export const batchKeywords=(mpns:readonly string[])=>batchMpns(mpns).join(" OR ");
export function batchResearchUrl(mpns:readonly string[],now=new Date()):string{
  const {startDate,endDate}=productResearchWindow(now);
  return "https://www.ebay.com/sh/research?"+new URLSearchParams({marketplace:"EBAY-US",keywords:batchKeywords(mpns),dayRange:"90",conditionId:"3000",tabName:"SOLD",startDate:String(startDate),endDate:String(endDate),offset:"0",limit:"50",tz:"America/New_York"}).toString();
}
const token=(mpn:string)=>new RegExp("(^|[^A-Z0-9])"+mpn.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&")+"(?![A-Z0-9])","i");
const normalized=(s:string)=>s.toLowerCase().replace(/\s+/g," ").trim();
const dateRange=/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4} [–—-] (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}$/;
function date(s:string){
  const m=/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/.exec(s);
  if(!m)throw Error("Invalid displayed date.");
  const month="Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").indexOf(m[1]);
  const d=new Date(Date.UTC(Number(m[3]),month,Number(m[2])));
  if(d.getUTCMonth()!==month||d.getUTCDate()!==Number(m[2])||d.getUTCFullYear()!==Number(m[3]))throw Error("Invalid displayed date.");
  return d.toISOString().slice(0,10);
}
export function parseBatchClipboard(raw:string,mpns:readonly string[],now=new Date()):BatchPreview{
  const query=batchKeywords(mpns);
  if(raw.length>250000||/<(?:[a-z!/])/i.test(raw))throw Error("Paste text only.");
  const lines=raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const at=lines.indexOf("Last 90 days"), header=lines.indexOf("Listing");
  if(at<2||header<=at||lines[at-1]!==query||lines[at-2]!=="ebay.com"||!lines.slice(at,header).includes("Used")||!lines.slice(at,header).includes("SoldActive"))throw Error("Copied search does not match this batch, eBay US, Used and Last 90 days. Include the search context and listing table.");
  // Account/navigation header is discarded before row parsing; it is never sent or stored.
  const body=lines.slice(header).join("\n");
  const source=parseBatchPlainRows(body);
  const fingerprints=new Map<string,number>();
  // Without listing IDs, same title/price/shipping/date with differing units can be overlapping rows.
  const fingerprint=(r:ProductResearchRow)=>JSON.stringify([normalized(r.title),r.averageItemCents,r.averageShippingCents,r.lastSold]);
  for(const r of source){const k=fingerprint(r);fingerprints.set(k,(fingerprints.get(k)??0)+1);}
  const rows=source.map(r=>{
    const matches=mpns.filter(m=>token(m).test(r.title));
    const duplicate=(fingerprints.get(fingerprint(r))??0)>1;
    const blocked=duplicate||matches.length!==1;
    const extraIdentifiers=(r.title.match(/[A-Z0-9][A-Z0-9._/-]{4,}/gi)??[]).filter(t=>/\d/.test(t)&&!matches.some(m=>t.toUpperCase()===m.toUpperCase()));
    const ambiguous=r.reviewWarning!==null||/\b(?:untested|as.?is|repair|defective|damaged|harness|assembly|condition unknown)\b/i.test(r.title)||extraIdentifiers.length>0;
    const reason=duplicate?"Possible duplicate — excluded without listing IDs":matches.length===0?"No exact requested MPN — excluded":matches.length>1?"Multiple requested MPNs — excluded":ambiguous?"Check other identifiers, condition or included components":null;
    return {...r,matches,blocked,reason,recommended:!blocked&&!ambiguous,exactTitleToken:matches.length===1};
  });
  const context=lines.slice(at,header), ranges=context.filter(s=>dateRange.test(s));
  if(ranges.length>1)throw Error("Multiple displayed date ranges.");
  const expected=productResearchWindow(now);
  const [windowStart,windowEnd]=ranges.length===1?ranges[0].split(/ [–—-] /).map(date):[expected.windowStart,expected.windowEnd];
  if((Date.parse(windowEnd)-Date.parse(windowStart))/86400000!==90||Math.abs(Date.parse(expected.windowEnd)-Date.parse(windowEnd))>86400000)throw Error("Use current Last 90 days.");
  if(rows.some(r=>r.lastSold<windowStart||r.lastSold>windowEnd))throw Error("A listing date falls outside the research window.");
  const headline=context.indexOf("Avg sold price");
  const value=context[headline-1]??"";
  const combinedAverageCents=headline>=1&&/^\$\d[\d,]*\.\d{2}$/.test(value)?Math.round(Number(value.replace(/[$,]/g,""))*100):null;
  return {rows,windowStart,windowEnd,windowBasis:ranges.length?"copied_dates":"last90_calendar_estimate",combinedAverageCents,reconciles:combinedAverageCents===null?null:summarizeProductRows(rows).averageItemCents===combinedAverageCents};
}
export function buildBatchObservations(mpns:readonly string[],preview:BatchPreview,ids:readonly string[],confirmed:boolean,now=new Date()):ProductObservation[]{
  batchMpns(mpns);
  if(!confirmed)throw Error("Confirm the batch filters, date basis and comparability of included rows.");
  const selected=preview.rows.filter(r=>ids.includes(r.rowKey));
  if(new Set(ids).size!==ids.length||selected.length!==ids.length||selected.some(r=>r.blocked||r.matches.length!==1||!mpns.includes(r.matches[0])))throw Error("Invalid selected row.");
  if(!selected.length)throw Error("No comparable rows selected; no evidence saved.");
  return mpns.flatMap(mpn=>{
    const picks=selected.filter(r=>r.matches[0]===mpn);
    if(!picks.length)return [];
    const rowReview=buildRowReview(preview.rows,picks.map(r=>r.rowKey));
    return [productObservationSchema.parse({mpn,source:"ebay_product_research_manual",marketplace:"EBAY-US",condition:"used",currency:"USD",observedAt:now.toISOString(),windowStart:preview.windowStart,windowEnd:preview.windowEnd,operatorReviewed:true,scope:"query_results_unverified",batchScreening:{queryMpns:[...mpns],windowBasis:preview.windowBasis},rowReview,sold90:null,averageItemCents:null,averageShippingCents:null,sellThroughBps:null,freeShippingBps:null,sellerCount:null})];
  });
}
