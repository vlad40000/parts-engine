import { z } from "zod";
import { validResearchMpn } from "./ebay-sold-preview";
const maxRows=500;
const amount=z.number().int().nonnegative().max(100000000);
const rowSchema=z.object({
  listingId:z.string().regex(/^\d{9,15}$/).nullable(),
  pasteRow:z.number().int().positive().max(maxRows).optional(),
  units:z.number().int().positive().max(100000),
  averageItemCents:amount.positive(),
  averageShippingCents:amount.nullable(),
  itemSalesCents:amount.positive(),
  lastSold:z.string().refine(s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s)
}).strict().refine(r=>r.listingId!==null||r.pasteRow!==undefined,"Missing paste-local row ordinal.").refine(r=>Math.abs(r.averageItemCents*r.units-r.itemSalesCents)<=r.units/2+1,"Reported unit price and item sales do not reconcile.");
export const rowReviewSchema=z.object({
  scope:z.literal("operator_reviewed_partial_rows"),
  copiedRowCount:z.number().int().positive().max(maxRows),
  selected:z.array(rowSchema).min(1).max(maxRows)
}).strict().superRefine((r,ctx)=>{
  if(r.selected.length>r.copiedRowCount||new Set(r.selected.map(x=>x.listingId??"paste:"+x.pasteRow)).size!==r.selected.length||r.selected.some(x=>x.pasteRow!==undefined&&x.pasteRow>r.copiedRowCount)||new Set(r.selected.map(x=>x.listingId===null)).size>1)
    ctx.addIssue({code:"custom",message:"Invalid reviewed row count or duplicate listing ID."});
});
export type RowReview=z.infer<typeof rowReviewSchema>;
export type ProductResearchRow=z.infer<typeof rowSchema>&{rowKey:string;title:string;exactTitleToken:boolean;reviewWarning:string|null};
export type CopiedQueryFields={windowStart:string;windowEnd:string;sold90:string;averageItem:string;averageShipping:string;sellThrough:string;freeShipping:string;sellerCount:string};
function dollars(s:string):number{
  const m=/^\$(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})$/.exec(s);
  if(!m)throw Error("Expected a USD amount.");
  return Number(m[1].replaceAll(",",""))*100+Number(m[2]);
}
function date(s:string):string{
  const m=/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/.exec(s);
  if(!m)throw Error("Expected a listing's last-sold date.");
  const month="Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").indexOf(m[1]);
  const d=new Date(Date.UTC(Number(m[3]),month,Number(m[2])));
  if(d.getUTCMonth()!==month||d.getUTCDate()!==Number(m[2]))throw Error("Invalid last-sold date.");
  return d.toISOString().slice(0,10);
}
/** Parse observed manually copied Markdown or plain-text listing tables. No HTML, requests or clipboard reads. */
export function parseProductResearchRows(raw:string,mpn:string):ProductResearchRow[]{
  if(validResearchMpn(mpn)!==mpn)throw Error("Invalid exact MPN.");
  if(raw.length>250000||/<(?:[a-z!/])/i.test(raw))throw Error("Paste only the supported text table, not HTML.");
  const escaped=mpn.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&");
  const exact=new RegExp("(^|[^A-Z0-9])"+escaped+"(?![A-Z0-9])","i");
  if(!raw.split(/\r?\n/).some(l=>l.trim().startsWith("|")))return parsePlainRows(raw,exact);
  const rows:ProductResearchRow[]=[];
  const seen=new Set<string>();
  for(const line of raw.split(/\r?\n/)){
    const s=line.trim();
    if(!s.startsWith("|"))continue;
    const c=s.replace(/^\|/,"").replace(/\|$/,"").split("|").map(x=>x.trim());
    if(c[0]==="Listing"||c.every(x=>/^:?-+:?$/.test(x)))continue;
    const link=/^\[([^\]\r\n]{1,300})\]\(https:\/\/www\.ebay\.com\/itm\/(\d{9,15})\)$/.exec(c[1]??"");
    if(c.length!==11||!link||c[2]!=="Edit"||!/^(?:Fixed price|Auction)$/.test(c[4])||!/^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(c[7]))
      throw Error("Unsupported or incomplete listing table row. Copy the complete listing table in the supported format.");
    const row=rowSchema.parse({listingId:link[2],units:Number(c[7].replaceAll(",","")),averageItemCents:dollars(c[3]),averageShippingCents:/^(?:–|—|-)$/.test(c[5])?null:dollars(c[5]),itemSalesCents:dollars(c[8]),lastSold:date(c[10])});
    if(seen.has(link[2]))throw Error("Duplicate listing ID; remove duplicate rows before reviewing.");
    seen.add(link[2]);
    if(rows.length>=maxRows)throw Error("Too many listing rows.");
    const title=link[1];
    rows.push({...row,rowKey:link[2],title,exactTitleToken:exact.test(title),reviewWarning:/\b(?:kit|bundle|set|lot|pack|for parts|not working|fuse|cut.?off|compatible|fits|replacement)\b|&/i.test(title)?"Review components, kit contents and comparability":null});
  }
  if(!rows.length)throw Error("No supported listing rows found. Use the manual aggregate entry or provide the listing table as Markdown.");
  return rows;
}
export function buildRowReview(rows:ProductResearchRow[],ids:string[]):RowReview{
  if(new Set(ids).size!==ids.length)throw Error("Duplicate selection.");
  const picked=rows.filter(r=>ids.includes(r.rowKey));
  if(picked.length!==ids.length||picked.some(r=>!r.exactTitleToken))throw Error("Select only rows mentioning the exact MPN; review their comparability.");
  return rowReviewSchema.parse({scope:"operator_reviewed_partial_rows",copiedRowCount:rows.length,selected:picked.map(r=>({listingId:r.listingId,...(r.pasteRow!==undefined?{pasteRow:r.pasteRow}:{}),units:r.units,averageItemCents:r.averageItemCents,averageShippingCents:r.averageShippingCents,itemSalesCents:r.itemSalesCents,lastSold:r.lastSold}))});
}
export function summarizeProductRows(rows:readonly Pick<ProductResearchRow,"units"|"itemSalesCents">[]){
  const units=rows.reduce((s,r)=>s+r.units,0),itemSalesCents=rows.reduce((s,r)=>s+r.itemSalesCents,0);
  return {units,itemSalesCents,averageItemCents:units?Math.round(itemSalesCents/units):null};
}

