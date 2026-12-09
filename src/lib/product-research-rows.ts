import { z } from "zod";
import { validResearchMpn } from "./ebay-sold-preview";
const maxRows=500;
const amount=z.number().int().nonnegative().max(100000000);
const rowSchema=z.object({
  listingId:z.string().regex(/^\d{9,15}$/),
  units:z.number().int().positive().max(100000),
  averageItemCents:amount.positive(),
  averageShippingCents:amount.nullable(),
  itemSalesCents:amount.positive(),
  lastSold:z.string().refine(s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s)
}).strict().refine(r=>Math.abs(r.averageItemCents*r.units-r.itemSalesCents)<=r.units/2+1,"Reported unit price and item sales do not reconcile.");
export const rowReviewSchema=z.object({
  scope:z.literal("operator_reviewed_partial_rows"),
  copiedRowCount:z.number().int().positive().max(maxRows),
  selected:z.array(rowSchema).min(1).max(maxRows)
}).strict().superRefine((r,ctx)=>{
  if(r.selected.length>r.copiedRowCount||new Set(r.selected.map(x=>x.listingId)).size!==r.selected.length)
    ctx.addIssue({code:"custom",message:"Invalid reviewed row count or duplicate listing ID."});
});
export type RowReview=z.infer<typeof rowReviewSchema>;
export type ProductResearchRow=z.infer<typeof rowSchema>&{title:string;exactTitleToken:boolean;reviewWarning:string|null};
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
/** Parse only the observed manually copied Markdown listing table. No HTML, requests or clipboard reads. */
export function parseProductResearchRows(raw:string,mpn:string):ProductResearchRow[]{
  if(validResearchMpn(mpn)!==mpn)throw Error("Invalid exact MPN.");
  if(raw.length>250000||/<(?:[a-z!/])/i.test(raw))throw Error("Paste only the supported text table, not HTML.");
  const escaped=mpn.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&");
  const exact=new RegExp("(^|[^A-Z0-9])"+escaped+"(?![A-Z0-9])","i");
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
    if(seen.has(row.listingId))throw Error("Duplicate listing ID; remove duplicate rows before reviewing.");
    seen.add(row.listingId);
    if(rows.length>=maxRows)throw Error("Too many listing rows.");
    const title=link[1];
    rows.push({...row,title,exactTitleToken:exact.test(title),reviewWarning:/\b(?:kit|bundle|set|lot|pack|for parts|not working|fuse|cut.?off|compatible|fits|replacement)\b|&/i.test(title)?"Review components, kit contents and comparability":null});
  }
  if(!rows.length)throw Error("No supported listing rows found. Use the manual aggregate entry or provide the listing table as Markdown.");
  return rows;
}
export function buildRowReview(rows:ProductResearchRow[],ids:string[]):RowReview{
  if(new Set(ids).size!==ids.length)throw Error("Duplicate selection.");
  const picked=rows.filter(r=>ids.includes(r.listingId));
  if(picked.length!==ids.length||picked.some(r=>!r.exactTitleToken))throw Error("Select only rows mentioning the exact MPN; review their comparability.");
  return rowReviewSchema.parse({scope:"operator_reviewed_partial_rows",copiedRowCount:rows.length,selected:picked.map(r=>({listingId:r.listingId,units:r.units,averageItemCents:r.averageItemCents,averageShippingCents:r.averageShippingCents,itemSalesCents:r.itemSalesCents,lastSold:r.lastSold}))});
}
export function summarizeProductRows(rows:readonly Pick<ProductResearchRow,"units"|"itemSalesCents">[]){
  const units=rows.reduce((s,r)=>s+r.units,0),itemSalesCents=rows.reduce((s,r)=>s+r.itemSalesCents,0);
  return {units,itemSalesCents,averageItemCents:units?Math.round(itemSalesCents/units):null};
}
