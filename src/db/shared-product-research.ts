import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "./types";
import { canonicalizeMpn } from "@/src/lib/mpn";
import { productObservationSchema } from "@/src/lib/product-research";
import { machineResearchScopeSchema, sharedSummary, type SharedProductResearch } from "@/src/lib/shared-product-research";

export class SharedResearchError extends Error {}
export function observationIdentity(input:unknown){
  const o=productObservationSchema.parse(input);
  const key=canonicalizeMpn(o.mpn);
  // Identical numeric evidence for the same MPN and search window is retry-safe.
  // Keep the first original display and observation timestamp in the persisted payload.
  const {observedAt:_,mpn:__,...rest}=o;
  const identity={...rest,mpn:key,rowReview:o.rowReview?{...o.rowReview,selected:[...o.rowReview.selected].sort((a,b)=>(a.listingId??"paste:"+a.pasteRow).localeCompare(b.listingId??"paste:"+b.pasteRow))}:undefined};
  return {o,key,hash:createHash("sha256").update(JSON.stringify(identity)).digest("hex")};
}
const exactKey=sql`regexp_replace(upper(e.mpn_display), '[^A-Z0-9]', '', 'g')`;
function machineMembership(scope:unknown){
  const [machineNo,brand,model]=machineResearchScopeSchema.parse(scope);
  return {machineNo,membership:sql`
    select distinct ${exactKey} as mpn_key
    from fleet_machines f join model_bom_cache b on b.brand_key=f.brand_key and b.model_key=f.model_key and b.status='found'
    join model_part_edges e on e.brand_key=f.brand_key and e.model_key=f.model_key
    where f.machine_no=${machineNo} and f.brand_key=${brand} and f.model_key=${model}
  `};
}
type StoredRow={origin_machine_no:string;observation:unknown;mpn_key:string};
function decode(r:StoredRow):SharedProductResearch{
  const s=sharedSummary(productObservationSchema.parse(r.observation),r.origin_machine_no);
  if(s.key!==r.mpn_key)throw new SharedResearchError("Stored research identity mismatch.");
  return s;
}
/** Lookup by supplier BOM display identity, without alias/supersession joins. */
export async function readSharedProductResearch(db:Db,scope:unknown):Promise<SharedProductResearch[]>{
  const {membership}=machineMembership(scope);
  const result=await db.execute(sql`select distinct on (o.mpn_key) o.mpn_key,o.origin_machine_no,o.observation
    from product_research_observations o join (${membership}) m on m.mpn_key=o.mpn_key
    order by o.mpn_key,o.window_end desc,o.observed_at desc,o.evidence_hash desc limit 5000`);
  return (result.rows as StoredRow[]).map(decode);
}
/** Append only; validate current machine/model membership inside the write statement. */
export async function saveSharedProductResearch(db:Db,scope:unknown,input:unknown):Promise<SharedProductResearch>{
  const {machineNo,membership}=machineMembership(scope);
  const {o,key,hash}=observationIdentity(input);
  if(JSON.stringify(o).length>200000)throw new SharedResearchError("Observation too large.");
  const result=await db.execute(sql`
    with allowed as (select mpn_key from (${membership}) m where mpn_key=${key}),
    added as (
      insert into product_research_observations(evidence_hash,mpn_key,mpn_display,origin_machine_no,window_end,observed_at,observation)
      select ${hash},${key},${o.mpn},${machineNo},${o.windowEnd}::date,${o.observedAt}::timestamptz,${JSON.stringify(o)}::jsonb from allowed
      on conflict(evidence_hash) do nothing returning mpn_key,origin_machine_no,observation
    ) select * from added union all
      select o.mpn_key,o.origin_machine_no,o.observation from product_research_observations o
      where o.evidence_hash=${hash} and exists(select 1 from allowed) and not exists(select 1 from added)
  `);
  let row=result.rows[0] as StoredRow|undefined;
  if(!row){
    // Concurrent insert may be invisible in the first statement snapshot; recheck membership.
    const retry=await db.execute(sql`select o.mpn_key,o.origin_machine_no,o.observation from product_research_observations o join (${membership}) m on m.mpn_key=o.mpn_key where o.evidence_hash=${hash}`);
    row=retry.rows[0] as StoredRow|undefined;
  }
  if(!row)throw new SharedResearchError("Machine/model or exact BOM MPN changed, or save could not be confirmed. Reload and retry.");
  return decode(row);
}
