import { canonicalizeMpn } from "./mpn";
import { partEconomics,type EconomicsSettings,type PartEconomics } from "./economics";
import { ALWAYS_SCRAP_FAMILIES, type LibraryAppliance, type PartFamily } from "./part-family";
import { productResearchWindow } from "./product-research";
import type { SharedProductResearch } from "./shared-product-research";

export type PlanningPart={mpn:string;family:PartFamily;state:string|null;prefilter:string|null;suspect:boolean;removalMinutes:number|null;packagingCost:number|null;shipLabelCost:number|null;appliance:LibraryAppliance};
export type ResearchPlanning={status:"unresearched"|"query_only"|"stale"|"estimated_window"|"not_available"|"review_first"|"partial";evidence:SharedProductResearch|null;economics:PartEconomics|null;demandMinimum:number;testFirst:boolean};
/** Review-priority hint only. Never calls qualify or supplies sell-through/full sold totals. */
export function researchPlanning(part:PlanningPart,evidence:SharedProductResearch|undefined,s:EconomicsSettings,maxAgeDays:number,now=new Date()):ResearchPlanning{
  const o=evidence?.key===canonicalizeMpn(part.mpn)?evidence:null;
  const result=(status:ResearchPlanning["status"],economics:PartEconomics|null=null):ResearchPlanning=>({status,evidence:o,economics,demandMinimum:s.ordinarySold90Minimum,testFirst:part.suspect});
  if(part.state||part.prefilter||ALWAYS_SCRAP_FAMILIES.includes(part.family))return result("not_available");
  if(!o)return result("unresearched");
  const age=(Date.parse(productResearchWindow(now).windowEnd)-Date.parse(o.windowEnd))/86400000;
  if(!Number.isFinite(age)||age<0||!Number.isFinite(maxAgeDays)||maxAgeDays<0||age>maxAgeDays)return result("stale");
  if(o.windowBasis==="last90_calendar_estimate")return result("estimated_window");
  if(!o.reviewedRowCount||o.reviewedUnits===null||o.reviewedAverageCents===null||o.reviewedUnits<=0||o.reviewedAverageCents<=0)return result("query_only");
  const economics=partEconomics({P:o.reviewedAverageCents/100,B:o.reviewedShippingCents==null?null:o.reviewedShippingCents/100,freeShipping:o.reviewedShippingCents===0,S:part.shipLabelCost,removalMin:part.removalMinutes,packagingCost:part.packagingCost,appliance:part.appliance},s);
  const useful=o.reviewedUnits>=s.ordinarySold90Minimum&&economics!==null&&economics.contribution>0&&economics.breakEven!==null&&economics.P>=economics.breakEven&&(s.minimumProfitMarginPct==null||(economics.marginPct!==null&&economics.marginPct>=s.minimumProfitMarginPct));
  return result(useful?"review_first":"partial",economics);
}
