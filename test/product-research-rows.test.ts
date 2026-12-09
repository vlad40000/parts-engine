import {describe,it,expect} from "vitest";
import {parseProductResearchRows,buildRowReview,summarizeProductRows} from "../src/lib/product-research-rows";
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
