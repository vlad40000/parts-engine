"use client";
import { useState } from "react";
import { parseResearchClipboard, buildRowReview, summarizeProductRows, type ProductResearchRow } from "@/src/lib/product-research-rows";
import { PRODUCT_RESEARCH_URL, productResearchSearchUrl, makeProductObservation, type ProductFields, type ProductObservation } from "@/src/lib/product-research";
const empty = (): ProductFields => ({windowStart:"",windowEnd:"",sold90:"",averageItem:"",averageShipping:"",sellThrough:"",freeShipping:"",sellerCount:""});
const fields = [
  ["sold90","Reported whole-query units sold (if available)"],["averageItem","Average item sold price (USD)"],["averageShipping","Average shipping (USD)"],
  ["sellThrough","Reported sell-through (%)"],["freeShipping","Reported free shipping (%)"],["sellerCount","Total sellers"]
] as const;
export function ProductResearchEntry({mpn,disabled,onSave}:{mpn:string;disabled:boolean;onSave:(o:ProductObservation)=>boolean|Promise<boolean>}){
  const [values,setValues]=useState<ProductFields>(empty);
  const [reviewed,setReviewed]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [raw,setRaw]=useState("");
  const [rows,setRows]=useState<ProductResearchRow[]>([]);
  const [ids,setIds]=useState<string[]>([]);
  const summary=summarizeProductRows(rows.filter(r=>ids.includes(r.rowKey)));
  function parseRows(){
    setRows([]);setIds([]);setValues(empty());setReviewed(false);setError("");setMessage("");
    try{const {rows:parsed,headline}=parseResearchClipboard(raw,mpn);setValues(headline??empty());setRows(parsed);setRaw("");setMessage(headline?"Copied headline fields and dates populated; verify them before saving.":"Rows parsed; enter the displayed dates manually.");}
    catch(e){setError(e instanceof Error?e.message:"Unsupported listing table.");}
  }
  const update=(key:keyof ProductFields,value:string)=>{setValues(v=>({...v,[key]:value}));setReviewed(false);setError("");};
  async function copy(value:string,label:string){
    try{await navigator.clipboard.writeText(value);setMessage(label+" copied.");}
    catch{setMessage("Clipboard unavailable; select and copy the displayed text manually.");}
  }
  function openSearch(){
    try{
      window.open(productResearchSearchUrl(mpn),"_blank","noopener,noreferrer");
      setMessage("Check the MPN, Used condition and Last 90 days in eBay. Click Research there if needed.");
    }catch(e){setError(e instanceof Error?e.message:"Use the generic Product Research link.");}
  }
  async function copySearch(){
    try{await copy(productResearchSearchUrl(mpn),"Part research URL");}
    catch(e){setError(e instanceof Error?e.message:"Use the generic Product Research link.");}
  }
  async function save(){
    try{
      if(raw.trim())throw new Error("Parse or clear the pending clipboard text before saving.");
      const o=makeProductObservation(mpn,values,reviewed,new Date(),ids.length?buildRowReview(rows,ids):undefined);
      if(await onSave(o)){setValues(empty());setReviewed(false);setError("");setRows([]);setIds([]);setRaw("");}
    }catch(e){setError(e instanceof Error?e.message:"Could not save Product Research evidence.");}
  }
  return <section className="card mb-3 p-3">
    <h3 className="font-semibold">eBay Product Research · {mpn}</h3>
    <p className="text-xs text-muted">Primary source. Manually use your authorized eBay Seller Hub session. Search only the exact MPN, select Used, eBay US, SOLD and Last 90 days. eBay may return related MPNs or bundles even for an exact query. Headline metrics describe the returned search results, not verified exact-MPN sales. No automatic navigation or data retrieval.</p>
    <div className="my-2 flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-primary" onClick={openSearch}>Research Part ↗</button>
      <button type="button" className="btn" onClick={()=>void copySearch()}>Copy part research URL</button>
      <button type="button" className="btn" onClick={()=>void copy(mpn,"Exact MPN")}>Copy exact MPN</button>
      <a className="btn" href={PRODUCT_RESEARCH_URL} target="_blank" rel="noopener noreferrer">Open generic Product Research ↗</a>
      <button type="button" className="btn" onClick={()=>void copy(PRODUCT_RESEARCH_URL,"Clean generic URL")}>Copy generic URL</button>
    </div>
    <p className="text-xs text-muted">Research Part builds a clean, prefilled URL at click time for the current Eastern calendar date and the prior 90 days. Check the actual displayed filters and dates; use the generic link if eBay changes or rejects the parameters. No automatic clicks or page reads.</p>
    {message && <p role="status" className="text-xs">{message}</p>}
    <p className="my-2 text-xs text-muted">Copy only the reported whole-query numeric aggregates. Leave total units sold blank if no whole-query total is reported; do not use the count of listings or a partial sum. Blank means unknown; enter 0 only when eBay explicitly reports zero. Do not combine reviewed subset totals with headline averages. No account details, screenshots, HTML or tokens.</p>
    <div className="grid gap-2 text-sm sm:grid-cols-2">
      <label>Displayed start date<input className="input block w-full" type="date" value={values.windowStart} disabled={disabled} onChange={e=>update("windowStart",e.target.value)}/></label>
      <label>Displayed end date<input className="input block w-full" type="date" value={values.windowEnd} disabled={disabled} onChange={e=>update("windowEnd",e.target.value)}/></label>
      {fields.map(([key,label])=><label key={key}>{label}<input className="input block w-full" inputMode={key==="sold90"||key==="sellerCount"?"numeric":"decimal"} maxLength={24} placeholder="Unknown" value={values[key]} disabled={disabled} onChange={e=>update(key,e.target.value)}/></label>)}
    </div>
    <section className="my-3 border border-line p-2">
      <h4 className="font-semibold text-sm">Review manually copied listing rows</h4>
      <p className="text-xs text-muted">Paste the manually copied research results as plain text or the supported Markdown table. Include search context and headline for automatic field entry. Do not paste account information or HTML. Plain text has no listing IDs; copy one page only and never combine its totals with other pasted pages. Nothing is selected automatically; a title match is not proof of the correct part. A new paste clears previous draft values. Parse or clear pending text before saving.</p>
      <textarea className="input my-2 block w-full" rows={4} maxLength={250000} value={raw} disabled={disabled} placeholder="Paste copied Product Research results here" onChange={e=>{setRaw(e.target.value);setRows([]);setIds([]);setValues(empty());setReviewed(false);setError("");setMessage("");}}/>
      <button type="button" className="btn" disabled={disabled||!raw.trim()} onClick={parseRows}>Parse listing rows</button>
      {rows.length>0 && <><p className="text-xs text-muted">{rows.length} parsed rows; select only comparable used parts with the exact MPN. {rows.some(r=>r.listingId===null)&&"Listing IDs unavailable; row numbers are local to this paste only."}</p>
      <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Review</th><th>Title</th><th>Units</th><th>Item sales</th><th>Last sold</th></tr></thead><tbody>{rows.map(r=><tr key={r.rowKey}><td><input type="checkbox" aria-label={"Include listing "+r.rowKey} disabled={disabled||!r.exactTitleToken} checked={ids.includes(r.rowKey)} onChange={e=>{setIds(old=>e.target.checked?[...old,r.rowKey]:old.filter(id=>id!==r.rowKey));setReviewed(false);}}/></td><td>{r.title}<div className="text-muted">{!r.exactTitleToken?"MPN absent — excluded":r.reviewWarning??"Exact token — verify part"}</div></td><td>{r.units}</td><td>${(r.itemSalesCents/100).toFixed(2)}</td><td>{r.lastSold}</td></tr>)}</tbody></table></div>
      <p className="text-sm font-semibold">{ids.length} selected rows · {summary.units} reported units · {summary.averageItemCents===null?"Unknown":("$"+(summary.averageItemCents/100).toFixed(2))} weighted item average</p><p className="text-xs text-muted">Selected subset only, not complete exact-MPN demand. No subset sell-through or shipping aggregate inferred.</p></>}
    </section>
    <label className="my-2 block text-sm"><input type="checkbox" checked={reviewed} disabled={disabled} onChange={e=>setReviewed(e.target.checked)}/> I checked the exact search MPN, Used condition, eBay US, SOLD and displayed date range. Headline metrics are query-level and unverified. I reviewed the comparability of any selected listing rows; they remain a partial sample.</label>
    {error && <p role="alert" className="text-sm text-stop">{error}</p>}
    <button type="button" className="btn btn-primary" disabled={disabled||!reviewed||Boolean(raw.trim())} onClick={()=>void save()}>Save Product Research &amp; next</button>
    <p className="mt-2 text-xs text-muted">Operator-reported query aggregate; may include other MPNs. Saved as shared research evidence when the server confirms, not independently verified or used for harvest qualification.</p>
  </section>;
}