const cleanLines=(raw:string)=>raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
function parsePlainRows(raw:string,exact:RegExp,allowDuplicateCandidates=false):ProductResearchRow[]{
  const lines=cleanLines(raw);
  const header=["Listing","Actions","Avg sold price","Avg shipping","Total sold","Item sales","Bids","Date last sold"];
  const at=lines.findIndex((_,i)=>header.every((v,j)=>lines[i+j]===v));
  let i=at>=0?at+header.length:0;
  const rows:ProductResearchRow[]=[];
  const seen=new Set<string>();
  const normalized=(s:string)=>s.replace(/\s+/g," ").trim();
  while(i<lines.length){
    if(/^Page \d+$/.test(lines[i])){
      if(i+3!==lines.length||lines[i+1]!=="Results per page"||!/^(?:10|20|50)$/.test(lines[i+2]))throw Error("Unsupported table footer or multiple pasted pages.");
      break;
    }
    const c=lines.slice(i,i+12);
    if(c.length!==12||c[1]!==", preview full size image"||normalized(c[0])!==normalized(c[2])||c[0].length>300||c[3]!=="Edit"||!/^(?:Fixed price|Auction)$/.test(c[5])||!/^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(c[8])||!/^\d{1,3}(?:\.\d{1,2})?% Free shipping$/.test(c[7]))
      throw Error("Unsupported or incomplete plain-text row. Copy the complete listing table once.");
    if(rows.length>=maxRows)throw Error("Too many listing rows.");
    const row=rowSchema.parse({listingId:null,pasteRow:rows.length+1,units:Number(c[8].replaceAll(",","")),averageItemCents:dollars(c[4]),averageShippingCents:/^(?:–|—|-)$/.test(c[6])?null:dollars(c[6]),itemSalesCents:dollars(c[9]),lastSold:date(c[11])});
    const title=c[2];
    const fingerprint=JSON.stringify([normalized(title).toLowerCase(),row.units,row.averageItemCents,row.averageShippingCents,row.itemSalesCents,row.lastSold]);
    if(!allowDuplicateCandidates&&seen.has(fingerprint))throw Error("Repeated indistinguishable rows; copy one page only. Listing IDs are absent.");
    seen.add(fingerprint);
    rows.push({...row,rowKey:"paste:"+row.pasteRow,title,exactTitleToken:exact.test(title),reviewWarning:/\b(?:kit|bundle|set|lot|pack|for parts|not working|fuse|cut.?off|compatible|fits|replacement)\b|&/i.test(title)?"Review components, kit contents and comparability":null});
    i+=12;
  }
  if(!rows.length)throw Error("No supported plain-text listing rows found.");
  return rows;
}
/** Only fill headline fields when the copied search context matches the current MPN.
 * Neither selected tab nor result completeness can be proven from plain text. */
