import {describe,it,expect} from "vitest";
import {batchResearchUrl,parseBatchClipboard,buildBatchObservations} from "../src/lib/batch-product-research";
import {summarizeProductRows} from "../src/lib/product-research-rows";
import {reusableSharedEvidence,sharedSummary} from "../src/lib/shared-product-research";
const now=new Date("2026-12-09T18:00:00Z");
const mpns=["279816","W11543994"];
const head=["Research products","ebay.com",mpns.join(" OR "),"Last 90 days","Research","Used","SoldActive","$34.56","Avg sold price","Listing","Actions","Avg sold price","Avg shipping","Total sold","Item sales","Bids","Date last sold"].join("\n");
const row=(title:string,avg:string,units:number,sales:string,day="Dec 6, 2026")=>[title,", preview full size image",title,"Edit",avg,"Fixed price","$0.00","100% Free shipping",String(units),sales,"–",day].join("\n");
// Synthetic, sanitized reproduction of the observed plain-text layout and duplicate pattern.
const raw=head+"\n"+[
  row("OEM washer control W11543994","$50.00",1,"$50.00"),
  row("OEM washer control W11543994 W11284145","$75.00",1,"$75.00"),
  row("Thermostat kit 279816","$15.00",1,"$15.00"),
  row("Different thermostat 1279816","$10.00",1,"$10.00"),
  row("Control W11543994","$60.00",3,"$180.00"),
  row("Control W11543994","$60.00",1,"$60.00"),
  row("Bundle W11543994 and 279816","$80.00",1,"$80.00"),
  row("OEM washer control W11543994 untested","$35.00",1,"$35.00"),
].join("\n");
describe("manual batch screening",()=>{
  it("constructs copy-only clean URL without aliases or tracking",()=>{
    const u=new URL(batchResearchUrl(mpns,now));
    expect(u.searchParams.get("keywords")).toBe("279816 OR W11543994");
    expect(u.searchParams.get("conditionId")).toBe("3000");
    expect(u.searchParams.has("utm_source")).toBe(false);
    expect(()=>batchResearchUrl(["W11543994","w11543994"],now)).toThrow();
  });
  it("quarantines duplicate, missing and multi-target rows; only suggests clean matches",()=>{
    const p=parseBatchClipboard(raw,mpns,now);
    expect(p.rows.map(r=>r.recommended)).toEqual([true,false,false,false,false,false,false,false]);
    expect(p.rows.map(r=>r.blocked)).toEqual([false,false,false,true,true,true,true,false]);
    expect(p.windowBasis).toBe("last90_calendar_estimate");
    expect(summarizeProductRows(p.rows).units).toBe(10);
    expect(()=>parseBatchClipboard(raw.replace("Used","New"),mpns,now)).toThrow();
    expect(()=>parseBatchClipboard(raw,["ABC123","DEF456"],now)).toThrow();
    expect(()=>parseBatchClipboard(raw+"\n"+row("W11543994","$10.00",1,"$10.00","Aug 1, 2026"),mpns,now)).toThrow();
  });
  it("saves only explicitly confirmed partial rows and no query headline metrics",()=>{
    const p=parseBatchClipboard(raw,mpns,now);
    expect(()=>buildBatchObservations(mpns,p,["paste:1"],false,now)).toThrow();
    expect(()=>buildBatchObservations(mpns,p,["paste:5"],true,now)).toThrow();
    const o=buildBatchObservations(mpns,p,["paste:1","paste:3"],true,now);
    expect(o.map(x=>x.mpn)).toEqual(mpns);
    expect(o.every(x=>x.sold90===null&&x.averageItemCents===null&&x.sellThroughBps===null&&x.sellerCount===null)).toBe(true);
    expect(o[0].batchScreening?.windowBasis).toBe("last90_calendar_estimate");
    expect(o[0].rowReview?.selected[0]).not.toHaveProperty("title");
    expect(reusableSharedEvidence(sharedSummary(o[0],"1"),30,now)).toBe(false);
    expect(buildBatchObservations(mpns,p,["paste:1"],true,now)).toHaveLength(1);
  });
});
