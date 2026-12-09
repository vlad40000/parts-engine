import {describe,it,expect} from "vitest";
import {beginResearchSession,emptyResearchSession,encodeResearchSession,finishResearchItem,makeObservation,parseSamplePrices,readResearchSession,sampleStats} from "../src/lib/machine-research-session";
describe("local machine SOLD session",()=>{
  it("parses exact USD lines, preserves repeated prices and unknown offers, calculates cents-based stats",()=>{
    const v=parseSamplePrices("$1,000.01\n12.3\n12.30\n?");
    expect(v).toEqual([100001,1230,1230,null]);
    expect(sampleStats(v)).toEqual({observed:4,known:3,unknown:1,average:341.54,median:12.3,low:12.3,high:1000.01});
  });
  it("rejects pasted HTML, ranges, negatives, zero, comma-separated ambiguous prices, and PII-shaped text",()=>{
    for(const raw of ["<html>","$20–$40","-10","0","10,20","test@example.com","1.234","1e2"])expect(()=>parseSamplePrices(raw)).toThrow();
  });
  it("distinguishes no matches observed from an unknown price",()=>{
    expect(()=>makeObservation("A1",[],false,"manual_price_sample")).toThrow();
    expect(()=>makeObservation("A1",[null],true,"manual_price_sample")).toThrow();
    expect(sampleStats(makeObservation("A1",[],true,"manual_price_sample").pricesCents).average).toBeNull();
    expect(sampleStats([null]).observed).toBe(1);
  });
  it("round trips queue, exact evidence, review state and resume index",()=>{
    const s=beginResearchSession(emptyResearchSession(),["W11543994","WP11543994"]);
    const o=makeObservation("W11543994",[1234,null],false,"manual_price_sample",new Date("2026-12-09T00:00:00Z"));
    const saved=finishResearchItem(s,"reviewed",o);
    expect(readResearchSession(encodeResearchSession(saved))).toEqual(saved);
    expect(saved.index).toBe(1);expect(saved.observations).toEqual([o]);
    expect(finishResearchItem(saved,"skipped").outcomes).toHaveLength(2);
    expect(beginResearchSession(saved,["A1"]).observations).toEqual([o]);
  });
  it("rejects mismatched MPN and corrupted, unknown or conflicting saved state",()=>{
    const s=beginResearchSession(emptyResearchSession(),["A1"]);
    expect(()=>finishResearchItem(s,"reviewed",makeObservation("B2",[100],false,"manual_price_sample"))).toThrow();
    expect(()=>readResearchSession('{"version":2}')).toThrow();
    expect(()=>beginResearchSession(s,["A1","a1"])).toThrow();
    expect(()=>encodeResearchSession({...s,index:1})).toThrow();
    expect(readResearchSession(null)).toEqual(emptyResearchSession());
  });
});
