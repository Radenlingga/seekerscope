// Chart range logic, shared by every price chart in the app. One source
// of truth: the Markets row minis, the Token check chart and the Swap
// chart all resolve their series through here, so a range means the same
// thing on every screen.
//
// Ranges:
// - '1d': the last 24 hours, sliced from the 7-day sparkline the catalog
//   request already carries (hourly points, so the final 25 points span
//   24 hours). No extra request.
// - '1w': that same 7-day sparkline in full. No extra request.
// - '1m': a 30-day series fetched per token from CoinGecko's
//   market_chart endpoint, only when the user actually selects 1M. When
//   that fetch fails, the chart falls back to the week (see
//   resolveChartSeries) instead of going blank.

export type ChartRange = '1d' | '1w' | '1m'

export const CHART_RANGES: readonly ChartRange[] = ['1d', '1w', '1m']

export const CHART_RANGE_LABELS: Record<ChartRange, string> = {
  '1d': '1D',
  '1m': '1M',
  '1w': '1W',
}

// Hourly points in the last 24 hours of a 7-day sparkline: 24 hourly
// steps plus the starting point.
export const SPARKLINE_DAY_POINTS = 25

// The last 24 hours of an hourly series. Shorter series pass through
// whole (they cover less than a day, but every point they have is inside
// the window); missing or single-point series stay undefined.
export function sparklineLast24h(sparkline?: number[]): number[] | undefined {
  if (!sparkline || sparkline.length < 2) {
    return undefined
  }
  return sparkline.slice(-SPARKLINE_DAY_POINTS)
}

// Percent change across a series, first point to last. Undefined when
// the series cannot support an honest number (too short, or a
// non-positive starting price).
export function seriesChangePct(series?: number[]): number | undefined {
  if (!series || series.length < 2) {
    return undefined
  }
  const first = series[0]
  const last = series[series.length - 1]
  if (!first || first <= 0) {
    return undefined
  }
  return ((last - first) / first) * 100
}

// A 24h change derived from the sparkline itself, for rows where
// CoinGecko's official price_change_percentage_24h comes back null
// (verified live for DAKS, GOOGON and SNDKX in the tokenized-stock
// category: real prices and volumes, a null change). The price ~24h ago
// is the first point of the day slice; the current price is the row's
// own. Undefined when there is no usable series — the row then keeps
// its honest dash instead of an invented number.
export function deriveChange24h(sparkline: number[] | undefined, currentPrice: number): number | undefined {
  const day = sparklineLast24h(sparkline)
  if (!day || day.length < 2 || !(currentPrice > 0)) {
    return undefined
  }
  const then = day[0]
  if (!then || then <= 0) {
    return undefined
  }
  return ((currentPrice - then) / then) * 100
}

// The change a row displays: CoinGecko's official figure whenever it
// exists (the derived value never overrides it), the sparkline-derived
// figure only when the official one is missing.
export function resolveChange24h(
  official: number | undefined,
  sparkline: number[] | undefined,
  currentPrice: number,
): number | undefined {
  return official ?? deriveChange24h(sparkline, currentPrice)
}

export interface ResolvedChart {
  // Percent change across the displayed series, so the figure beside
  // the chart always matches the range on screen.
  changePct?: number
  // The range actually displayed. Differs from the selected range only
  // when a 1M fetch is pending or failed and the week stands in.
  effectiveRange: ChartRange
  // True only when the 1M fetch FAILED and the week is shown instead;
  // the chart surfaces a light notice in exactly this case. A pending
  // fetch shows the week silently, with no notice.
  fellBackToWeek: boolean
  series?: number[]
}

// Pick the series a big chart displays for the selected range. Pure:
// the component feeds it the sparkline, the 1M query's data and the
// query's failure flag, and renders whatever comes back.
export function resolveChartSeries(args: {
  monthFailed?: boolean
  monthSeries?: number[]
  range: ChartRange
  sparkline7d?: number[]
}): ResolvedChart {
  const { monthFailed, monthSeries, range, sparkline7d } = args
  if (range === '1m' && monthSeries && monthSeries.length >= 2) {
    return {
      changePct: seriesChangePct(monthSeries),
      effectiveRange: '1m',
      fellBackToWeek: false,
      series: monthSeries,
    }
  }
  if (range === '1d') {
    const day = sparklineLast24h(sparkline7d)
    return { changePct: seriesChangePct(day), effectiveRange: '1d', fellBackToWeek: false, series: day }
  }
  // '1w' proper, a pending 1M (week as a silent placeholder), or a
  // failed 1M (week as the fallback, flagged for the notice).
  return {
    changePct: seriesChangePct(sparkline7d),
    effectiveRange: '1w',
    fellBackToWeek: range === '1m' && Boolean(monthFailed),
    series: sparkline7d && sparkline7d.length >= 2 ? sparkline7d : undefined,
  }
}
