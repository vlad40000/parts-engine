import {describe,it,expect} from "vitest";
import {batchResearchUrl,parseBatchClipboard,buildBatchObservations,batchReviewGroups,recommendNextBatchSize,type BatchPart} from "../src/lib/batch-product-research";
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
    expect(p.rows.map(r=>r.blocked)).toEqual([false,false,false,true,true,true,true,true]);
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

describe("26-row observed batch shape, sanitized",()=>{
  it("reconciles the copied numbers; leaves unmatched and duplicate candidates excluded",()=>{
    const observed=[
      ["Other thermostat 8573713 3977394","11.87",32,"379.89","0.00","Dec 6, 2026"],
      ["Other control W11284145","74.41",7,"520.88","0.00","Dec 6, 2026"],
      ["OEM control W11284145","74.98",3,"224.94","0.00","Dec 2, 2026"],
      ["Thermal Fuse 3977393 3399848 279816","10.03",4,"40.10","0.00","Nov 29, 2026"],
      ["Thermostat SET OF 3 3399848","15.00",2,"30.00","0.00","Oct 22, 2026"],
      ["OEM control W11479877","97.99",1,"97.99","0.00","Nov 10, 2026"],
      ["Control W11479877","80.00",1,"80.00","0.00","Nov 10, 2026"],
      ["Washer control board W11543994","49.94",1,"49.94","0.00","Nov 18, 2026"],
      ["Control W11538088 W11543994","89.00",1,"89.00","0.00","Sep 28, 2026"],
      ["Other control W11284145 A12345","47.19",1,"47.19","0.00","Oct 15, 2026"],
      ["Other control W11284145 B12345","64.44",1,"64.44","0.00","Sep 24, 2026"],
      ["Other thermostat 8573713 3977394","9.99",1,"9.99","4.99","Oct 5, 2026"],
      ["279816 AH334299 EA334299 PS334299 thermostat kit","15.00",1,"15.00","5.80","Dec 5, 2026"],
      ["W11284145 W11543994 4974974 module with harness","76.00",1,"76.00","8.14","Nov 28, 2026"],
      ["Thermal Cut Off 3977393 279816","4.68",1,"4.68","6.99","Nov 24, 2026"],
      ["W11543994 W11284145 control free shipping","62.99",1,"62.99","0.00","Oct 31, 2026"],
      ["Control W11479877 W11543994 W11553746 W11201399","69.00",1,"69.00","15.85","Nov 5, 2026"],
      ["Control W11284145 W11543994 untested","35.96",1,"35.96","15.24","Sep 28, 2026"],
      ["WP3387747 heating element and 279816 thermostat kit","10.00",1,"10.00","8.75","Sep 27, 2026"],
      ["OEM control W11538088 W11543994","85.00",1,"85.00","0.00","Sep 29, 2026"],
      ["Control W11284145 W11543994 W11538088","83.89",1,"83.89","0.00","Nov 16, 2026"],
      ["OEM control W11284145","74.98",1,"74.98","0.00","Dec 2, 2026"],
      ["Control W11284145 W11543994","42.00",1,"42.00","0.00","Sep 10, 2026"],
      ["Control W11538088 W11543994","67.00",1,"67.00","0.00","Nov 2, 2026"],
      ["Control W11284145 W11543994","67.00",1,"67.00","0.00","Nov 11, 2026"],
      ["Control W11543994 W11284145","57.00",1,"57.00","0.00","Oct 8, 2026"],
    ] as const;
    const paste=head+"\n"+observed.map(([title,avg,units,sales,ship,day])=>[title,", preview full size image",title,"Edit","$"+avg,"Fixed price","$"+ship,(ship==="0.00"?"100":"0")+"% Free shipping",String(units),"$"+sales,"–",day].join("\n")).join("\n");
    const p=parseBatchClipboard(paste,mpns,now);
    expect(p.rows).toHaveLength(26);
    expect(summarizeProductRows(p.rows).units).toBe(69);
    expect(p.reconciles).toBe(true);
    expect(summarizeProductRows(p.rows.filter(r=>r.matches.includes(mpns[0])))).toMatchObject({units:7,itemSalesCents:6978,averageItemCents:997});
    expect(summarizeProductRows(p.rows.filter(r=>r.matches.includes(mpns[1])))).toMatchObject({units:12,itemSalesCents:78478,averageItemCents:6540});
    expect(p.rows.filter(r=>r.reason?.includes("duplicate")).length).toBe(2);
  });
});