export function parseCopiedQueryFields(raw:string,mpn:string):CopiedQueryFields|null{
  if(raw.length>250000||/<(?:[a-z!/])/i.test(raw))throw Error("Paste only text.");
  const lines=cleanLines(raw);
  const at=lines.indexOf("Last 90 days");
  if(at<0)return null;
  if(lines[at-1]!==mpn||lines[at-2]!=="ebay.com"||!lines.includes("Used")||!lines.includes("SoldActive"))
    throw Error("Copied search context does not match the selected MPN, marketplace or filters.");
  const range=/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4} [–—-] (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}$/;
  const matches=lines.filter(s=>range.test(s));
  if(matches.length!==1)throw Error("Expected one displayed research date range.");
  const [start,end]=matches[0].split(/ [–—-] /);
  const value=(label:string,pattern:RegExp)=>{
    const indices=lines.flatMap((v,i)=>v===label?[i]:[]);
    if(indices.length!==1||!pattern.test(lines[indices[0]-1]??""))throw Error("Missing or ambiguous headline "+label+".");
    return lines[indices[0]-1];
  };
  // The table header also contains Avg sold price and Avg shipping, so restrict to headline.
  const header=lines.indexOf("Listing");
  if(header<0)throw Error("Expected listing table header.");
  lines.splice(header);
  return {windowStart:date(start),windowEnd:date(end),sold90:"",
    averageItem:value("Avg sold price",/^\$\d[\d,]*\.\d{2}$/),averageShipping:value("Avg shipping",/^\$\d[\d,]*\.\d{2}$/),
    sellThrough:value("Sell-through",/^\d+(?:\.\d{1,2})?%$/),freeShipping:value("Free shipping",/^\d+(?:\.\d{1,2})?%$/),sellerCount:value("Total sellers",/^\d[\d,]*$/)};
}

/** A paste is one atomic parse result; no headline or row data survives a rejected paste. */
export function parseResearchClipboard(raw:string,mpn:string){
  const rows=parseProductResearchRows(raw,mpn);
  const headline=parseCopiedQueryFields(raw,mpn);
  return {rows,headline};
}

/** Batch screening alone may retain suspect plain-text duplicates for quarantine. */
export function parseBatchPlainRows(raw:string):ProductResearchRow[]{
  if(raw.length>250000||/<(?:[a-z!/])/i.test(raw))throw Error("Paste only supported plain text, not HTML.");
  return parsePlainRows(raw,/(?!)/,true);
}
