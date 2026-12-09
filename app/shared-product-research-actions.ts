"use server";
import { getDb } from "@/src/db";
import { readSharedProductResearch, saveSharedProductResearch, saveSharedBatchResearch, SharedResearchError } from "@/src/db/shared-product-research";
import type { SharedProductResearch } from "@/src/lib/shared-product-research";
type ReadResult={ok:true;rows:SharedProductResearch[]}|{ok:false;message:string};
type SaveResult={ok:true;row:SharedProductResearch}|{ok:false;message:string};
function message(e:unknown){
  if(e instanceof SharedResearchError)return e.message;
  let v=e;
  const seen=new Set<unknown>();
  while(v&&typeof v==="object"&&!seen.has(v)){
    seen.add(v);const x=v as {code?:string;message?:string;cause?:unknown};
    if(x.code==="42P01"&&/product_research_observations/.test(x.message??""))return "Shared research needs the pending database migration. No save confirmed.";
    v=x.cause;
  }
  return "Shared research could not be loaded or saved. No save confirmed; reload or retry.";
}
export async function loadSharedProductResearchAction(scope:unknown):Promise<ReadResult>{
  try{return {ok:true,rows:await readSharedProductResearch(await getDb(),scope)};}catch(e){return {ok:false,message:message(e)};}
}
export async function saveSharedProductResearchAction(scope:unknown,observation:unknown):Promise<SaveResult>{
  try{return {ok:true,row:await saveSharedProductResearch(await getDb(),scope,observation)};}catch(e){return {ok:false,message:message(e)};}
}

export async function saveSharedBatchResearchAction(scope:unknown,observations:unknown):Promise<ReadResult>{
  try{return {ok:true,rows:await saveSharedBatchResearch(await getDb(),scope,observations)};}catch(e){return {ok:false,message:message(e)};}
}
