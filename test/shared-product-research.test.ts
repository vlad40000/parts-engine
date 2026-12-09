import { describe,it,expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import type { Db } from "../src/db/types";
import { saveSharedProductResearch,readSharedProductResearch,observationIdentity,saveSharedBatchResearch } from "../src/db/shared-product-research";
import { makeProductObservation } from "../src/lib/product-research";
import {researchPlanning} from "../src/lib/machine-research-planning";
import { reusableSharedEvidence,sharedSummary } from "../src/lib/shared-product-research";
const now=new Date("2026-12-09T18:00:00Z");
const fields={windowStart:"2026-09-10",windowEnd:"2026-12-09",sold90:"",averageItem:"$15.00",averageShipping:"",sellThrough:"",freeShipping:"",sellerCount:""};
const review={scope:"operator_reviewed_partial_rows" as const,copiedRowCount:1,selected:[{listingId:null,pasteRow:1,units:3,averageItemCents:1500,averageShippingCents:0,itemSalesCents:4500,lastSold:"2026-12-08"}]};
const o=makeProductObservation("ABC-123",fields,true,now,review);
describe("shared Product Research",()=>{
  it("uses D1 identity and stable retry hash, never WP aliases",()=>{
    expect(observationIdentity(o).hash).toBe(observationIdentity({...o,mpn:"abc123",observedAt:"2026-12-09T18:01:00Z"}).hash);
    expect(observationIdentity({...o,mpn:"WPABC123"}).hash).not.toBe(observationIdentity(o).hash);
    expect(observationIdentity({...o,averageItemCents:1600}).hash).not.toBe(observationIdentity(o).hash);
    expect(()=>observationIdentity({...o,rawClipboard:"private"})).toThrow();
  });
  it("does not defer query-only, stale or future evidence",()=>{
    const s=sharedSummary(o,"1");
    expect(reusableSharedEvidence(s,30,now)).toBe(true);
    expect(reusableSharedEvidence(sharedSummary({...o,rowReview:undefined},"1"),30,now)).toBe(false);
    expect(reusableSharedEvidence(s,30,new Date("2027-01-10T18:00:00Z"))).toBe(false);
    expect(reusableSharedEvidence(s,30,new Date("2026-12-08T18:00:00Z"))).toBe(false);
  });
  it("applies migration and reuses exact BOM identity across machines without writing market facts",async()=>{
    const pg=new PGlite();
    try{
      await pg.exec("create table fleet_machines(machine_no text,brand_key text,model_key text); create table model_bom_cache(brand_key text,model_key text,status text); create table model_part_edges(brand_key text,model_key text,mpn_display text); create table market_facts(mpn_canonical text); insert into fleet_machines values ('1','B','M1'),('2','B','M2'),('3','B','M3'); insert into model_bom_cache values ('B','M1','found'),('B','M2','found'),('B','M3','found'); insert into model_part_edges values ('B','M1','ABC-123'),('B','M2','abc123'),('B','M3','WPABC123');");
      await pg.exec(readFileSync("drizzle/0010_product_research_observations.sql","utf8"));
      const db=drizzle(pg) as unknown as Db;
      const one=await saveSharedProductResearch(db,["1","B","M1"],o);
      const duplicate=await saveSharedProductResearch(db,["2","B","M2"],{...o,mpn:"abc123",observedAt:"2026-12-09T19:00:00Z"});
      expect(duplicate).toEqual(one);
      expect(await readSharedProductResearch(db,["2","B","M2"])).toEqual([one]);
      expect(await readSharedProductResearch(db,["3","B","M3"])).toEqual([]);
      await expect(saveSharedProductResearch(db,["3","B","M3"],o)).rejects.toThrow();
      await expect(saveSharedProductResearch(db,["1","B","M2"],o)).rejects.toThrow();
      await saveSharedProductResearch(db,["1","B","M1"],{...o,averageItemCents:1600});
      expect(Number((await db.execute(sql`select count(*) n from product_research_observations`)).rows[0].n)).toBe(2);
      expect((await db.execute(sql`select * from market_facts`)).rows).toEqual([]);
      await pg.exec("insert into model_part_edges values ('B','M1','DEF456'),('B','M2','DEF456');");
      const meta={queryMpns:["ABC-123","DEF456"],windowBasis:"operator_confirmed_dates" as const};
      const x={...o,averageItemCents:null,batchScreening:meta,rowReview:{...review,copiedRowCount:2}};
      const y={...x,mpn:"DEF456",rowReview:{...x.rowReview,selected:[{...review.selected[0],pasteRow:2}]}};
      await expect(saveSharedBatchResearch(db,["3","B","M3"],[x,y])).rejects.toThrow();
      await expect(saveSharedBatchResearch(db,["1","B","M1"],[x,{...y,rowReview:x.rowReview}])).rejects.toThrow();
      await expect(saveSharedProductResearch(db,["1","B","M1"],x)).rejects.toThrow();
      const saved=await saveSharedBatchResearch(db,["1","B","M1"],[x,y]);expect(saved).toHaveLength(2);
      expect((await saveSharedBatchResearch(db,["1","B","M1"],[x,y])).length).toBe(2);
      expect(Number((await db.execute(sql`select count(*) n from product_research_observations`)).rows[0].n)).toBe(4);
      const cross=(await readSharedProductResearch(db,["2","B","M2"])).find(r=>r.key==="DEF456");
      expect(cross?.batchScreening).toBe(true);
      expect(cross?.originMachineNo).toBe("1");
      expect(cross?.reviewedUnits).toBe(3);
      expect(cross?.reviewedAverageCents).toBe(1500);
      const planning=researchPlanning({mpn:"DEF456",family:"motor",state:null,prefilter:null,suspect:false,removalMinutes:5,packagingCost:1,shipLabelCost:2,appliance:"Washer"},cross,{finalValueFeePct:10,promotedListingPct:0,marketplaceTaxPct:0,perOrderFee:0.4,defaultShipLabel:8,packShipLabor:1,laborRateHr:15,ordinarySold90Minimum:3,minimumSellThroughPct:null,minimumProfitMarginPct:null,harvestOverhead:{Washer:1,Dryer:1,Range:1,Refrigerator:1,Dishwasher:1,fallback:1}},30,now);
      expect(planning.status).toBe("review_first");
      expect(planning.economics?.P).toBe(15);
      expect((await db.execute(sql`select * from market_facts`)).rows).toEqual([]);
    }finally{await pg.close();}
  },20000);
});
