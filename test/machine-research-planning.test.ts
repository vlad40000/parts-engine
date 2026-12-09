import {describe,it,expect} from "vitest";
import {researchPlanning,type PlanningPart} from "../src/lib/machine-research-planning";
import type {EconomicsSettings} from "../src/lib/economics";
import type {SharedProductResearch} from "../src/lib/shared-product-research";
const now=new Date("2026-12-09T18:00:00Z");
const settings:EconomicsSettings={finalValueFeePct:13.6,promotedListingPct:0,marketplaceTaxPct:0,perOrderFee:0.4,defaultShipLabel:8,packShipLabor:2,laborRateHr:15,ordinarySold90Minimum:3,minimumSellThroughPct:10,minimumProfitMarginPct:20,harvestOverhead:{Washer:5,Dryer:5,Range:5,Refrigerator:5,Dishwasher:5,fallback:5}};
const part:PlanningPart={mpn:"ABC-123",family:"motor",state:null,prefilter:null,suspect:true,removalMinutes:12,packagingCost:2,shipLabelCost:null,appliance:"Washer"};
const evidence:SharedProductResearch={key:"ABC123",mpn:"ABC123",windowEnd:"2026-12-09",observedAt:now.toISOString(),originMachineNo:"1",queryUnits:null,queryAverageCents:null,reviewedUnits:5,reviewedAverageCents:6000,reviewedShippingCents:800,reviewedRowCount:2,batchScreening:true,windowBasis:"copied_dates"};
describe("machine planning partial evidence",()=>{
  it("computes provisional economics with exact D1 identity and retains test first",()=>{
    const p=researchPlanning(part,evidence,settings,30,now);
    expect(p.status).toBe("review_first");
    expect(p.testFirst).toBe(true);
    expect(p.economics).toMatchObject({P:60,B:8,S:8,removalLabor:3,packaging:2,machineOverhead:5,buyerShippingBasis:"market",shipLabelBasis:"default"});
    expect(p.economics!.contribution).toBeGreaterThan(0);
    expect(p).not.toHaveProperty("qualification");
    expect(researchPlanning({...part,mpn:"WPABC123"},evidence,settings,30,now).status).toBe("unresearched");
  });
  it("does not estimate from combined/query headlines, invalid windows, unavailable parts or stale data",()=>{
    expect(researchPlanning(part,{...evidence,reviewedRowCount:0,reviewedUnits:null,reviewedAverageCents:null,queryAverageCents:9000},settings,30,now).status).toBe("query_only");
    expect(researchPlanning(part,{...evidence,windowBasis:"last90_calendar_estimate"},settings,30,now).economics).toBeNull();
    expect(researchPlanning(part,{...evidence,windowEnd:"2026-10-01"},settings,30,now).status).toBe("stale");
    expect(researchPlanning({...part,state:"pulled"},evidence,settings,30,now).status).toBe("not_available");
    expect(researchPlanning({...part,family:"compressor"},evidence,settings,30,now).economics).toBeNull();
    expect(researchPlanning({...part,removalMinutes:null},evidence,settings,30,now).economics).toBeNull();
  });
  it("keeps below-threshold partial demand unresolved, never extrapolates or qualifies",()=>{
    expect(researchPlanning(part,{...evidence,reviewedUnits:2},settings,30,now).status).toBe("partial");
    expect(researchPlanning(part,{...evidence,reviewedAverageCents:500},settings,30,now).status).toBe("partial");
    expect(researchPlanning(part,{...evidence,reviewedShippingCents:null},settings,30,now).economics?.buyerShippingBasis).toBe("label_estimate");
  });
});
