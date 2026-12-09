"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { loadSharedProductResearchAction, saveSharedProductResearchAction } from "@/app/shared-product-research-actions";
import { reusableSharedEvidence, type SharedProductResearch } from "@/src/lib/shared-product-research";
import { PART_FAMILIES } from "@/src/lib/part-family";
import { buildMachineResearchQueue, DEFAULT_RESEARCH_OPTIONS, needsSoldResearch, type ResearchOptions, type ResearchPart, type ResearchSort } from "@/src/lib/machine-research";
import { EbaySoldPreview } from "@/src/components/ebay-sold-preview";
import { canonicalizeMpn } from "@/src/lib/mpn";
import { ResearchSampleEntry } from "@/src/components/research-sample-entry";
import { ProductResearchEntry } from "@/src/components/product-research-entry";
import { BatchProductResearch } from "@/src/components/batch-product-research";
import type { ProductObservation } from "@/src/lib/product-research";
import { summarizeProductRows } from "@/src/lib/product-research-rows";
import { beginResearchSession, emptyResearchSession, encodeResearchSession, finishResearchItem, makeObservation, readResearchSession, sampleStats, type ResearchSession, type SampleObservation } from "@/src/lib/machine-research-session";

const money = (n: number | null) => n == null ? "Unknown" : "$" + n.toFixed(2);
const familyLabel = (s: string) => s.replaceAll("_", " ");
export function MachineResearch({ parts, machineScope, sharedMaxAgeDays }: { parts: ResearchPart[]; machineScope: string; sharedMaxAgeDays:number }) {
  const router=useRouter();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ResearchOptions>(DEFAULT_RESEARCH_OPTIONS);
  const [session,setSession]=useState<ResearchSession>(emptyResearchSession);
  const [loaded,setLoaded]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const [error,setError]=useState("");
  const previous=useRef<string|null>(null);
  const [shared,setShared]=useState<SharedProductResearch[]>([]);
  const [sharedStatus,setSharedStatus]=useState<"loading"|"ready"|"error">("loading");
  const [sharedMessage,setSharedMessage]=useState("");
  const [saving,setSaving]=useState(false);
  const [batch,setBatch]=useState<string[]|null>(null);
  const [batchSize,setBatchSize]=useState(5);
  const [batchNotice,setBatchNotice]=useState("");
  const [attempted,setAttempted]=useState<string[]>([]);
  const savingRef=useRef(false);
  const busy=blocked||saving;
  const sharedByKey=new Map(shared.map(s=>[s.key,s]));
  const canReuseBatch=(p:ResearchPart)=>!p.forceResearch&&reusableSharedEvidence(sharedByKey.get(canonicalizeMpn(p.mpn)),sharedMaxAgeDays);
  const canReuse=(p:ResearchPart)=>!sharedByKey.get(canonicalizeMpn(p.mpn))?.batchScreening&&canReuseBatch(p);
  const key="parts-engine:machine-sold:v1:"+machineScope;
  const byMpn=new Map(parts.map(p=>[p.mpn.trim(),{...p,mpn:p.mpn.trim()}]));
  const prepared=parts.map(p=>({...p,sharedResearchReusable:canReuse(p)}));
  const plan=buildMachineResearchQueue(prepared,options);
  const batchPlan=buildMachineResearchQueue(parts.filter(p=>!attempted.includes(canonicalizeMpn(p.mpn))).map(p=>({...p,sharedResearchReusable:canReuseBatch(p)})),options);
  const batchCandidates=batchPlan.queue.slice(0,batchSize).map(p=>p.mpn);
  const latestProduct=new Map(session.productObservations.map(o=>[o.mpn,o]));
  const run=session.queue.length ? session.queue.map(mpn=>byMpn.get(mpn)??null) : null;
  const invalidRun=Boolean(run?.some(p=>p===null||p.family==="compressor"));
  const index=session.index;
  const selected=invalidRun?null:run?.[index];
  const outcomes=new Map(session.outcomes.map(o=>[o.mpn,o.outcome]));
  const done=session.outcomes.length;
  const latest=new Map(session.observations.map(o=>[o.mpn,o]));
  const update = <K extends keyof ResearchOptions,>(key: K, value: ResearchOptions[K]) =>
    setOptions(old => ({ ...old, [key]: value }));
  async function refreshShared(){
    setSharedStatus("loading");setSharedMessage("");
    try{const r=await loadSharedProductResearchAction(JSON.parse(machineScope));if(r.ok){setShared(r.rows);setSharedStatus("ready");}else{setShared([]);setSharedStatus("error");setSharedMessage(r.message);}}
    catch{setShared([]);setSharedStatus("error");setSharedMessage("Could not load shared research. Reopen or refresh; do not assume research is missing.");}
  }
  function toggle(){
    if(savingRef.current||batch)return;
    if(!open)void refreshShared();
    if(!loaded){
      try {
        const raw=window.localStorage.getItem(key);
        setSession(readResearchSession(raw));previous.current=raw;setBlocked(false);setError("");
      }catch{setBlocked(true);setError("Saved research could not be read. No data was overwritten. Use the original browser profile or recover the saved data before starting a new session.");}
      setLoaded(true);
    }
    setOpen(v=>!v);
  }
  function persist(next:ResearchSession):boolean{
    if(blocked||!loaded)return false;
    try{
      if(window.localStorage.getItem(key)!==previous.current){
        setBlocked(true);throw new Error("This session changed in another tab. Refresh this page before making more changes.");
      }
      const raw=encodeResearchSession(next);
      window.localStorage.setItem(key,raw);
      previous.current=raw;setSession(next);setError("");return true;
    }catch(e){setError(e instanceof Error?e.message:"Research could not be saved.");return false;}
  }
  function start(){if(savingRef.current||sharedStatus==="loading")return;try{persist(beginResearchSession(session,plan.queue.map(p=>p.mpn)));}catch(e){setError(e instanceof Error?e.message:"Could not start queue.");}}
  function move(i:number){if(savingRef.current)return;persist({...session,index:i});}
  function finish(outcome:"reviewed"|"skipped",observation?:SampleObservation, productObservation?:ProductObservation):boolean{
    if(!selected||invalidRun||savingRef.current)return false;
    try{return persist(finishResearchItem(session,outcome,observation,productObservation));}
    catch(e){setError(e instanceof Error?e.message:"Could not record research.");return false;}
  }
  async function saveProduct(o:ProductObservation,advance=true):Promise<boolean>{
    if(!selected||invalidRun||blocked||savingRef.current||o.mpn!==selected.mpn)return false;
    savingRef.current=true;setSaving(true);setError("");setSharedMessage("");
    try{
      const next=advance?finishResearchItem(session,"reviewed",undefined,o):session;
      const result=await saveSharedProductResearchAction(JSON.parse(machineScope),o);
      if(!result.ok){setError(result.message);return false;}
      setShared(old=>{const prior=old.find(x=>x.key===result.row.key);return prior&&(prior.windowEnd>result.row.windowEnd||(prior.windowEnd===result.row.windowEnd&&prior.observedAt>result.row.observedAt))?old:[...old.filter(x=>x.key!==result.row.key),result.row];});
      setSharedMessage("Shared evidence saved permanently.");router.refresh();
      if(advance&&!persist(next)){setSharedMessage("Shared evidence saved permanently, but local queue advance failed. Retry or refresh; identical shared saves are deduplicated.");return false;}
      return true;
    }catch{setError("Shared save or queue update could not be confirmed. Retry; identical shared evidence is deduplicated.");return false;}
    finally{savingRef.current=false;setSaving(false);}
  }
  function reset(){
    if(savingRef.current)return;
    if(!window.confirm("Start a new queue? Saved observations will be retained; current queue review markers will be cleared."))return;
    persist(beginResearchSession(session,[]));
  }
  function exportObservations(){
    const url=URL.createObjectURL(new Blob([JSON.stringify({version:2,observations:session.observations,productObservations:session.productObservations},null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="machine-sold-observations.json";a.click();URL.revokeObjectURL(url);
  }
  return <section className="card mb-5 p-4" id="machine-research">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-semibold">Research Machine · eBay SOLD</h2>
      <p className="text-xs text-muted">Prioritize exact BOM MPNs using existing market facts, new price and part family. No automatic eBay requests or changes to harvest qualification.</p></div>
      <button type="button" className="btn btn-primary" onClick={toggle} aria-expanded={open}>{open ? "Hide research workspace" : "Research Machine"}</button>
    </div>
    {open && <div className="mt-4">
      {error && <p role="alert" className="mb-2 text-sm text-stop">{error}</p>}
      <p className="mb-2 text-xs text-muted">Product Research saves to shared database evidence before advancing. Queue position, earlier local history and fallback samples remain browser-local. Not authoritative market facts.</p>
      <div className="mb-2 text-xs"><span role="status">{sharedStatus==="loading"?"Loading shared research…":sharedStatus==="ready"?`${shared.length} exact-MPN shared observations available for this BOM.`:"Shared research unavailable; duplicate research may occur."} {sharedMessage}</span> <button type="button" className="btn" disabled={saving||sharedStatus==="loading"} onClick={()=>void refreshShared()}>Refresh shared research</button></div>
      {shared.length>0&&<details open className="mb-3 text-sm"><summary>Saved shared Product Research evidence ({shared.length})</summary><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>MPN</th><th>Window end</th><th>Origin machine</th><th>Query average (unverified)</th><th>Reviewed partial units</th><th>Reviewed weighted average</th><th>Reviewed weighted shipping</th></tr></thead><tbody>{shared.map(s=><tr key={s.key}><td>{s.mpn}{s.batchScreening&&<div className="text-xs text-muted">Batch partial screening{ s.windowBasis==="last90_calendar_estimate"?" · estimated dates":""}</div>}</td><td>{s.windowEnd}</td><td>{s.originMachineNo}</td><td>{money(s.queryAverageCents===null?null:s.queryAverageCents/100)}</td><td>{s.reviewedUnits??"Unknown"}</td><td>{money(s.reviewedAverageCents===null?null:s.reviewedAverageCents/100)}</td><td>{money(s.reviewedShippingCents==null?null:s.reviewedShippingCents/100)}</td></tr>)}</tbody></table></div></details>}
      <button type="button" className="btn mb-2" disabled={!session.observations.length&&!session.productObservations.length} onClick={exportObservations}>Export {session.observations.length+session.productObservations.length} saved observation(s) (JSON)</button>
      {session.observations.length>0 && <details className="mb-3 text-sm"><summary className="cursor-pointer">Saved observation history ({session.observations.length})</summary>
        <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>MPN</th><th>Recorded</th><th>Source</th><th>Observed</th><th>Known price</th><th>Average</th><th>Median</th></tr></thead><tbody>
        {session.observations.map((o,i)=>{const s=sampleStats(o.pricesCents);return <tr key={i}><td>{o.mpn}</td><td>{o.observedAt}</td><td>{o.source.replaceAll("_"," ")}</td><td>{s.observed}</td><td>{s.known}</td><td>{money(s.average)}</td><td>{money(s.median)}</td></tr>;})}
        </tbody></table></div></details>}
      {session.productObservations.length>0 && <details className="mb-3 text-sm"><summary className="cursor-pointer">Product Research query history — exact-MPN comparability unverified ({session.productObservations.length})</summary><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>MPN</th><th>Window</th><th>Recorded</th><th>Query units sold</th><th>Query avg item</th><th>Avg shipping</th><th>Sell-through</th><th>Free shipping</th><th>Sellers</th><th>Reviewed partial rows</th></tr></thead><tbody>{session.productObservations.map((o,i)=><tr key={i}><td>{o.mpn}</td><td>{o.windowStart} – {o.windowEnd}</td><td>{o.observedAt}</td><td>{o.sold90??"Unknown"}</td><td>{money(o.averageItemCents===null?null:o.averageItemCents/100)}</td><td>{money(o.averageShippingCents===null?null:o.averageShippingCents/100)}</td><td>{o.sellThroughBps===null?"Unknown":o.sellThroughBps/100+"%"}</td><td>{o.freeShippingBps===null?"Unknown":o.freeShippingBps/100+"%"}</td><td>{o.sellerCount??"Unknown"}</td><td>{o.rowReview?(()=>{const s=summarizeProductRows(o.rowReview.selected);return `${o.rowReview.selected.length}/${o.rowReview.copiedRowCount} rows · ${s.units} reported units · ${money(s.averageItemCents===null?null:s.averageItemCents/100)} avg`;})():"—"}</td></tr>)}</tbody></table></div></details>}
      {blocked && <p className="text-sm text-wait">Changes disabled. Refresh to reload the saved session.</p>}
      {invalidRun && <p role="alert" className="text-sm text-wait">The saved queue no longer matches the current BOM or includes a scrap-only family. Start a new queue to continue; saved observations are retained.</p>}
      {batch ? <BatchProductResearch key={batch.join("|")} mpns={batch} parts={batch.flatMap(m=>{const p=byMpn.get(m);return p?[p]:[];})} machineScope={machineScope} onCoverage={max=>{if(max<batch.length){setBatchSize(old=>Math.min(old,max));setBatchNotice("Prior batch may be incomplete; next batch capped at "+max+". You can change the size.");}}} onSmallerBatch={()=>{const n=Math.max(2,Math.min(3,batch.length-1));setBatchSize(n);setBatch(batch.slice(0,n));}} onClose={()=>{setBatch(null);void refreshShared();}} onSaved={rows=>{router.refresh();setShared(old=>[...old.filter(x=>!rows.some(r=>r.key===x.key)),...rows]);setAttempted(old=>[...new Set([...old,...batch.map(canonicalizeMpn)])]);void refreshShared();}} onNext={()=>{setAttempted(old=>[...new Set([...old,...batch.map(canonicalizeMpn)])]);setBatch(null);void refreshShared();}}/> : !run ? <>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <label className="flex flex-col gap-1">Priority
            <select className="input" value={options.sort} onChange={e => update("sort", e.target.value as ResearchSort)}>
              <option value="smart">Smart · family + new price</option><option value="price">Highest new price first</option>
              <option value="family">Part family first</option><option value="labor">New price per removal minute</option>
            </select></label>
          <label className="flex flex-col gap-1">Optional minimum new price ($)
            <input className="input" type="number" min="0" step="5" value={options.minimumPrice} onChange={e => update("minimumPrice", Math.max(0, Number(e.target.value) || 0))}/></label>
          <label className="flex flex-col gap-1">Batch size
            <select className="input" value={options.limit ?? "all"} onChange={e => update("limit", e.target.value === "all" ? null : Number(e.target.value))}>
              <option value="5">Top 5</option><option value="10">Top 10</option><option value="20">Top 20</option><option value="all">All eligible parts</option>
            </select></label>
        </div>
        <div className="my-3 flex flex-wrap gap-4 text-sm">
          <label><input type="checkbox" checked={options.includeUnknown} onChange={e => update("includeUnknown", e.target.checked)}/> Include unknown new prices</label>
          <label><input type="checkbox" checked={options.includeCurrent} onChange={e => update("includeCurrent", e.target.checked)}/> Include current research</label>
          <label><input type="checkbox" checked={Boolean(options.includeSharedReviewed)} onChange={e=>update("includeSharedReviewed",e.target.checked)}/> Include recently reviewed shared evidence</label>
          <label><input type="checkbox" checked={options.includePrefiltered} onChange={e => update("includePrefiltered", e.target.checked)}/> Include normally skipped families (not compressors)</label>
          <label><input type="checkbox" checked={options.includeUnavailable} onChange={e => update("includeUnavailable", e.target.checked)}/> Include parts with machine state</label>
        </div>
        <details className="mb-3 text-sm"><summary className="cursor-pointer">Part families ({options.families.length} selected)</summary>
          <div className="my-2 flex gap-2"><button type="button" className="btn" onClick={() => update("families", PART_FAMILIES)}>Select all</button><button type="button" className="btn" onClick={() => update("families", [])}>Clear</button></div>
          <div className="grid gap-2 sm:grid-cols-3">{PART_FAMILIES.map(f => <label key={f}><input type="checkbox" checked={options.families.includes(f)} onChange={e => update("families", e.target.checked ? [...options.families, f] : options.families.filter(x => x !== f))}/> {familyLabel(f)}</label>)}</div>
        </details>
        <p className="mb-2 text-sm">{plan.totalUnique} valid unique MPNs in scope · {plan.eligible} eligible · {plan.excluded} filtered out · {plan.invalidOrDuplicate} invalid or repeated rows · {plan.queue.length} in this batch. {plan.sharedDeferred} individual searches deferred; {batchPlan.sharedDeferred} batch candidates deferred because recent reviewed evidence is available.</p>
        <div className="my-2 flex flex-wrap items-center gap-2"><label className="text-sm">MPNs per search <select className="input" value={batchSize} onChange={e=>setBatchSize(Number(e.target.value))}>{[2,3,4,5].map(n=><option key={n} value={n}>{n}</option>)}</select></label><button type="button" className="btn btn-primary" disabled={busy||sharedStatus!=="ready"||batchCandidates.length<2} onClick={()=>setBatch(batchCandidates)}>Start Batch SOLD screening ({batchCandidates.length})</button><button type="button" className="btn" disabled={busy||sharedStatus==="loading"||!plan.queue.length} onClick={start}>Individual SOLD research ({plan.queue.length})</button></div>
        {batchNotice&&<p className="text-xs text-wait">{batchNotice}</p>}<p className="text-xs text-muted">{attempted.length} MPNs already screened or passed over in this open workspace; unresolved parts remain eligible for individual research. {batchCandidates.length===1?"One remaining batch candidate: use individual research.":""} <button className="btn" type="button" disabled={!attempted.length||busy} onClick={()=>setAttempted([])}>Reset batch progress</button></p>
        <p className="mt-2 text-xs text-muted">Unknown new price is not zero or proof of discontinuation. Current but incomplete sold facts are still eligible. Local-only observations do not exclude parts. Recent shared reviewed subsets can defer repeat batch screening. Batch-only observations do not defer individual research. Recent individual reviewed evidence uses the existing research freshness setting; query-only, stale and force-research parts remain eligible. Include current/shared research overrides this deferral. No qualification changes. Price filters apply only to this queue.</p>
      </> : <>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <strong>{done} / {run.length} reviewed or skipped</strong>
          <button type="button" className="btn" disabled={busy} onClick={reset}>Change queue / start over</button>
        </div>
        <p className="mb-2 text-xs text-muted">Progress is saved after every successful action in this browser. Reviewed means operator-reviewed, not verified sales or saved market facts. No automatic search, login or bulk extraction.</p>
        {selected && <div className="mb-4">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className="btn" disabled={busy||index === 0} onClick={() => move(index-1)}>Previous</button>
            <strong>{index + 1} / {run.length} · {selected.mpn} · {selected.description}</strong>
            <button type="button" className="btn" disabled={busy||index + 1 >= run.length} onClick={() => move(index+1)}>Next</button>
          </div>
          {sharedByKey.has(canonicalizeMpn(selected.mpn))&&<div className="card mb-2 p-2 text-sm">Shared evidence exists for this exact MPN, through {sharedByKey.get(canonicalizeMpn(selected.mpn))!.windowEnd}. Reviewed partial units: {sharedByKey.get(canonicalizeMpn(selected.mpn))!.reviewedUnits??"Unknown"}. Not verified full demand. {canReuse(selected)&&<button type="button" className="btn" disabled={busy} onClick={()=>finish("reviewed")}>Reuse shared evidence &amp; next</button>}</div>}
          {latestProduct.has(selected.mpn)&&<button type="button" className="btn mb-2" disabled={busy} onClick={()=>void saveProduct(latestProduct.get(selected.mpn)!,false)}>Share previous local observation</button>}
          <ProductResearchEntry key={selected.mpn} mpn={selected.mpn} disabled={busy} onSave={o=>saveProduct(o)}/>
          <details className="mb-3"><summary className="cursor-pointer text-sm">Fallback: partial listing samples (not Product Research)</summary>
          <EbaySoldPreview key={selected.mpn} initialMpn={selected.mpn} liveEnabled={false} lockMpn onSaveSample={busy?undefined:result=>{
            if(result.mpn!==selected.mpn||result.source!=="uploaded_page")return false;
            try{return finish("reviewed",makeObservation(selected.mpn,result.listings.map(l=>l.price!=null&&l.price>0?Math.round(l.price*100):null),result.listings.length===0,"logged_out_html_sample"));}
            catch(e){setError(e instanceof Error?e.message:"Could not save preview.");return false;}
          }} />
          <ResearchSampleEntry key={selected.mpn} mpn={selected.mpn} disabled={busy} onSave={o=>finish("reviewed",o)}/>
          </details>
          {latest.get(selected.mpn) && <p className="mb-2 text-xs text-muted">Latest saved sample: {latest.get(selected.mpn)!.observedAt} · {latest.get(selected.mpn)!.source.replaceAll("_"," ")} · {sampleStats(latest.get(selected.mpn)!.pricesCents).observed} observed · {money(sampleStats(latest.get(selected.mpn)!.pricesCents).average)} avg visible item price</p>}
          <div className="flex flex-wrap gap-2">
            <a className="btn" href={`/mpns/${encodeURIComponent(canonicalizeMpn(selected.mpn))}`} target="_blank" rel="noopener noreferrer">Open MPN facts ↗</a>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => finish("reviewed")}>Mark reviewed without sample &amp; next</button>
            <button type="button" className="btn" disabled={busy} onClick={() => finish("skipped")}>Skip &amp; next</button>
          </div>
        </div>}
        {done === run.length && <p role="status" className="my-2 font-semibold">All items in this batch reviewed or skipped.</p>}
      </>}
      {!batch&&<div className="mt-3 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr><th>#</th><th>MPN / part</th><th>Family</th><th>New price</th><th>Removal min</th><th>Stored sold 90d</th><th>Stored avg price</th><th>Shared / local research evidence</th><th>Status</th></tr></thead>
        <tbody>{(run ?? plan.queue).map((p, i) => p ? <tr key={canonicalizeMpn(p.mpn)}><td>{i + 1}</td>
          <td>{run ? <button type="button" className="text-accent underline" disabled={busy||invalidRun} onClick={() => move(i)} aria-current={i === index ? "true" : undefined}>{p.mpn}</button> : <span className="mono">{p.mpn}</span>}<div className="text-xs">{p.description}</div></td>
          <td>{familyLabel(p.family)}</td><td>{money(p.newPrice)}</td><td>{p.removalMinutes ?? "—"}</td>
          <td>{p.sold90 ?? "—"}</td><td>{money(p.averagePrice)}</td>
          <td>{sharedByKey.has(canonicalizeMpn(p.mpn))&&<div>Shared evidence: {sharedByKey.get(canonicalizeMpn(p.mpn))!.windowEnd} · {sharedByKey.get(canonicalizeMpn(p.mpn))!.reviewedUnits??"Unknown"} reviewed partial units · {money(sharedByKey.get(canonicalizeMpn(p.mpn))!.reviewedAverageCents===null?null:sharedByKey.get(canonicalizeMpn(p.mpn))!.reviewedAverageCents!/100)} weighted item avg</div>}{latestProduct.has(p.mpn)&&<div>Product Research query (unverified): {latestProduct.get(p.mpn)!.sold90??"Unknown"} units · {money(latestProduct.get(p.mpn)!.averageItemCents===null?null:latestProduct.get(p.mpn)!.averageItemCents!/100)} avg · {latestProduct.get(p.mpn)!.windowEnd}{latestProduct.get(p.mpn)!.rowReview&&<div>Reviewed subset: {summarizeProductRows(latestProduct.get(p.mpn)!.rowReview!.selected).units} reported units</div>}</div>}{latest.has(p.mpn)?<>{sampleStats(latest.get(p.mpn)!.pricesCents).observed} observed · {money(sampleStats(latest.get(p.mpn)!.pricesCents).average)} avg</>:"—"}</td>
          <td>{outcomes.get(p.mpn) ?? (needsSoldResearch(p) ? p.market === "current" ? "Incomplete" : p.market : "Current")}{p.state ? " · " + p.state : ""}{p.prefilter ? <div className="text-xs text-muted">{p.prefilter}</div> : null}</td>
        </tr>:<tr key={session.queue[i]}><td>{i+1}</td><td colSpan={8}>{session.queue[i]} — no longer in current BOM</td></tr>)}</tbody></table></div>}
      <p className="mt-2 text-xs text-muted">Model BOM membership does not prove physical presence or serial applicability. Stored market facts may be stale or mixed-condition; this is research ordering, not a harvest decision.</p>
    </div>}
  </section>;
}
