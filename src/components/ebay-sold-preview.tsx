"use client";
import { useState } from "react";
import { MAX_HTML_BYTES, soldSearchUrl, validResearchMpn, type SoldPreview } from "@/src/lib/ebay-sold-preview";

const money = (n: number | null) => n == null ? "—" : `$${n.toFixed(2)}`;
export function EbaySoldPreview({ initialMpn, liveEnabled, lockMpn = false, onSaveSample }: { initialMpn: string; liveEnabled: boolean; lockMpn?: boolean; onSaveSample?: (result: SoldPreview) => boolean }) {
  const [mpn, setMpn] = useState(initialMpn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [result, setResult] = useState<SoldPreview | null>(null);
  const valid = validResearchMpn(mpn);
  async function research(file?: File) {
    if (!valid || busy) return;
    setResult(null); setError(""); setSaved(false);
    if (file && file.size > MAX_HTML_BYTES) { setError("Saved page exceeds 2 MiB."); return; }
    setBusy(true);
    try {
      const response = await fetch(`/api/ebay/sold-preview?mpn=${encodeURIComponent(valid)}`, { method: "POST", ...(file ? { body: file, headers: { "Content-Type": "text/html" } } : {}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Research unavailable.");
      setResult(data as SoldPreview);
    } catch (e) { setError(e instanceof Error ? e.message : "Research unavailable."); }
    finally { setBusy(false); }
  }
  return <section className="card mb-5 p-4" id="ebay-research">
    <h2 className="font-semibold">eBay sold-listing research · 90 days</h2>
    <p className="mb-3 text-xs text-muted">Single MPN, used listings, one public page. Preview only; not verified units sold or official sell-through. No seller credentials or paid service. Do not upload Seller Hub or authenticated pages; uploaded HTML is processed on the server, not saved by this feature.</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1 text-xs">Exact MPN<input className="input mono" value={mpn} disabled={busy || lockMpn} onChange={e => {setMpn(e.target.value); setResult(null); setError("");}} /></label>
      {valid ? <a className="btn" href={soldSearchUrl(valid)} target="_blank" rel="noopener noreferrer">Open sold search ↗</a> : null}
      {liveEnabled ? <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void research()}>{busy ? "Researching…" : "Research public page"}</button> : <span className="text-xs text-muted">Live acquisition disabled</span>}
      <label className="text-xs">Import logged-out public HTML<input type="file" accept=".html,.htm,text/html" className="block max-w-56 text-xs" disabled={!valid || busy} onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void research(f); }} /></label>
    </div>
    {error ? <p role="alert" className="mt-3 text-sm text-stop">{error}</p> : null}
    {result ? <div className="mt-4">
      <p className="text-xs text-muted">{result.source === "uploaded_page" ? "User-supplied page (query and capture date not independently verified)" : "Public page"} · inspected {result.inspected} cards · excluded {result.excluded} · duplicates {result.duplicateCards} · processed {result.observedAt}</p>
      <div className="my-3 grid gap-2 text-sm sm:grid-cols-3">
        {[["Matching used listing IDs observed", result.listings.length || "None observed — demand unknown"], ["Visible price sample",result.visiblePriceCount], ["Average visible price",money(result.averageVisiblePrice)], ["Median visible price",money(result.medianVisiblePrice)], ["Low visible price",money(result.lowVisiblePrice)], ["High visible price",money(result.highVisiblePrice)]].map(([k,v])=><div key={k} className="rounded border border-line p-2"><div className="text-xs text-muted">{k}</div><strong>{v}</strong></div>)}
      </div>
      <p className="mb-2 text-xs text-wait">Partial title-matched sample; hidden offers, excluded matches and unseen pages can affect results. No market facts have been saved.</p>
      {onSaveSample && result.source === "uploaded_page" && <button type="button" className="btn btn-primary mb-2" disabled={saved} onClick={()=>{if(window.confirm(result.listings.length===0?"Confirm no matching used listings were observed in the inspected sample. This is not evidence of zero demand.":"Confirm you reviewed the exact MPN, used condition, visible prices and 90-day sample. This does not establish total units sold.")&&onSaveSample(result))setSaved(true);}}>{saved?"Sample saved":"Save reviewed sample & next"}</button>}
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>Sold date</th><th>Listing title</th><th>Visible price</th><th>Shipping</th></tr></thead><tbody>{result.listings.map(l=><tr key={l.id}><td>{l.soldDate}</td><td><a className="text-accent underline" target="_blank" rel="noopener noreferrer" href={`https://www.ebay.com/itm/${l.id}`}>{l.title}</a></td><td>{l.offerUnknown ? "Offer unknown" : money(l.price)}</td><td>{money(l.shipping)}</td></tr>)}</tbody></table></div>
    </div> : null}
  </section>;
}
