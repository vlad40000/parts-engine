import { describe, expect, it } from "vitest";
import { soldSearchUrl, summarizeSoldCards, validResearchMpn, type RawSoldCard } from "@/src/lib/ebay-sold-preview";
import { parseSoldPage } from "@/src/lib/ebay-sold-html";
const now = new Date("2026-12-07T12:00:00Z");
const base: RawSoldCard = { id:"123456789012", title:"279816 OEM dryer thermal cutoff kit", condition:"Pre-Owned", soldText:"Sold Dec 5, 2026", priceText:"$15.00", shippingText:"Free shipping", offerUnknown:false };
describe("single-MPN research preview", () => {
  it.each(["279816", "W11543994"])("searches only %s", mpn => { const url = new URL(soldSearchUrl(mpn)); expect(url.searchParams.get("_nkw")).toBe(mpn); expect(url.searchParams.get("LH_Sold")).toBe("1"); expect(url.searchParams.get("LH_Complete")).toBe("1"); });
  it("rejects expanded search terms and empty input", () => {expect(validResearchMpn("279816 Whirlpool")).toBeNull(); expect(validResearchMpn(" ")).toBeNull(); });
  it("keeps visible prices separate from hidden offers, conditions, duplicates, near matches and stale sales", () => {
    const cards = [base, {...base}, {...base,id:"123456789013",priceText:"$25.00"}, {...base,id:"123456789014",offerUnknown:true}, {...base,id:"123456789015",title:"2798160 thermal fuse"}, {...base,id:"123456789016",condition:"New"}, {...base,id:"123456789017",soldText:"Sold Aug 1, 2026"}, {...base,id:"123456789018",title:"Lot of 3 279816"}];
    const p = summarizeSoldCards("279816",cards,"uploaded_page",now);
    expect(p.listings).toHaveLength(3); expect(p.excluded).toBe(4); expect(p.duplicateCards).toBe(1); expect(p.visiblePriceCount).toBe(2); expect(p.averageVisiblePrice).toBe(20); expect(p.medianVisiblePrice).toBe(20); expect(p.coverage).toBe("sample_only");
  });
  it("does not combine WP prefix, supersessions or invalid price text for W11543994", () => { const p = summarizeSoldCards("W11543994",[{...base,title:"WPW11543994"},{...base,id:"123456789013",title:"W11543994 control board",priceText:"$50.00 to $100.00"}],"public_page",now); expect(p.listings).toHaveLength(1); expect(p.averageVisiblePrice).toBeNull(); });
  it("parses a synthetic result-card fixture and refuses unknown or challenged HTML", () => {
    const html = `<html><title>Sold listings</title><li class="s-item"><a href="https://www.ebay.com/itm/123456789012"><div class="s-item__title">279816 OEM dryer thermal cutoff kit</div></a><div class="s-item__caption">Sold Dec 5, 2026</div><span class="SECONDARY_INFO">Pre-Owned</span><span class="s-item__price">$15.00</span><span class="s-item__shipping">Free shipping</span></li></html>`;
    expect(summarizeSoldCards("279816",parseSoldPage(html),"uploaded_page",now).averageVisiblePrice).toBe(15);
    expect(()=>parseSoldPage("<title>Access Denied</title>")).toThrow(); expect(()=>parseSoldPage("<title>Unknown layout</title>")).toThrow();
  });
});
