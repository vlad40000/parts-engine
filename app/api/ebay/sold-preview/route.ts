import { NextResponse } from "next/server";
import { MAX_HTML_BYTES, soldSearchUrl, summarizeSoldCards, validResearchMpn } from "@/src/lib/ebay-sold-preview";
import { parseSoldPage } from "@/src/lib/ebay-sold-html";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

async function boundedText(body: ReadableStream<Uint8Array> | null, limit: number): Promise<string> {
  if (!body) throw new Error("Empty response.");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error("Research page exceeds the size limit.");
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}

export async function POST(request: Request) {
  const mpn = validResearchMpn(new URL(request.url).searchParams.get("mpn"));
  if (!mpn) return NextResponse.json({ error: "Enter one manufacturer part number." }, { status: 400 });
  const uploaded = request.headers.get("content-type") === "text/html";
  if (!uploaded && process.env.EBAY_PUBLIC_PREVIEW_ENABLED !== "true") return NextResponse.json({ error: "Live public-page research is disabled. Open the sold search and import a permitted saved public results page instead." }, { status: 503 });
  try {
    let html: string;
    if (uploaded) html = await boundedText(request.body, MAX_HTML_BYTES);
    else {
      // One ordinary public request: no account, cookies, redirects, proxies, retries or challenge bypass.
      const response = await fetch(soldSearchUrl(mpn), { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8000), headers: { Accept: "text/html" }, credentials: "omit" });
      if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
        await response.body?.cancel().catch(() => {});
        return NextResponse.json({ error: `Public research unavailable (HTTP ${response.status}). No sales count established.` }, { status: 502 });
      }
      html = await boundedText(response.body, MAX_HTML_BYTES);
    }
    const result = summarizeSoldCards(mpn, parseSoldPage(html), uploaded ? "uploaded_page" : "public_page");
    // Preview only: never write market facts or run qualification on a partial page.
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error && /^(?:eBay returned|No recognizable|Research page exceeds|Empty response)/.test(error.message) ? error.message : "Research source unavailable. No sales count established.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
