import { useEffect, useRef, useState } from 'react'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Polygon, Stop } from 'react-native-svg'

const BAR_WIDTH = 230
const BAR_HEIGHT = 36
const BAR_POINTS = '30,0 230,0 200,36 0,36'
const BAR_POINTS_MIRRORED = '0,0 200,0 230,36 30,36'

function IntroBar({ mirrored, gradientId }: { gradientId: string; mirrored?: boolean }) {
  return (
    <Svg height={BAR_HEIGHT} viewBox={`0 0 ${BAR_WIDTH} ${BAR_HEIGHT}`} width={BAR_WIDTH}>
      <Defs>
        <LinearGradient id={gradientId} x1="0" x2="1" y1="0" y2="0">
          <Stop offset="0" stopColor="#9945FF" />
          <Stop offset="1" stopColor="#14F195" />
        </LinearGradient>
      </Defs>
      <Polygon fill={`url(#${gradientId})`} points={mirrored ? BAR_POINTS_MIRRORED : BAR_POINTS} />
    </Svg>
  )
}

// Launch intro shown once when the app opens: the Solana glyph bars slide
// in one by one from alternating sides, the wordmark fades in under them,
// then the whole overlay fades out into the app. Matches the approved
// opening animation preview. Pure JS animation, no extra native modules.
export function ShellUiIntro() {
  const { t } = useLanguage()
  const [gone, setGone] = useState(false)
  const overlayOpacity = useRef(new Animated.Value(1)).current
  const bar1 = useRef(new Animated.Value(0)).current
  const bar2 = useRef(new Animated.Value(0)).current
  const bar3 = useRef(new Animated.Value(0)).current
  const wordmark = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const barTiming = (value: Animated.Value, delay: number) =>
      Animated.timing(value, { delay, duration: 380, easing: Easing.out(Easing.cubic), toValue: 1, useNativeDriver: true })

    const intro = Animated.sequence([
      Animated.parallel([barTiming(bar1, 120), barTiming(bar2, 270), barTiming(bar3, 420)]),
      Animated.timing(wordmark, { duration: 380, easing: Easing.out(Easing.cubic), toValue: 1, useNativeDriver: true }),
      Animated.delay(320),
      Animated.timing(overlayOpacity, { duration: 320, easing: Easing.in(Easing.cubic), toValue: 0, useNativeDriver: true }),
    ])
    intro.start(({ finished }) => {
      if (finished) {
        setGone(true)
      }
    })
    // Safety net: never trap the user on the intro.
    const fallback = setTimeout(() => setGone(true), 3000)
    return () => {
      intro.stop()
      clearTimeout(fallback)
    }
  }, [bar1, bar2, bar3, overlayOpacity, wordmark])

  if (gone) {
    return null
  }

  const barStyle = (value: Animated.Value, fromX: number) => ({
    opacity: value,
    transform: [
      {
        translateX: value.interpolate({ inputRange: [0, 1], outputRange: [fromX, 0] }),
      },
    ],
  })

  return (
    <Animated.View pointerEvents="none" style={[styles.overlay, { opacity: overlayOpacity }]}>
      <View style={styles.glyph}>
        <Animated.View style={barStyle(bar1, -56)}>
          <IntroBar gradientId="introBar1" />
        </Animated.View>
        <Animated.View style={barStyle(bar2, 56)}>
          <IntroBar gradientId="introBar2" mirrored />
        </Animated.View>
        <Animated.View style={barStyle(bar3, -56)}>
          <IntroBar gradientId="introBar3" />
        </Animated.View>
      </View>
      <Animated.View
        style={{
          alignItems: 'center',
          opacity: wordmark,
          transform: [{ translateY: wordmark.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        }}
      >
        <Text style={styles.wordmark}>SeekerScope</Text>
        <Text style={styles.tagline}>{t('intro.tagline')}</Text>
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  glyph: { gap: 16 },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    backgroundColor: '#060608',
    elevation: 50,
    gap: 34,
    justifyContent: 'center',
    zIndex: 50,
  },
  tagline: { color: '#A3A3AA', fontSize: 14, marginTop: 8 },
  wordmark: { color: '#FAFAFA', fontSize: 34, fontWeight: '700', letterSpacing: 0.4 },
})
