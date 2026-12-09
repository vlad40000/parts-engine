import { z } from "zod";
import { canonicalizeMpn } from "./mpn";
import { productResearchWindow, type ProductObservation } from "./product-research";
import { summarizeProductRows } from "./product-research-rows";
export const machineResearchScopeSchema=z.tuple([z.string().min(1).max(120),z.string().min(1).max(200),z.string().min(1).max(200)]);
export type SharedProductResearch={key:string;mpn:string;windowEnd:string;observedAt:string;originMachineNo:string;queryUnits:number|null;queryAverageCents:number|null;reviewedUnits:number|null;reviewedAverageCents:number|null;reviewedRowCount:number;reviewedShippingCents?:number|null;batchScreening?:boolean;windowBasis?: "copied_dates"|"operator_confirmed_dates"|"last90_calendar_estimate"};
export function sharedSummary(o:ProductObservation,originMachineNo:string):SharedProductResearch{
  const review=o.rowReview?summarizeProductRows(o.rowReview.selected):null;
  const selected=o.rowReview?.selected??[];
  const shipping=review?.units&&selected.every(r=>r.averageShippingCents!==null)?Math.round(selected.reduce((sum,r)=>sum+r.averageShippingCents!*r.units,0)/review.units):null;
  return {key:canonicalizeMpn(o.mpn),mpn:o.mpn,windowEnd:o.windowEnd,observedAt:o.observedAt,originMachineNo,queryUnits:o.sold90,queryAverageCents:o.averageItemCents,reviewedUnits:review?.units??null,reviewedAverageCents:review?.averageItemCents??null,reviewedRowCount:o.rowReview?.selected.length??0,reviewedShippingCents:shipping,...(o.batchScreening?{batchScreening:true,windowBasis:o.batchScreening.windowBasis}:{})};
}
/** Scheduling evidence only: a partial subset does not prove total exact-MPN demand. */
export function reusableSharedEvidence(s:SharedProductResearch|undefined,maxAgeDays:number,now=new Date()):boolean{
  if(!s||s.windowBasis==="last90_calendar_estimate"||!s.reviewedRowCount||s.reviewedUnits===null||!Number.isFinite(maxAgeDays)||maxAgeDays<0)return false;
  const age=(Date.parse(productResearchWindow(now).windowEnd)-Date.parse(s.windowEnd))/86400000;
  return Number.isFinite(age)&&age>=0&&age<=maxAgeDays;
}
