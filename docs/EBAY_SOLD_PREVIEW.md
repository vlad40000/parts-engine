# Single-MPN sold-listing preview (prototype)

Base: `731af3d2057d903838626687939eaa1350620d27`. No migrations, production writes, new dependency or EbayDecisions call. Existing market-facts authority and qualification rules remain unchanged. Owner requested a direct research workflow in Parts Engine; this preview is evidence-only.

## Use and boundaries

Open a machine's parts list, select **Research sales** beside the part, or open its MPN page. The preview starts from the BOM's display MPN, not the machine brand/model. You may edit the search to one MPN. The public search link carries only that MPN and completed/sold flags. The local app can process a permitted, logged-out saved HTML results page (2 MiB limit); do not submit authenticated or Seller Hub pages. No HTML is stored by this feature.

For a controlled runtime test with permission for automated access, set `EBAY_PUBLIC_PREVIEW_ENABLED=true` in the local environment and restart. The direct mode makes one ordinary request, no retries, cookies, credential forwarding, redirects, proxy or challenge bypass. The flag is off by default; do not enable it on a public deployment without access authorization and an appropriate access/rate-limit review.

Results are a partial title-matched sample from a single page, not independently verified exact MPN identity, units sold, full 90-day coverage, or eBay sell-through. Unknown/hidden offers are excluded from price statistics. Multi-quantity transactions and other pages are not counted. Missing or incompatible markup, failed acquisition, and zero qualified rows do not establish zero demand. The preview never updates market facts or qualification.

## Verification and acceptance

- Run `npm ci` then `npm run verify` in an environment with the locked dependencies available.
- Synthetic fixtures cover MPN-only URLs for 279816 and W11543994; expanded queries; duplicates; date/condition filtering; prefix and near matches; hidden offers; ambiguous title patterns; range prices; unknown/blocked markup.
- For both MPNs, capture a permitted actual public sold page. Manually compare each included ID, title, date, condition, visible price and shipping. Compare exclusions and unknown prices; verify counts and mean/median against the visible evidence. Save sanitized fixtures with no account data. Do not use public-page counts as actual unit totals.
- If public acquisition fails, leave it disabled and report the failure. Do not bypass restrictions or infer data. Do not expand to batches until actual evidence and end-to-end UI are verified.

## Execution evidence at patch preparation

The core dependency-free TypeScript module passed strict standalone `tsc` and Node assertions on synthetic cases. Both live public URLs were inaccessible from the available web tool; container DNS could not resolve ebay.com. `npm ci --offline` failed with ENOTCACHED (zod tarball); full test/build and real HTML parsing are unverified. No GitHub commit, deployment, DB change or production environment change was performed.
