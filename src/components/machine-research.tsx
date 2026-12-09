"use client";
import { useState } from "react";
import { PART_FAMILIES } from "@/src/lib/part-family";
import { buildMachineResearchQueue, DEFAULT_RESEARCH_OPTIONS, needsSoldResearch, type ResearchOptions, type ResearchPart, type ResearchSort } from "@/src/lib/machine-research";
import { EbaySoldPreview } from "@/src/components/ebay-sold-preview";
import { canonicalizeMpn } from "@/src/lib/mpn";

const money = (n: number | null) => n == null ? "Unknown" : "$" + n.toFixed(2);
const familyLabel = (s: string) => s.replaceAll("_", " ");
type Outcome = "reviewed" | "skipped";

export function MachineResearch({ parts }: { parts: ResearchPart[] }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ResearchOptions>(DEFAULT_RESEARCH_OPTIONS);
  const [run, setRun] = useState<ResearchPart[] | null>(null);
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const plan = buildMachineResearchQueue(parts, options);
  const selected = run?.[index];
  const done = run?.filter(p => outcomes[canonicalizeMpn(p.mpn)]).length ?? 0;
  const update = <K extends keyof ResearchOptions,>(key: K, value: ResearchOptions[K]) =>
    setOptions(old => ({ ...old, [key]: value }));
  function start() {
    setRun(plan.queue); setIndex(0); setOutcomes({});
  }
  function finish(outcome: Outcome) {
    if (!selected || !run) return;
    const next = { ...outcomes, [canonicalizeMpn(selected.mpn)]: outcome };
    setOutcomes(next);
    const pending = run.findIndex((p, i) => i > index && !next[canonicalizeMpn(p.mpn)]);
    const first = run.findIndex(p => !next[canonicalizeMpn(p.mpn)]);
    if (pending >= 0 || first >= 0) setIndex(pending >= 0 ? pending : first);
  }
  function reset() {
    if (done > 0 && !window.confirm("Discard this session's local review markers? Stored market facts are unchanged.")) return;
    setRun(null); setIndex(0); setOutcomes({});
  }
  return <section className="card mb-5 p-4" id="machine-research">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-semibold">Research Machine · eBay SOLD</h2>
      <p className="text-xs text-muted">Prioritize exact BOM MPNs using existing market facts, new price and part family. No automatic eBay requests or changes to harvest qualification.</p></div>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(v => !v)} aria-expanded={open}>{open ? "Hide research workspace" : "Research Machine"}</button>
    </div>
    {open && <div className="mt-4">
      {!run ? <>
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
          <label><input type="checkbox" checked={options.includePrefiltered} onChange={e => update("includePrefiltered", e.target.checked)}/> Include normally skipped families (not compressors)</label>
          <label><input type="checkbox" checked={options.includeUnavailable} onChange={e => update("includeUnavailable", e.target.checked)}/> Include parts with machine state</label>
        </div>
        <details className="mb-3 text-sm"><summary className="cursor-pointer">Part families ({options.families.length} selected)</summary>
          <div className="my-2 flex gap-2"><button type="button" className="btn" onClick={() => update("families", PART_FAMILIES)}>Select all</button><button type="button" className="btn" onClick={() => update("families", [])}>Clear</button></div>
          <div className="grid gap-2 sm:grid-cols-3">{PART_FAMILIES.map(f => <label key={f}><input type="checkbox" checked={options.families.includes(f)} onChange={e => update("families", e.target.checked ? [...options.families, f] : options.families.filter(x => x !== f))}/> {familyLabel(f)}</label>)}</div>
        </details>
        <p className="mb-2 text-sm">{plan.totalUnique} valid unique MPNs · {plan.eligible} eligible · {plan.excluded} filtered out · {plan.invalidOrDuplicate} invalid or repeated rows · {plan.queue.length} in this batch.</p>
        <button type="button" className="btn btn-primary" disabled={!plan.queue.length} onClick={start}>Start SOLD research ({plan.queue.length})</button>
        <p className="mt-2 text-xs text-muted">Unknown new price is not zero or proof of discontinuation. Current but incomplete sold facts are still eligible. Price filters apply only to this queue.</p>
      </> : <>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <strong>{done} / {run.length} reviewed or skipped</strong>
          <button type="button" className="btn" onClick={reset}>Change queue / start over</button>
        </div>
        <p className="mb-2 text-xs text-muted">Progress is local to this open page. Reviewed means operator-reviewed, not verified sales or saved market facts. No automatic search, login or bulk extraction.</p>
        {selected && <div className="mb-4">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className="btn" disabled={index === 0} onClick={() => setIndex(i => i - 1)}>Previous</button>
            <strong>{index + 1} / {run.length} · {selected.mpn} · {selected.description}</strong>
            <button type="button" className="btn" disabled={index + 1 >= run.length} onClick={() => setIndex(i => i + 1)}>Next</button>
          </div>
          <EbaySoldPreview key={selected.mpn} initialMpn={selected.mpn} liveEnabled={false} lockMpn />
          <div className="flex flex-wrap gap-2">
            <a className="btn" href={`/mpns/${encodeURIComponent(canonicalizeMpn(selected.mpn))}`} target="_blank" rel="noopener noreferrer">Open MPN facts ↗</a>
            <button type="button" className="btn btn-primary" onClick={() => finish("reviewed")}>Mark reviewed &amp; next</button>
            <button type="button" className="btn" onClick={() => finish("skipped")}>Skip &amp; next</button>
          </div>
        </div>}
        {done === run.length && <p role="status" className="my-2 font-semibold">All items in this batch reviewed or skipped.</p>}
      </>}
      <div className="mt-3 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr><th>#</th><th>MPN / part</th><th>Family</th><th>New price</th><th>Removal min</th><th>Stored sold 90d</th><th>Stored avg price</th><th>Status</th></tr></thead>
        <tbody>{(run ?? plan.queue).map((p, i) => <tr key={canonicalizeMpn(p.mpn)}><td>{i + 1}</td>
          <td>{run ? <button type="button" className="text-accent underline" onClick={() => setIndex(i)} aria-current={i === index ? "true" : undefined}>{p.mpn}</button> : <span className="mono">{p.mpn}</span>}<div className="text-xs">{p.description}</div></td>
          <td>{familyLabel(p.family)}</td><td>{money(p.newPrice)}</td><td>{p.removalMinutes ?? "—"}</td>
          <td>{p.sold90 ?? "—"}</td><td>{money(p.averagePrice)}</td>
          <td>{outcomes[canonicalizeMpn(p.mpn)] ?? (needsSoldResearch(p) ? p.market === "current" ? "Incomplete" : p.market : "Current")}{p.state ? " · " + p.state : ""}{p.prefilter ? <div className="text-xs text-muted">{p.prefilter}</div> : null}</td>
        </tr>)}</tbody></table></div>
      <p className="mt-2 text-xs text-muted">Model BOM membership does not prove physical presence or serial applicability. Stored market facts may be stale or mixed-condition; this is research ordering, not a harvest decision.</p>
    </div>}
  </section>;
}
