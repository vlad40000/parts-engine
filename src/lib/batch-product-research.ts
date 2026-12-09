import { canonicalizeMpn } from "./mpn";
import { classifyFamily,type PartFamily } from "./part-family";
import { validResearchMpn } from "./ebay-sold-preview";
import { parseBatchPlainRows,buildRowReview,summarizeProductRows,type ProductResearchRow } from "./product-research-rows";
import { productResearchWindow,productObservationSchema,type ProductObservation } from "./product-research";

export type BatchWindowBasis="copied_dates"|"operator_confirmed_dates"|"last90_calendar_estimate";
export type BatchPart={mpn:string;description:string;family:PartFamily};
export type BatchReviewGroup={key:string;mpn:string;identifiers:string[];rowKeys:string[]};
export type BatchRow=ProductResearchRow&{matches:string[];reason:string|null;blocked:boolean;recommended:boolean;alternateIds:string[];groupKey:string|null};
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
// Remove only recognizable sales boilerplate and contextual appliance model references.
// Never remove a requested MPN or infer supersession from a title.
function cleanTitle(title:string,mpn:string){
  return title.replace(/\b(?:same[- ]day|next[- ]day|free|fast|expedited)\s+ship(?:ping)?\b/gi," ")
    .replace(/\b(?:\d+\s*[- ]?\s*(?:day|days|month|months|year|years)\s+)?warranty\b/gi," ")
    .replace(/\b(?:\d+(?:\.\d+)?\s*(?:v(?:olts?)?|rpm|hz|watts?|amps?))\b/gi," ")
    .replace(/\b(?:for|from|fits|model(?:\s*(?:no|number|#))?)\s+([A-Z]{2,6}\d{3,7}[A-Z]{1,5}\d{0,3})\b/gi,(full,id:string)=>token(mpn).test(id)?full:" ")
    .replace(/\b(?:for|from|fits|model(?:\s*(?:no|number|#))?)\s+(?:washer|dryer)\s+([A-Z]{2,6}\d{3,7}[A-Z]{1,5}\d{0,3})\b/gi,(full,id:string)=>token(mpn).test(id)?full:" ")
    .replace(/\s*&\s*(?=[*.,!]*\s*$)/g," ").replace(/[*]+/g," ").trim();
}
const damaged=/\b(?:untested|un[\s-]*tested|not[\s-]+tested|as[\s-]*is|for[\s-]+parts|not[\s-]+working|non[\s-]*working|defective|damaged|broken|crack(?:ed|s)?|scratch(?:es|ed)?|dents?|chipp?ed|missing|repair(?:ed)?|condition unknown|read description)\b/i;
const bundle=/\b(?:kit|bundle|set|lot|pack|pair|combo|with harness|w\/\s*harness|with motor|with board|with panel|with element|and harness|and motor|and board|and panel|and element)\b/i;
function listingFamily(title:string):PartFamily{
  if(/\b(?:wiring|mounting|main|ui|control|motor)\s+harness\b/i.test(title)&&! /\b(?:with|includes?|and)\s+.*harness\b/i.test(title)&&! /\b(?:board|motor|pump)\s+(?:with|and|w\/)\b/i.test(title))return "wiring";
  if(/\b(?:touch[\s-]*pad|user interface|display|keypad|control panel|panel[\s-]*ui)\b/i.test(title)&&!/\b(?:shell|housing|bare|fascia only)\b/i.test(title))return "ui_panel";
  if(/\b(?:shell|housing|fascia|console cover)\b/i.test(title)&&!/\b(?:motor|pump|valve)\b/i.test(title))return "door_panel";
  return classifyFamily(title);
}
export function batchReviewGroups(rows:readonly BatchRow[]):BatchReviewGroup[]{
  const groups=new Map<string,BatchReviewGroup>();
  for(const r of rows){
    if(!r.groupKey||r.blocked)continue;
    const g=groups.get(r.groupKey)??{key:r.groupKey,mpn:r.matches[0],identifiers:r.alternateIds,rowKeys:[]};
    g.rowKeys.push(r.rowKey);groups.set(r.groupKey,g);
  }
  return [...groups.values()];
}
export function recommendNextBatchSize(current:number,rowCount:number,reconciles:boolean|null):number{
  return rowCount>=50||reconciles===false?Math.min(current,3):current;
}
export function parseBatchClipboard(raw:string,mpns:readonly string[],now=new Date(),parts:readonly BatchPart[]=[]):BatchPreview{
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
    const target=matches[0];
    const clean=target?cleanTitle(r.title,target):r.title;
    const expected=parts.find(p=>p.mpn===target);
    const actual=listingFamily(clean);
    // BOM generic family may classify UI mounting harness as UI; explicit component noun wins.
    const expectedFamily=expected?( /\bharness\b/i.test(expected.description)&&! /\b(?:with|includes?|and)\b/i.test(expected.description)?"wiring":expected.family):undefined;
    // Preserve identifiers that could be other OEM numbers; only explicit contextual
    // model strings and electrical specs are stripped. No alias or fitment inference.
    const alternateIds=[...new Set((clean.match(/[A-Z0-9][A-Z0-9._/-]{4,}/gi)??[]).filter(t=>/\d/.test(t)&&!matches.some(m=>t.toUpperCase()===m.toUpperCase())).map(t=>t.toUpperCase()))].sort();
    const badCondition=damaged.test(r.title);
    const multipleComponents=bundle.test(clean)||/\b(?:with|includes?)\s+(?:a\s+)?(?:control|pump|motor|harness|board|panel|element|thermostat|fuse)\b/i.test(clean);
    const mismatch=Boolean(expectedFamily&&expectedFamily!=="other"&&actual!=="other"&&actual!==expectedFamily);
    const ambiguousFamily=Boolean(expected&&(expectedFamily==="other"||actual==="other"));
    const blocked=duplicate||matches.length!==1||badCondition||mismatch;
    const groupKey=!blocked&&!multipleComponents&&!ambiguousFamily&&alternateIds.length>0&&expected?JSON.stringify([target,expectedFamily,alternateIds]):null;
    const reason=duplicate?"Possible duplicate — excluded without listing IDs":matches.length===0?"No exact requested MPN — excluded":matches.length>1?"Multiple requested MPNs — excluded":badCondition?"Damaged, untested or non-comparable condition — excluded":mismatch?"Listing family "+actual+" differs from BOM "+expectedFamily+" — excluded":multipleComponents?"Kit, bundle or additional component — review individually":ambiguousFamily?"Unclear part family — review individually":alternateIds.length>0?"Additional identifiers — confirm exact comparable part":null;
    return {...r,matches,blocked,reason,recommended:!blocked&&reason===null,exactTitleToken:matches.length===1,alternateIds,groupKey};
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
