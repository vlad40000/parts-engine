import { load } from "cheerio";
import { type RawSoldCard } from "./ebay-sold-preview";

/** Known public result-card layouts. Unknown markup fails closed, not zero sales. */
export function parseSoldPage(html: string): RawSoldCard[] {
  const $ = load(html);
  if (/captcha|pardon our interruption|access denied|verify (?:that )?you are human/i.test($("title").text()) || $("#captcha, #challenge-form").length) throw new Error("eBay returned an access challenge. Research stopped.");
  const cards: RawSoldCard[] = [];
  $("li.s-item, li.s-card").each((_i, el) => {
    const card = $(el);
    const text = (selector: string) => card.find(selector).first().text().trim();
    const href = card.find('a[href*="/itm/"]').first().attr("href") ?? "";
    let id = "";
    try {
      const url = new URL(href, "https://www.ebay.com");
      if (url.protocol === "https:" && (url.hostname === "www.ebay.com" || url.hostname === "ebay.com")) id = /\/itm\/(?:[^/]+\/)?(\d{9,15})(?:\/|$)/.exec(url.pathname)?.[1] ?? "";
    } catch { /* malformed item link */ }
    const title = text(".s-item__title, .s-card__title").replace(/^New Listing\s*/i, "");
    const soldText = text(".s-item__title--tagblock, .s-item__caption, .s-card__caption, .s-card__subtitle");
    const price = card.find(".s-item__price, .s-card__price").first();
    if (!id || !title) return;
    cards.push({ id, title, soldText, condition: text(".SECONDARY_INFO, .s-item__subtitle, .s-card__subtitle"), priceText: price.text().trim(), shippingText: text(".s-item__shipping, .s-item__logisticsCost, .s-card__shipping"), offerUnknown: /best offer|offer accepted/i.test(card.text()) || price.is(".STRIKETHROUGH, s, del") || price.find("s, del, .STRIKETHROUGH").length > 0 });
  });
  if (!cards.length || !cards.some(c => /\bsold\b/i.test(c.soldText))) throw new Error("No recognizable sold-listing evidence was found. This does not establish zero sales.");
  return cards;
}
