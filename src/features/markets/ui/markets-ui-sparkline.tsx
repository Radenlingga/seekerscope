import Svg, { Polyline } from 'react-native-svg'

import { CHANGE_GREEN, CHANGE_RED } from '@/features/wallet/wallet-feature-portfolio'

// Downsample a long hourly series to at most `maxPoints` evenly spaced
// points so the polyline stays cheap to render in long lists.
function downsample(data: number[], maxPoints: number): number[] {
  if (data.length <= maxPoints) {
    return data
  }
  const step = (data.length - 1) / (maxPoints - 1)
  const points: number[] = []
  for (let i = 0; i < maxPoints; i++) {
    points.push(data[Math.round(i * step)])
  }
  return points
}

function toPoints(data: number[], width: number, height: number, padding: number): string {
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const innerWidth = width - padding * 2
  const innerHeight = height - padding * 2
  return data
    .map((value, index) => {
      const x = padding + (index / (data.length - 1)) * innerWidth
      const y = padding + (1 - (value - min) / range) * innerHeight
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

// Seven-day price sparkline from CoinGecko's sparkline_in_7d series.
// Green when the week ends at or above where it started, red below.
// Renders nothing when there is no series: an honest blank, never an
// invented line. `mini` is the fixed 46x18 list-row size from the demo
// (its own narrow column, so it can never overlap the token text); the
// default size is the large chart used on the Swap and Token check cards.
export function MarketsUiSparkline({
  data,
  height = 64,
  mini,
  width = 260,
}: {
  data?: number[]
  height?: number
  mini?: boolean
  width?: number
}) {
  if (!data || data.length < 2) {
    return null
  }
  const w = mini ? 46 : width
  const h = mini ? 18 : height
  const points = downsample(data, mini ? 28 : 56)
  const rising = points[points.length - 1] >= points[0]
  return (
    <Svg height={h} width={w}>
      <Polyline
        fill="none"
        points={toPoints(points, w, h, mini ? 1 : 2)}
        stroke={rising ? CHANGE_GREEN : CHANGE_RED}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={mini ? 1.4 : 2}
      />
    </Svg>
  )
}
