import { catalogByCoinId, TOKEN_CATALOG, type CatalogToken } from '@/features/catalog/token-catalog'
import type { TokenizedStock } from '@/features/markets/data-access/coingecko-client'

// Who issued a tokenized-stock row, read from CoinGecko's own name
// for the token — the name is the authoritative identity the row
// already carries (finding N69). The tokenized-stock category lists
// the same company from many issuers side by side (verified live
// 2026-12-08: bStocks, xStocks, Ondo, Coinbase, EQX, Robinhood,
// Reality, Backpack), and the issuer is the only thing that tells
// the rows apart; the bare symbol suffix (B, X, ON, C, EQ prefix,
// no suffix at all) is an issuer convention, not an identity.
const ISSUER_PATTERNS: { label: string; needle: string }[] = [
  { label: 'bStocks', needle: 'bStocks' },
  { label: 'Ondo', needle: 'Ondo' },
  { label: 'Coinbase', needle: 'Coinbase Tokenized' },
  { label: 'EQX', needle: 'EQX' },
  { label: 'Robinhood', needle: 'Robinhood Token' },
  { label: 'Reality', needle: 'Reality' },
  { label: 'Backpack', needle: 'Backpack' },
  { label: 'xStocks', needle: 'xStock' },
]

export function stockIssuer(name: string): string | undefined {
  for (const pattern of ISSUER_PATTERNS) {
    if (name.includes(pattern.needle)) {
      return pattern.label
    }
  }
  return undefined
}

// The company a tokenized-stock row tracks, with the issuer
// decoration CoinGecko appends to the name removed — the issuer is
// shown separately (see the StockTable row), so the company name
// no longer spends its one visible line repeating it, and two rows
// for one company stop reading as the same row twice. A name with
// no known decoration is returned as it came.
export function stockCompanyName(name: string): string {
  const company = name
    .replace(/\s*\((?:bStocks|Ondo|Coinbase|EQX)[^)]*\)\s*$/, '')
    .replace(/\s*\(Backpack Securities\)\s*$/, '')
    .replace(/\s+Tokenized Stock \(Reality\)\s*$/, '')
    .replace(/\s*\(Reality\)\s*$/, '')
    .replace(/\s+•\s+Robinhood Token\s*$/, '')
    .replace(/\s+xStock\s*$/, '')
    .trim()
  return company.length > 0 ? company : name
}

// The rows the Stocks list carries at all (finding N70, user
// order from the 1.3.10 APK test): every bStocks row is dropped
// before the list is built. bStocks has no verified Solana mint
// in the app catalog, so under the exact-match rule (N69) every
// one of its rows could only ever answer a tap with the
// not-available-for-swap explanation — 28 of the live category's
// 100 rows were dead rows of that kind, and the user ordered
// them gone from the list, not labelled. The criterion is the
// ISSUER, read by stockIssuer from CoinGecko's own name: not the
// symbol suffix (a B ending is an issuer convention, and another
// issuer's B-ending symbol is a different, listable token).
// Applied to the tokenized-stock fetch only: the commodity rows
// share the row shape and the parser, and none of them is a
// bStocks row. Since N75 the stocks fetch composes this filter
// with onlySwappable below, so the final list is narrower still;
// this issuer gate stays in front so a bStocks row can never
// reach the list even if a future catalog entry happened to
// share its symbol exactly.
export function withoutBStocks(stocks: TokenizedStock[]): TokenizedStock[] {
  return stocks.filter((stock) => stockIssuer(stock.name) !== 'bStocks')
}

// The rows a Markets category list carries at all (finding N75,
// user order from the 1.3.11 APK test): only the rows that find
// their catalog match. After N70 removed bStocks, the Stocks
// list still carried every other issuer without a catalog mint —
// Ondo, Coinbase, EQX, Reality, Robinhood, Backpack, Securitize —
// 51 of the 72 listed rows on the live category could only ever
// answer a tap with the not-available-for-swap explanation, and
// the user ordered those rows deleted too, exactly as bStocks
// was: a row whose issuer does not trade on Solana does not
// belong in the list. The user then extended the same rule to
// Commodities in the same breath: of the six listed commodity
// rows, only PAXG, XAUT0 and VNXAU have a verified Solana mint
// in the catalog; the Kinesis and Comtech rows (KAU, KAG, CGO)
// have none (see N73 — the only same-named Solana mints are
// unverifiable lookalikes), so they leave the list as well. The
// criterion is the exact catalog match itself (catalogMatchFor
// Stock, N69): no issuer list to maintain, and a row joins the
// list the day its genuine mint enters the catalog — the N71/N74
// shape. Verified live 2026-12-09: the tokenized-stock category
// parses to 100 rows, 21 survive (every one an xStocks row; the
// two wrapped-ETF xStocks rows, WSPYX and WQQQX, do not survive
// — CoinGecko lists no Solana platform for them, N74), and the
// commodities list goes from 6 rows to the 3 that match. The
// tables' not-tradable explanation is NOT removed: it stays as
// the press rule for any row that ever reaches a table without
// a match — but no stocks or commodities row the fetches return
// can trigger it any more, and since N77 the pools fetch carries
// the same kind of gate (onlyIdentifiedPools), so no pool the
// fetch returns can trigger the pool table's copy either.
export function onlySwappable(stocks: TokenizedStock[]): TokenizedStock[] {
  return stocks.filter((stock) => catalogMatchForStock(stock) !== undefined)
}

// Match a Markets list row (tokenized stock or commodity from a
// CoinGecko category list) back to a catalog token with a known
// Solana mint: by CoinGecko id, then by EXACT symbol among the
// stock and commodity entries. Nothing looser (finding N69): the
// previous rule stripped one trailing X or B from both symbols
// before comparing, which equated different issuers' tokens —
// verified against the live category, every bStocks row (NVDAB,
// COINB, CRCLB, ...) and every bare-ticker Robinhood row (NVDA,
// META, TSLA, ...) silently opened the xStocks mint of the same
// company, a different token from a different issuer than the row
// the user tapped. An unmatched row is honest: it has no verified
// mint in the catalog. Since N75 the stocks and commodities
// fetches filter unmatched rows out entirely (see onlySwappable),
// so an unmatched row no longer reaches a table at all; the
// table's not-tradable explanation remains as the press rule for
// any row that ever arrives unmatched by another path.
//
// The id half of the match is category-bound too (finding N76,
// regression pass over N75): catalogByCoinId searches the whole
// catalog, so before N76 a category row whose CoinGecko id
// happened to equal a crypto entry's id resolved to that crypto
// token — the symbol half was restricted to the stock and
// commodity entries, the id half was not. No live row hits this
// (verified 2026-12-09: every surviving row resolves to its own
// stock or commodity entry), but since N75 this function is also
// the list gate, so the hole would have listed a crypto token as
// a stock row, not merely opened it on a tap. An id that names a
// catalog coin of another category names THAT coin — the id is
// the authoritative identity, the same doctrine as N69 — so the
// row matches nothing here and does not fall through to the
// symbol half: the symbol fallback exists for ids the catalog
// does not know at all (the renamed-id case), never for ids it
// knows as a different kind of token.
export function catalogMatchForStock(stock: TokenizedStock): CatalogToken | undefined {
  const byId = catalogByCoinId(stock.id)
  if (byId) {
    return byId.category === 'stocks' || byId.category === 'commodities' ? byId : undefined
  }
  const symbol = stock.symbol.toUpperCase()
  return TOKEN_CATALOG.find(
    (entry) =>
      (entry.category === 'stocks' || entry.category === 'commodities') && entry.symbol.toUpperCase() === symbol,
  )
}
