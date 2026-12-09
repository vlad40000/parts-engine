import type {ResearchPlanning} from "@/src/lib/machine-research-planning";
import {usd} from "@/src/components/ui";
const money=(c:number|null|undefined)=>c==null?"Unknown":usd(c/100);
export function MachineResearchPlanningCell({plan,unavailable}:{plan:ResearchPlanning;unavailable:boolean}){
  if(unavailable)return <span className="text-wait text-xs">Research unavailable</span>;
  const o=plan.evidence,e=plan.economics;
  if(!o)return <span className="text-muted text-xs">{plan.status==="not_available"?"Not in harvest scope":"Not researched"}</span>;
  const labels={unresearched:"Not researched",query_only:"Query only — review needed",stale:"Stale / invalid window",estimated_window:"Estimated dates — verify",not_available:"Not in harvest scope",review_first:"Review first",partial:"Partial — review needed"};
  return <div className="text-xs min-w-40">
    <span className={"pill "+(plan.status==="review_first"?"pill-wait":"pill-mute")}>{labels[plan.status]}</span>
    <div>{o.reviewedUnits??"Unknown"} reviewed units · {money(o.reviewedAverageCents)} item</div>
    <div>{money(o.reviewedShippingCents)} buyer shipping</div>
    {e&&<div>Est. contribution {usd(e.contribution)} · break-even {e.breakEven==null?"Unknown":usd(e.breakEven)}<div className="text-muted">{e.buyerShippingBasis==="label_estimate"?"Buyer shipping estimated; ":""}{e.shipLabelBasis==="default"?"Default seller label; ":""}not a profit guarantee</div></div>}
    <div className="text-muted">{o.batchScreening?"Batch":"Individual"} partial · through {o.windowEnd} · <span>Machine {o.originMachineNo}</span></div>
    <div className="text-muted">{plan.testFirst?"Test first · ":""}Exact demand / sell-through not established</div>
  </div>;
}
