import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { useMarketChart } from '@/features/markets/data-access/use-coingecko'
import { MarketsUiSparkline } from '@/features/markets/ui/markets-ui-sparkline'
import {
  CHART_RANGE_LABELS,
  CHART_RANGES,
  resolveChartSeries,
  type ChartRange,
} from '@/features/markets/util/chart-range'
import { formatChange } from '@/features/markets/util/format'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { CHANGE_GREEN, CHANGE_RED } from '@/features/wallet/wallet-feature-portfolio'

// THE big price chart: one component, used identically by the Token
// check card and the Swap screen, so range behaviour, the change
// percentage and the 1M fetch can never drift apart between screens.
// The range selector lives inside the chart itself: 1D and 1W are
// resolved from the 7-day sparkline the catalog request already
// carries (no extra request); 1M fetches a 30-day series for this
// token only when selected, and a failed fetch falls back to the week
// with a light notice instead of a blank chart. The percentage beside
// the symbol is always the change across the range on screen. All of
// the range decisions are made by resolveChartSeries
// (util/chart-range) — this component only renders its verdict.
export function MarketsUiPriceChart({
  coinId,
  height = 64,
  priceLabel,
  sparkline7d,
  symbol,
  width = 300,
}: {
  coinId?: string
  height?: number
  priceLabel?: string
  sparkline7d?: number[]
  symbol: string
  width?: number
}) {
  const { t } = useLanguage()
  const [range, setRange] = useState<ChartRange>('1d')
  const month = useMarketChart(coinId, range === '1m')
  // 1M cannot be honoured without a CoinGecko id for the token, or
  // when its fetch failed: resolveChartSeries then stands the week
  // in, flagged so the notice below explains the substitution.
  const monthFailed = range === '1m' && (!coinId || month.isError)
  const resolved = resolveChartSeries({ monthFailed, monthSeries: month.data, range, sparkline7d })
  if (!resolved.series) {
    return null
  }
  return (
    <View className="w-full items-center gap-2">
      <View className="w-full flex-row items-center justify-between">
        <View className="flex-row items-baseline gap-2">
          <Text className="text-[13px] font-bold text-neutral-500 dark:text-[#A1A1AB]">
            {`${symbol} · ${CHART_RANGE_LABELS[resolved.effectiveRange]}`}
          </Text>
          {resolved.changePct !== undefined ? (
            <Text
              className="text-[13px] font-extrabold"
              style={{ color: resolved.changePct >= 0 ? CHANGE_GREEN : CHANGE_RED }}
            >
              {formatChange(resolved.changePct)}
            </Text>
          ) : null}
        </View>
        {priceLabel ? (
          <Text className="text-[13px] font-extrabold text-neutral-900 dark:text-white">{priceLabel}</Text>
        ) : null}
      </View>
      <MarketsUiSparkline data={resolved.series} height={height} width={width} />
      <View className="flex-row gap-1.5">
        {CHART_RANGES.map((item) => {
          const active = item === range
          return (
            <Pressable
              accessibilityRole="button"
              className={`min-h-[30px] items-center justify-center rounded-[9px] px-3.5 ${active ? 'bg-neutral-200 dark:bg-[#1B2E33]' : ''}`}
              key={item}
              onPress={() => setRange(item)}
            >
              <Text
                className={
                  active
                    ? 'text-[12.5px] font-bold text-neutral-900 dark:text-white'
                    : 'text-[12.5px] font-bold text-neutral-500 dark:text-[#A1A1AB]'
                }
              >
                {CHART_RANGE_LABELS[item]}
              </Text>
            </Pressable>
          )
        })}
      </View>
      {resolved.fellBackToWeek ? (
        <Text className="text-center text-[11.5px] text-neutral-500 dark:text-[#A1A1AB]">
          {t('markets.chartMonthUnavailable')}
        </Text>
      ) : null}
    </View>
  )
}
