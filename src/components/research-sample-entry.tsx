"use client";
import { useState } from "react";
import { makeObservation, parseSamplePrices, sampleStats, type SampleObservation } from "@/src/lib/machine-research-session";
const money=(v:number|null)=>v===null?"—":"$"+v.toFixed(2);
export function ResearchSampleEntry({mpn,onSave,disabled}:{mpn:string;onSave:(o:SampleObservation)=>boolean;disabled:boolean}) {
  const [raw,setRaw]=useState("");
  const [none,setNone]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [error,setError]=useState("");
  let prices:(number|null)[]|null=null;
  try { prices=parseSamplePrices(raw); } catch { /* show explicit error on save */ }
  const stats=prices?sampleStats(prices):null;
  function save(){
    try {
      const values=parseSamplePrices(raw);
      if(!confirmed)throw new Error("Confirm the exact-MPN and condition review.");
      if(none && values.length)throw new Error("Clear prices before recording no matches observed.");
      if(!none && !values.length)throw new Error("Enter a price or ? per observed listing, or confirm no matches observed.");
      if(onSave(makeObservation(mpn,values,none,"manual_price_sample"))) {setRaw("");setNone(false);setConfirmed(false);setError("");}
    }catch(e){setError(e instanceof Error?e.message:"Could not save sample.");}
  }
  return <section className="card mb-3 p-3">
    <h3 className="font-semibold">Record reviewed SOLD sample · {mpn}</h3>
    <p className="text-xs text-muted">From a permitted manual eBay search, select distinct matching used listings within 90 days. Paste only visible USD item prices, one per line; use ? for hidden or unknown accepted offers. Exclude bundles, wrong MPNs and shipping. Do not paste full pages, seller/buyer details or account data.</p>
    <label className="mt-2 block text-sm">Item prices (one per line)
      <textarea className="input block w-full" rows={4} value={raw} maxLength={12000} disabled={disabled||none} placeholder={"49.99\n65.00\n?"} onChange={e=>{setRaw(e.target.value);setConfirmed(false);setError("");}}/>
    </label>
    <label className="my-2 block text-sm"><input type="checkbox" checked={none} disabled={disabled||Boolean(raw.trim())} onChange={e=>{setNone(e.target.checked);setConfirmed(false);}}/> No matching used listings observed in the inspected results (not zero market demand)</label>
    {stats && <p className="my-2 text-sm">Observed: {stats.observed} · Known prices: {stats.known} · Hidden/unknown: {stats.unknown} · Avg: {money(stats.average)} · Median: {money(stats.median)} · Range: {money(stats.low)}–{money(stats.high)}</p>}
    <label className="my-2 block text-sm"><input type="checkbox" checked={confirmed} disabled={disabled} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed the exact MPN, used condition, distinct listings and 90-day window; this is a partial sample.</label>
    <button type="button" className="btn btn-primary" disabled={disabled||!confirmed} onClick={save}>Save sample &amp; next</button>
    {error && <p role="alert" className="text-stop text-sm">{error}</p>}
  </section>;
}