describe("BOM-aware screening and grouped review",()=>{
  const targets=["W11793906","W11543994","W11026785","W11569437","W11596129"];
  const parts:BatchPart[]=[
    {mpn:targets[0],description:"Panel-Ui",family:"ui_panel"},
    {mpn:targets[1],description:"Electronic Control Board",family:"control_board"},
    {mpn:targets[2],description:"Washer Drive Motor",family:"motor"},
    {mpn:targets[3],description:"Washer Control Panel Touch Pad",family:"ui_panel"},
    {mpn:targets[4],description:"Ui Mounting Harness",family:"ui_panel"}
  ];
  const sample=[
    row("OEM Maytag washer drive motor W11026785 for MVW6230HW3","$30.00",4,"$120.00"),
    row("Whirlpool OEM washer control board W11543994 *Same Day Shipping & 60 Days Warranty*","$49.94",1,"$49.94"),
    row("Whirlpool drive motor W10677723 W11026785","$37.55",1,"$37.55","Oct 2, 2026"),
    row("Whirlpool drive motor W11026785 W10677723","$37.55",1,"$37.55","Nov 24, 2026"),
    row("Washer fascia SCRATCHES/BROKEN TAB W11793906","$113.95",1,"$113.95"),
    row("Washer control board W11543994 untested","$35.96",1,"$35.96"),
    row("W11127499 W11569437 console shell used","$20.00",1,"$20.00"),
    row("W11596129 control board","$50.00",1,"$50.00"),
    row("Washer drive motor W11026785 120V 1625RPM","$40.00",1,"$40.00"),
    row("W11543994 control board with harness","$70.00",1,"$70.00"),
    row("Maytag W11793906 control panel","$163.78",1,"$163.78"),
    row("UI mounting harness W11596129","$20.00",1,"$20.00"),
  ];
  it("ignores contextual model numbers, specs and marketing, groups alternate OEM numbers, excludes damaged and wrong-family evidence",()=>{
    const p=parseBatchClipboard(head.replace(mpns.join(" OR "),targets.join(" OR "))+"\n"+sample.join("\n"),targets,now,parts);
    expect(p.rows.map(r=>r.recommended)).toEqual([true,true,false,false,false,false,false,false,true,false,true,true]);
    expect(p.rows.map(r=>r.blocked)).toEqual([false,false,false,false,true,true,true,true,false,false,false,false]);
    const groups=batchReviewGroups(p.rows);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({mpn:"W11026785",identifiers:["W10677723"],rowKeys:["paste:3","paste:4"]});
    expect(()=>buildBatchObservations(targets,p,["paste:5"],true,now)).toThrow();
    const o=buildBatchObservations(targets,p,["paste:1","paste:2","paste:3","paste:4","paste:9","paste:11"],true,now);
    expect(o).toHaveLength(3);
    const motor=sharedSummary(o.find(x=>x.mpn==="W11026785")!,"1");
    expect(motor.reviewedUnits).toBe(7);
    expect(motor.reviewedShippingCents).toBe(0);
  });
  it("caps subsequent batches after likely saturation, but never grows automatically",()=>{
    expect(recommendNextBatchSize(5,50,true)).toBe(3);
    expect(recommendNextBatchSize(5,20,false)).toBe(3);
    expect(recommendNextBatchSize(2,50,false)).toBe(2);
    expect(recommendNextBatchSize(5,20,true)).toBe(5);
  });
});
