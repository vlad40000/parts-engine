"use client";
import {useRef,useState} from "react";
import {batchResearchUrl,parseBatchClipboard,buildBatchObservations,batchReviewGroups,recommendNextBatchSize,type BatchPart,type BatchPreview} from "@/src/lib/batch-product-research";
import {summarizeProductRows} from "@/src/lib/product-research-rows";
import {saveSharedBatchResearchAction} from "@/app/shared-product-research-actions";
import type {SharedProductResearch} from "@/src/lib/shared-product-research";

const money=(c:number|null)=>c===null?"Unknown":"$"+(c/100).toFixed(2);
export function BatchProductResearch({mpns,parts,machineScope,onSaved,onClose,onNext,onSmallerBatch,onCoverage}:{mpns:string[];parts:BatchPart[];machineScope:string;onSaved:(rows:SharedProductResearch[])=>void;onClose:()=>void;onNext:()=>void;onSmallerBatch:()=>void;onCoverage:(max:number)=>void}){
  const [preview,setPreview]=useState<BatchPreview|null>(null);
  const [ids,setIds]=useState<string[]>([]);
  const [confirmed,setConfirmed]=useState(false);
  const [showAll,setShowAll]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(false);
  const [receipt,setReceipt]=useState<SharedProductResearch[]>([]);
  const groups=preview?batchReviewGroups(preview.rows):[];
  const lock=useRef(false);
  const [url,setUrl]=useState(()=>batchResearchUrl(mpns));
  function parse(raw:string){
    if(lock.current||saved)return;
    setPreview(null);setIds([]);setConfirmed(false);setError("");setNotice("");
    try{const p=parseBatchClipboard(raw,mpns,new Date(),parts);setPreview(p);setIds(p.rows.filter(r=>r.recommended).map(r=>r.rowKey));onCoverage(recommendNextBatchSize(mpns.length,p.rows.length,p.reconciles));}
    catch(e){setError(e instanceof Error?e.message:"Could not parse copied results.");}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(url);setNotice("Address copied. Paste it into your separate authorized eBay browser profile.");}
    catch{setNotice("Select and copy the address manually.");}
  }
  async function save(){
    if(lock.current||!preview||!confirmed||saved)return;
    lock.current=true;setSaving(true);setError("");
    try{
      const observations=buildBatchObservations(mpns,preview,ids,confirmed);
      const result=await saveSharedBatchResearchAction(JSON.parse(machineScope),observations);
      if(!result.ok){setError(result.message);return;}
      setReceipt(result.rows);setSaved(true);setNotice("Saved "+result.rows.length+" shared MPN observation(s). Unselected and unmatched parts remain unresolved.");onSaved(result.rows);
    }catch(e){setError(e instanceof Error?e.message:"Batch save could not be confirmed. Retry safely.");}
    finally{lock.current=false;setSaving(false);}
  }
  return <section className="card mb-4 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Batch SOLD screening · {mpns.length} MPNs</h3><button type="button" className="btn" disabled={saving} onClick={onClose}>{saved?"Return to queue":"Cancel batch"}</button></div>
    <p className="text-xs text-muted">Manual search in your separate eBay profile. One copy/paste, one confirmation, one database save. Partial reviewed evidence only; no automated eBay access.</p>
    <label className="block text-xs">Research address<input className="input block w-full" readOnly value={url} onFocus={e=>e.currentTarget.select()}/></label>
    <div className="my-2 flex gap-2"><button className="btn btn-primary" type="button" disabled={saving||saved} onClick={()=>void copy()}>Copy batch research address</button><button className="btn" type="button" disabled={saving||saved||!!preview} onClick={()=>setUrl(batchResearchUrl(mpns))}>Refresh address dates</button></div>
    <p className="text-sm break-words">{mpns.join(" OR ")}</p>
    <label className="my-2 block text-sm">Paste copied Product Research page here (automatic processing)
      <textarea className="input block w-full" rows={3} disabled={saving||saved} value="" onPaste={e=>{e.preventDefault();parse(e.clipboardData.getData("text/plain"));}} onChange={e=>{if(e.target.value)parse(e.target.value);}} placeholder="Ctrl+V — include query, Used, Last 90 days and listing rows"/>
    </label>
    <p className="text-xs text-muted">Copy one page only. Navigation/account text is discarded in the browser; raw clipboard and listing titles are never sent to the server.</p>
    {preview&&<>
      <p className="my-2 text-sm">{preview.rows.length} rows · {ids.length} selected · {preview.rows.filter(r=>r.blocked).length} excluded · {groups.length} alternate-identifier groups · {preview.rows.filter(r=>!r.blocked&&r.reason&&!r.groupKey).length} individual exceptions.</p>
      <p className="text-xs text-muted">Combined headline average {money(preview.combinedAverageCents)} · copied rows {money(summarizeProductRows(preview.rows).averageItemCents)}. {preview.reconciles===true?"Averages reconcile (not proof of complete coverage).":preview.reconciles===false?"Averages differ; copied rows may be partial or duplicated.":"Headline unavailable."} No combined averages or sell-through are attributed to individual parts.</p>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>MPN</th><th>Selected rows</th><th>Partial units</th><th>Weighted item average</th></tr></thead><tbody>{mpns.map(m=>{const picked=preview.rows.filter(r=>ids.includes(r.rowKey)&&r.matches[0]===m);const s=summarizeProductRows(picked);return <tr key={m}><td>{m}</td><td>{picked.length}</td><td>{picked.length?s.units:"Unknown"}</td><td>{money(s.averageItemCents)}</td></tr>;})}</tbody></table></div>
      {(preview.rows.length>=50||preview.reconciles===false)&&<div className="my-2 text-sm text-wait">Coverage warning: this page may be incomplete. Results remain partial. Future batch size reduced to at most three. {!saved&&mpns.length>2&&<button className="btn" type="button" disabled={saving} onClick={()=>{if(window.confirm("Discard this unsaved preview and retry fewer MPNs?"))onSmallerBatch();}}>Retry smaller batch</button>}</div>}
      {groups.length>0&&<section className="my-3"><h4 className="font-semibold text-sm">Review alternate identifiers once per group</h4><p className="text-xs text-muted">Same requested MPN, BOM family and additional identifier set. Accept only if all listed items are comparable; this does not establish an OEM alias or compatibility.</p>{groups.map(g=><details className="mb-2 border rounded p-2" key={g.key}><summary className="text-sm">{g.mpn} · {g.identifiers.join(", ")} · {g.rowKeys.length} rows ({g.rowKeys.filter(k=>ids.includes(k)).length} selected)</summary><div className="my-2 flex flex-wrap gap-2"><button type="button" className="btn" disabled={saving||saved} onClick={()=>{setIds(old=>[...new Set([...old,...g.rowKeys])]);setConfirmed(false);}}>Include this reviewed group</button><button type="button" className="btn" disabled={saving||saved} onClick={()=>{setIds(old=>old.filter(k=>!g.rowKeys.includes(k)));setConfirmed(false);}}>Exclude group</button></div>{preview.rows.filter(r=>g.rowKeys.includes(r.rowKey)).map(r=><label className="block text-xs mb-1" key={r.rowKey}><input type="checkbox" disabled={saving||saved} checked={ids.includes(r.rowKey)} onChange={e=>{setIds(old=>e.target.checked?[...new Set([...old,r.rowKey])]:old.filter(k=>k!==r.rowKey));setConfirmed(false);}}/> {r.title} · {r.units} units · {money(r.averageItemCents)} · {r.lastSold}</label>)}</details>)}</section>}
      <button className="btn my-2" type="button" onClick={()=>setShowAll(v=>!v)}>{showAll?"Show individual exceptions only":"Show all rows (including excluded and suggested matches)"}</button>
      <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Include</th><th>Listing</th><th>MPN</th><th>Units</th><th>Reason</th></tr></thead><tbody>{preview.rows.filter(r=>showAll||(!r.blocked&&r.reason!==null&&!r.groupKey)).map(r=><tr key={r.rowKey}><td><input type="checkbox" aria-label={"Include "+r.rowKey} checked={ids.includes(r.rowKey)} disabled={r.blocked||saving||saved} onChange={e=>{setIds(old=>e.target.checked?[...old,r.rowKey]:old.filter(x=>x!==r.rowKey));setConfirmed(false);}}/></td><td>{r.title}</td><td>{r.matches.join(", ")||"—"}</td><td>{r.units}</td><td>{r.reason??"Suggested — verify comparability"}</td></tr>)}</tbody></table></div>
      <p className="my-2 text-xs">Suggested clean matches are preselected; damaged/untested, family conflicts, duplicates and unmatched rows are excluded. Review grouped and individual exceptions, or expand all rows. Inclusion is your confirmation, not independent verification.</p>
      <div className="my-2 flex flex-wrap gap-2 text-sm">
        <label>Window start <input type="date" className="input" value={preview.windowStart} disabled={saving||saved} onChange={e=>{setPreview({...preview,windowStart:e.target.value,windowBasis:"operator_confirmed_dates"});setConfirmed(false);}}/></label>
        <label>Window end <input type="date" className="input" value={preview.windowEnd} disabled={saving||saved} onChange={e=>{setPreview({...preview,windowEnd:e.target.value,windowBasis:"operator_confirmed_dates"});setConfirmed(false);}}/></label>
      </div>
      {preview.windowBasis==="last90_calendar_estimate"&&<p className="text-xs text-wait">Exact displayed dates absent. Proposed current Eastern calendar dates are estimates. Estimated windows will not defer future individual research. Edit dates to match the actual display, or explicitly confirm displayed dates if known.</p>}
      {preview.windowBasis==="last90_calendar_estimate"&&<button type="button" className="btn" disabled={saving||saved} onClick={()=>{setPreview({...preview,windowBasis:"operator_confirmed_dates"});setConfirmed(false);}}>Displayed dates match these dates</button>}
      <label className="my-2 block text-sm"><input type="checkbox" checked={confirmed} disabled={saving||saved} onChange={e=>setConfirmed(e.target.checked)}/> I checked eBay US, Used, SOLD, current Last 90 days, the stated date basis and comparability of included rows. Results are partial, not full exact-MPN demand.</label>
      <button className="btn btn-primary" type="button" disabled={saving||saved||!confirmed||!ids.length} onClick={()=>void save()}>{saving?"Saving…":saved?"Batch saved":"Save selected MPN evidence"}</button>
    </>}
    {receipt.length>0&&<section className="my-3 border rounded p-2"><h4 className="font-semibold text-sm">Database save confirmed · {receipt.length} MPNs</h4>{receipt.map(r=><p className="text-sm" key={r.key}>{r.mpn} · {r.reviewedUnits??"Unknown"} partial units · {money(r.reviewedAverageCents)} weighted average · {r.windowEnd}</p>)}<p className="text-xs text-muted">Available on matching fleet BOMs under shared evidence. Authoritative Stored sold 90d / Stored avg price are unchanged.</p></section>}
    <div className="my-2"><button className="btn" type="button" disabled={saving} onClick={onNext}>{saved?"Next batch":"Pass over this batch (unresolved) & next"}</button><p className="text-xs text-muted">Passed-over MPNs are only removed from this open workspace’s batch sequence, not marked researched or zero sales.</p></div>
    {error&&<p role="alert" className="text-sm text-stop">{error}</p>}{notice&&<p role="status" className="text-sm">{notice}</p>}
  </section>;
}
