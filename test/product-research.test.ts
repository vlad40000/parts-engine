import {describe,it,expect} from "vitest";
import {PRODUCT_RESEARCH_URL,productResearchSearchUrl,productResearchWindow,makeProductObservation,type ProductFields} from "../src/lib/product-research";
import {beginResearchSession,emptyResearchSession,encodeResearchSession,finishResearchItem,readResearchSession,makeObservation} from "../src/lib/machine-research-session";
const now=new Date("2026-12-09T18:00:00Z");
const fields:ProductFields={windowStart:"2026-09-10",windowEnd:"2026-12-09",sold90:"12",averageItem:"$34.56",averageShipping:"0",sellThrough:"14.13%",freeShipping:"100%",sellerCount:"9"};
const make=(f:Partial<ProductFields>={},reviewed=true)=>makeProductObservation("W11543994",{...fields,...f},reviewed,now);
describe("operator-reported Product Research",()=>{
  it("uses only the fixed clean manually opened destination",()=>{
    const url=new URL(PRODUCT_RESEARCH_URL);
    expect(url.origin+url.pathname).toBe("https://www.ebay.com/sh/research");
    expect([...url.searchParams.entries()]).toEqual([["marketplace","EBAY-US"],["tabName","SOLD"]]);
  });
  it("reproduces the observed navigation URL with exact MPN and no other parameters",()=>{
    const url=productResearchSearchUrl("279816",now);
    expect(url).toBe("https://www.ebay.com/sh/research?marketplace=EBAY-US&keywords=279816&dayRange=90&endDate=1796803200000&startDate=1789023600000&conditionId=3000&offset=0&limit=50&tabName=SOLD&tz=America%2FNew_York");
    expect(new URL(productResearchSearchUrl("W11543994",now)).searchParams.get("keywords")).toBe("W11543994");
    expect(new URL(productResearchSearchUrl("A/B-12",now)).searchParams.get("keywords")).toBe("A/B-12");
    for(const invalid of ["","A1&tabName=ACTIVE","W11543994 washer"," A12 "])expect(()=>productResearchSearchUrl(invalid,now)).toThrow();
  });
  it("derives Eastern dates at click time and handles DST independently",()=>{
    expect(productResearchWindow(now)).toEqual({windowStart:"2026-09-10",windowEnd:"2026-12-09",startDate:1789023600000,endDate:1796803200000});
    expect(productResearchWindow(new Date("2026-12-10T02:00:00Z")).windowEnd).toBe("2026-12-09");
    expect(productResearchWindow(new Date("2026-12-10T05:00:00Z")).windowEnd).toBe("2026-12-10");
    const w=productResearchWindow(new Date("2026-03-09T12:00:00Z"));
    expect(new Date(w.endDate).toISOString()).toBe("2026-03-09T07:00:00.000Z");
    expect(new Date(w.startDate).toISOString()).toBe("2025-12-09T08:00:00.000Z");
    expect(()=>productResearchWindow(new Date(NaN))).toThrow();
  });
  it("stores aggregates separately, with explicit cents, percentage units and provenance",()=>{
    expect(make()).toMatchObject({source:"ebay_product_research_manual",scope:"query_results_unverified",mpn:"W11543994",marketplace:"EBAY-US",condition:"used",currency:"USD",sold90:12,averageItemCents:3456,averageShippingCents:0,sellThroughBps:1413,freeShippingBps:10000,sellerCount:9});
    expect(make({sold90:"",averageShipping:"",sellThrough:""})).toMatchObject({sold90:null,averageShippingCents:null,sellThroughBps:null});
    expect(make({sold90:"0",averageItem:"",averageShipping:"",sellerCount:"0",sellThrough:"0",freeShipping:""})).toMatchObject({sold90:0,averageItemCents:null,sellerCount:0,sellThroughBps:0});
  });
  it("rejects incorrect dates, unreviewed data, contradictions, invalid numbers and nonnumeric content",()=>{
    for(const f of [{windowStart:"2026-09-11"},{windowStart:"2026-09-12"},{windowStart:"2026-02-30"},{windowEnd:"2026-12-12"},{sold90:"0"},{sold90:"1.5"},{averageItem:"0"},{averageItem:"<html>"},{sellThrough:"101%"},{averageShipping:"-1"},{sellerCount:"person@example.com"}])expect(()=>make(f)).toThrow();
    expect(()=>make({},false)).toThrow();
    expect(()=>make({sold90:"",averageItem:"",averageShipping:"",sellThrough:"",freeShipping:"",sellerCount:""})).toThrow();
  });
  it("accepts the observed eBay 90-day date convention and missing query units",()=>{
    const o=make({sold90:"",averageItem:"70.19",averageShipping:"13.08",sellThrough:"38.00%",freeShipping:"89%",sellerCount:"12"});
    expect(o).toMatchObject({scope:"query_results_unverified",windowStart:"2026-09-10",windowEnd:"2026-12-09",sold90:null,averageItemCents:7019,averageShippingCents:1308,sellThroughBps:3800,freeShippingBps:8900,sellerCount:12});
    const {scope:_,...legacy}=o;
    const s=emptyResearchSession();
    expect(readResearchSession(JSON.stringify({...s,productObservations:[{...legacy,windowStart:"2026-09-11"}]})).productObservations[0].scope).toBe("query_results_unverified");
  });
  it("restores legacy sessions and appends aggregate history without converting sample counts",()=>{
    const s=beginResearchSession(emptyResearchSession(),["W11543994","WP11543994"]);
    const partial=makeObservation("W11543994",[1200,null],false,"manual_price_sample",now);
    const old={version:1,queue:s.queue,index:0,outcomes:[],observations:[partial]};
    const restored=readResearchSession(JSON.stringify(old));
    expect(restored.productObservations).toEqual([]);
    const next=finishResearchItem(restored,"reviewed",undefined,make());
    expect(next.index).toBe(1);
    expect(next.observations).toEqual([partial]);
    expect(next.productObservations).toEqual([make()]);
    expect(readResearchSession(encodeResearchSession(next))).toEqual(next);
    expect(beginResearchSession(next,["W11543994"]).productObservations).toEqual([make()]);
    expect(()=>finishResearchItem(next,"reviewed",undefined,make())).toThrow();
    expect(()=>finishResearchItem(restored,"skipped",undefined,make())).toThrow();
    expect(()=>finishResearchItem(restored,"reviewed",partial,make())).toThrow();
  });
});
