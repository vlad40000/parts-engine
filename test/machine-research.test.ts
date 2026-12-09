import { describe, expect, it } from "vitest";
import { buildMachineResearchQueue, DEFAULT_RESEARCH_OPTIONS, needsSoldResearch, type ResearchPart, type ResearchOptions } from "../src/lib/machine-research";
const part = (mpn: string, overrides: Partial<ResearchPart> = {}): ResearchPart => ({
  mpn, description: "Part", family: "control_board", newPrice: 100, removalMinutes: 10,
  market: "missing", sold90: null, averagePrice: null, researchedAt: null, prefilter: null, state: null, ...overrides
});
const queue = (parts: ResearchPart[], options: Partial<ResearchOptions> = {}) => buildMachineResearchQueue(parts, {...DEFAULT_RESEARCH_OPTIONS, ...options}).queue.map(p => p.mpn);
describe("machine SOLD research queue", () => {
  it("deduplicates D1 identity without merging WP aliases or expanding search text", () => {
    expect(queue([part("W11543994"), part("w11543994"), part("WP11543994"), part("W11543994 Maytag")])).toEqual(["W11543994", "WP11543994"]);
  });
  it("supports price, family, combined and removal-minute ordering", () => {
    const p = [part("A1",{family:"control_board",newPrice:100,removalMinutes:5}),part("B2",{family:"drive",newPrice:250,removalMinutes:30})];
    expect(queue(p,{sort:"price"})).toEqual(["B2","A1"]);
    expect(queue(p,{sort:"family"})).toEqual(["A1","B2"]);
    expect(queue(p,{sort:"smart"})).toEqual(["B2","A1"]);
    expect(queue(p,{sort:"labor"})).toEqual(["A1","B2"]);
  });
  it("keeps unknown-price parts by default and does not treat null as zero", () => {
    const p = [part("A1",{newPrice:null}),part("B2",{newPrice:10}),part("C3",{newPrice:100})];
    expect(queue(p,{minimumPrice:25})).toEqual(["C3","A1"]);
    expect(queue(p,{minimumPrice:25,includeUnknown:false})).toEqual(["C3"]);
  });
  it("preserves scrap policy, default prefilter and physical-state exclusions", () => {
    const p = [part("A1",{family:"compressor",prefilter:"always scrap"}),part("B2",{family:"hardware",prefilter:"skip"}),part("C3",{state:"pulled"}),part("D4",{family:"hardware",prefilter:null})];
    expect(queue(p)).toEqual(["D4"]);
    expect(queue(p,{includePrefiltered:true,includeUnavailable:true})).toEqual(["C3","B2","D4"]);
  });
  it("reuses complete current facts while including stale and incomplete facts", () => {
    const p = [part("A1",{market:"current",sold90:3,averagePrice:25}),part("B2",{market:"current",sold90:3}),part("C3",{market:"current",sold90:0}),part("D4",{market:"stale",sold90:4,averagePrice:25}),part("E5",{market:"current",averagePrice:25})];
    expect(queue(p)).toEqual(["B2","D4","E5"]);
    expect(needsSoldResearch(p[2])).toBe(false);
    expect(queue(p,{includeCurrent:true})).toEqual(["A1","B2","C3","D4","E5"]);
  });
  it("filters families, caps batches, and reports the remaining eligible population", () => {
    const p = [part("A1"),part("B2"),part("C3",{family:"motor"})];
    const r = buildMachineResearchQueue(p,{...DEFAULT_RESEARCH_OPTIONS,families:["control_board"],limit:1});
    expect(r).toMatchObject({totalUnique:3,eligible:2,excluded:1,invalidOrDuplicate:0});
    expect(r.queue.map(x=>x.mpn)).toEqual(["A1"]);
    expect(queue(p,{limit:null})).toHaveLength(3);
    expect(queue(p,{families:[]})).toEqual([]);
  });
});

it("defers fresh reviewed shared evidence without changing market facts or force research",()=>{
  const p=[part("A1",{sharedResearchReusable:true}),part("B2",{sharedResearchReusable:true,forceResearch:true}),part("C3")];
  const plan=buildMachineResearchQueue(p,DEFAULT_RESEARCH_OPTIONS);
  expect(plan.sharedDeferred).toBe(1);expect(plan.queue.map(p=>p.mpn)).toEqual(["B2","C3"]);
  expect(queue(p,{includeSharedReviewed:true})).toEqual(["A1","B2","C3"]);
  expect(needsSoldResearch(p[0])).toBe(true);
  expect(queue([part("D4",{family:"compressor",sharedResearchReusable:true})],{includeSharedReviewed:true})).toEqual([]);
});
