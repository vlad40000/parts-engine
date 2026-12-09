import { ALWAYS_SCRAP_FAMILIES, PART_FAMILIES, type PartFamily } from "./part-family";
import { canonicalizeMpn } from "./mpn";
import { validResearchMpn } from "./ebay-sold-preview";

export type ResearchPart = {
  mpn: string; description: string; family: PartFamily;
  newPrice: number | null; removalMinutes: number | null;
  market: "missing" | "current" | "stale"; sold90: number | null;
  averagePrice: number | null; researchedAt: string | null;
  prefilter: string | null; state: string | null;
  forceResearch?: boolean; sharedResearchReusable?: boolean;
};
export type ResearchSort = "smart" | "price" | "family" | "labor";
export type ResearchOptions = {
  sort: ResearchSort; minimumPrice: number; includeUnknown: boolean;
  includeSharedReviewed?: boolean;
  includeCurrent: boolean; includePrefiltered: boolean; includeUnavailable: boolean;
  families: readonly PartFamily[]; limit: number | null;
};

export const DEFAULT_RESEARCH_OPTIONS: ResearchOptions = {
  sort: "smart", minimumPrice: 0, includeUnknown: true, includeCurrent: false,
  includePrefiltered: false, includeUnavailable: false, includeSharedReviewed: false, families: PART_FAMILIES, limit: 20
};

// Research ordering only. Never feeds the harvest qualification engine.
const familyRank: Record<PartFamily, number> = {
  control_board: 1, ui_panel: 2, motor: 3, drive: 3, pump: 4, valve: 4,
  lock_latch: 4, heating: 5, gas: 5, sensor_switch: 6, ice_water: 7,
  rack_bin: 7, suspension: 8, wiring: 8, door_panel: 9, tub_basket: 9,
  gasket_seal: 10, hose: 10, other: 10, fastener: 11, hardware: 11,
  literature: 11, compressor: 12
};

export function needsSoldResearch(p: ResearchPart): boolean {
  return p.market !== "current" || p.sold90 == null || (p.sold90 > 0 && p.averagePrice == null);
}

export function buildMachineResearchQueue(parts: readonly ResearchPart[], options: ResearchOptions) {
  const unique = new Map<string, ResearchPart>();
  for (const p of parts) {
    const mpn = validResearchMpn(p.mpn);
    if (!mpn) continue;
    const key = canonicalizeMpn(mpn);
    if (key && !unique.has(key)) unique.set(key, { ...p, mpn });
  }
  const all = [...unique.values()];
  const baseEligible = all.filter(p =>
    !ALWAYS_SCRAP_FAMILIES.includes(p.family) &&
    (options.includePrefiltered || !p.prefilter) &&
    (options.includeUnavailable || !p.state) &&
    (options.includeCurrent || needsSoldResearch(p)) &&
    options.families.includes(p.family) &&
    (p.newPrice == null ? options.includeUnknown : p.newPrice >= options.minimumPrice));
  const eligible=baseEligible.filter(p=>options.includeSharedReviewed||options.includeCurrent||p.forceResearch||!p.sharedResearchReusable);
  const sharedDeferred=baseEligible.length-eligible.length;
  const price = (p: ResearchPart) => p.newPrice ?? -1;
  const ratio = (p: ResearchPart) => p.newPrice != null && p.removalMinutes != null && p.removalMinutes > 0 ? p.newPrice / p.removalMinutes : -1;
  const smart = (p: ResearchPart) => (12 - familyRank[p.family]) * 50 + (p.newPrice ?? 0);
  eligible.sort((a, b) => {
    const primary = options.sort === "price" ? price(b) - price(a)
      : options.sort === "family" ? familyRank[a.family] - familyRank[b.family]
      : options.sort === "labor" ? ratio(b) - ratio(a)
      : smart(b) - smart(a);
    return primary || price(b) - price(a) || familyRank[a.family] - familyRank[b.family]
      || canonicalizeMpn(a.mpn).localeCompare(canonicalizeMpn(b.mpn));
  });
  return { totalUnique: all.length, invalidOrDuplicate: parts.length - all.length,
    eligible: eligible.length, excluded: all.length - eligible.length, sharedDeferred,
    queue: options.limit == null ? eligible : eligible.slice(0, options.limit) };
}
