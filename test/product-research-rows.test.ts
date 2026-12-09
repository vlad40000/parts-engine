import {describe,it,expect} from "vitest";
import {parseProductResearchRows,parseCopiedQueryFields,parseResearchClipboard,buildRowReview,summarizeProductRows} from "../src/lib/product-research-rows";
import {makeProductObservation} from "../src/lib/product-research";
import {beginResearchSession,emptyResearchSession,finishResearchItem,readResearchSession,encodeResearchSession} from "../src/lib/machine-research-session";
const row=(title:string,id:string,avg:string,units:number,sales:string)=>"| [image](https://i.ebayimg.com/image.JPG) | ["+title+"](https://www.ebay.com/itm/"+id+") | Edit | "+avg+" | Fixed price | $0.00 | 100% Free shipping | "+units+" | "+sales+" | – | Dec 6, 2026 |";
const input=[
  row("Other thermostat 112233","100000000001","$11.87",32,"$379.89"),
  row("OEM thermal cutoff 279816","100000000002","$10.03",4,"$40.10"),
  row("279816 OEM kit","100000000003","$15.00",1,"$15.00"),
  row("Element and 279816 kit","100000000004","$10.00",1,"$10.00"),
  row("1279816 different part","100000000005","$9.00",1,"$9.00")
].join("\n");
const now=new Date("2026-12-09T18:00:00Z");
const fields={windowStart:"2026-09-10",windowEnd:"2026-12-09",sold90:"",averageItem:"",averageShipping:"",sellThrough:"",freeShipping:"",sellerCount:""};
describe("manually copied product research rows",()=>{
  it("recognizes observed split-column Markdown and flags exact token and ambiguity",()=>{
    const rows=parseProductResearchRows(input,"279816");
    expect(rows.map(r=>r.exactTitleToken)).toEqual([false,true,true,true,false]);
    expect(rows[1].reviewWarning).toBeTruthy();
    expect(rows[1]).toMatchObject({units:4,itemSalesCents:4010,averageItemCents:1003,lastSold:"2026-12-06"});
    const selected=buildRowReview(rows,["100000000002","100000000003"]);
    expect(summarizeProductRows(selected.selected)).toEqual({units:5,itemSalesCents:5510,averageItemCents:1102});
    expect(selected.selected[0]).not.toHaveProperty("title");
    expect(()=>buildRowReview(rows,["100000000001"])).toThrow();
    expect(()=>buildRowReview(rows,["100000000002","100000000002"])).toThrow();
  });
  it("rejects unsupported text, html, invalid amounts, duplicate IDs and missing columns",()=>{
    for(const raw of ["random clipboard text","<html>"+input,input+"\n"+input,input.replace("$40.10","$99.00"),input.replace("Dec 6, 2026","Feb 31, 2026"),input.replace("| Edit |","|")])expect(()=>parseProductResearchRows(raw,"279816")).toThrow();
  });
  it("round trips a row-only observation without inventing whole-query metrics",()=>{
    const review=buildRowReview(parseProductResearchRows(input,"279816"),["100000000003"]);
    const o=makeProductObservation("279816",fields,true,now,review);
    expect(o.sold90).toBeNull();expect(o.averageItemCents).toBeNull();expect(o.sellThroughBps).toBeNull();
    const session=finishResearchItem(beginResearchSession(emptyResearchSession(),["279816"]),"reviewed",undefined,o);
    expect(readResearchSession(encodeResearchSession(session)).productObservations[0].rowReview).toEqual(review);
    expect(()=>makeProductObservation("279816",fields,false,now,review)).toThrow();
    expect(()=>makeProductObservation("279816",fields,true,now,{...review,selected:[{...review.selected[0],lastSold:"2026-09-09"}]})).toThrow();
  });
});

const plainRow=(title:string,avg:string,units:number,sales:string,shipping="$0.00",day="Dec 6, 2026")=>[title,", preview full size image",title,"Edit","",avg,"Fixed price",shipping,"100% Free shipping",String(units),sales,"–",day].join("\n");
const plainHead=["Research products","Listing Site:Marketplace Selection","","ebay.com","279816","","Last 90 days","Research","Used","SoldActive","Sep 10, 2026 – Dec 9, 2026","Show sales trends","$11.66","Avg sold price","$4.68 – $15.00","Sold price range","$6.63","Avg shipping","86%","Free shipping","12.28%","Sell-through","7","Total sellers","","Listing","Actions","Avg sold price","Avg shipping","Total sold","Item sales","Bids","Date last sold"].join("\n");
const plain=plainHead+"\n"+[
  plainRow("Other thermostat 112233","$11.87",32,"$379.89"),
  plainRow("OEM cutoff 279816","$10.03",4,"$40.10"),
  plainRow("Other thermostat kit","$15.00",2,"$30.00"),
  plainRow("Other thermostat 112233","$9.99",1,"$9.99","$4.99"),
  plainRow("279816 OEM kit","$15.00",1,"$15.00","$5.80"),
  plainRow("279816 cutoff","$4.68",1,"$4.68","$6.99"),
  plainRow("Element and 279816 kit","$10.00",1,"$10.00","$8.75")
].join("\n")+"\n\nPage 1\n\nResults per page\n\n50";
describe("observed native plain text",()=>{
  it("parses seven rows and reconciles totals without inventing IDs",()=>{
    const rows=parseProductResearchRows(plain,"279816");
    expect(rows).toHaveLength(7);
    expect(rows.every(r=>r.listingId===null)).toBe(true);
    expect(summarizeProductRows(rows)).toEqual({units:42,itemSalesCents:48966,averageItemCents:1166});
    expect(summarizeProductRows(rows.filter(r=>r.exactTitleToken)).units).toBe(7);
    const review=buildRowReview(rows,["paste:2","paste:5"]);
    expect(review.selected.map(r=>[r.listingId,r.pasteRow])).toEqual([[null,2],[null,5]]);
    const o=makeProductObservation("279816",fields,true,now,review);
    expect(readResearchSession(encodeResearchSession(finishResearchItem(beginResearchSession(emptyResearchSession(),["279816"]),"reviewed",undefined,o))).productObservations[0].rowReview).toEqual(review);
  });
  it("fills only matching copied query metrics and leaves total units unknown",()=>{
    expect(parseCopiedQueryFields(plain,"279816")).toEqual({windowStart:"2026-09-10",windowEnd:"2026-12-09",sold90:"",averageItem:"$11.66",averageShipping:"$6.63",sellThrough:"12.28%",freeShipping:"86%",sellerCount:"7"});
    expect(()=>parseCopiedQueryFields(plain,"W11543994")).toThrow();
    expect(()=>parseCopiedQueryFields(plain.replace("Used","New"),"279816")).toThrow();
    expect(parseCopiedQueryFields(input,"279816")).toBeNull();
  });
  it("rejects malformed and repeated indistinguishable plain rows",()=>{
    for(const bad of [plain.replace("32\n$379.89","32\n$999.99"),plain.replace(", preview full size image",""),plain.replace("Page 1",plainRow("Other thermostat 112233","$11.87",32,"$379.89")+"\nPage 1"),plain+"\nPage 2"])expect(()=>parseProductResearchRows(bad,"279816")).toThrow();
  });
});

describe("atomic clipboard parsing",()=>{
  it("returns the matching headline and rows together, or rejects the entire paste",()=>{
    const result=parseResearchClipboard(plain,"279816");
    expect(result.rows).toHaveLength(7);
    expect(result.headline?.averageItem).toBe("$11.66");
    expect(()=>parseResearchClipboard(plain.replace("$11.66","unavailable"),"279816")).toThrow();
    expect(()=>parseResearchClipboard(plain,"W11543994")).toThrow();
    expect(parseResearchClipboard(input,"279816").headline).toBeNull();
  });
});
