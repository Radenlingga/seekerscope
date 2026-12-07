import { useEffect, useState } from 'react'

import { Animated, Easing, StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg'

import { markIntroDone } from '@/features/shell/data-access/intro-store'

// Launch intro shown once when the app opens: the app's own mark —
// three white chevrons stacked in a rounded tile over a black-to-teal
// gradient — on a dark teal radial backdrop. The tile is drawn to the
// launcher icon's own numbers (the gradient stops, the chevron bar
// proportions and slant, the near-white chevron fill all come from
// the approved icon artwork), so the mark the intro animates is the
// mark on the home screen; the Wallet header tile and the connect
// gate hero show the same icon asset. The tile scales in, the
// chevrons slide in one by one, a teal glow pulses behind the tile,
// the app name fades up, then the overlay fades out into the app.
// Pure JS animation, no extra native modules.
export function ShellUiIntro() {
  const [gone, setGone] = useState(false)
  // The animated values are created once and never reassigned, so
  // they live in lazily-initialised state rather than refs: state may
  // be read while rendering (the styles below interpolate them), refs
  // may not (finding N46).
  const [overlayOpacity] = useState(() => new Animated.Value(1))
  const [tileIn] = useState(() => new Animated.Value(0))
  const [chevronIn] = useState(() => [new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)])
  const [glowIn] = useState(() => new Animated.Value(0))
  const [nameIn] = useState(() => new Animated.Value(0))

  useEffect(() => {
    const easeOut = Easing.bezier(0.2, 0.8, 0.25, 1)
    const intro = Animated.sequence([
      Animated.parallel([
        Animated.timing(tileIn, { delay: 100, duration: 600, easing: easeOut, toValue: 1, useNativeDriver: true }),
        ...chevronIn.map((value, index) =>
          Animated.timing(value, {
            delay: 300 + index * 150,
            duration: 450,
            easing: easeOut,
            toValue: 1,
            useNativeDriver: true,
          }),
        ),
        Animated.timing(glowIn, { delay: 800, duration: 1100, easing: Easing.ease, toValue: 1, useNativeDriver: true }),
        Animated.timing(nameIn, { delay: 950, duration: 500, easing: Easing.ease, toValue: 1, useNativeDriver: true }),
      ]),
      // Hold the composed mark, then fade the overlay out on the
      // demo's timing (hide at ~1.85s, gone at ~2.3s).
      Animated.delay(400),
      Animated.timing(overlayOpacity, {
        duration: 450,
        easing: Easing.in(Easing.cubic),
        toValue: 0,
        useNativeDriver: true,
      }),
    ])
    intro.start(({ finished }) => {
      if (finished) {
        setGone(true)
        markIntroDone()
      }
    })
    // Safety net: never trap the user on the intro.
    const fallback = setTimeout(() => {
      setGone(true)
      markIntroDone()
    }, 3000)
    return () => {
      intro.stop()
      clearTimeout(fallback)
    }
  }, [chevronIn, glowIn, nameIn, overlayOpacity, tileIn])

  if (gone) {
    return null
  }

  const glowOpacity = glowIn.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 0.55] })
  const glowScale = glowIn.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.18] })

  return (
    <Animated.View pointerEvents="none" style={[styles.overlay, { opacity: overlayOpacity }]}>
      <Svg height="100%" style={StyleSheet.absoluteFill} width="100%">
        <Defs>
          <RadialGradient cx="50%" cy="0%" id="introBackdrop" r="115%">
            <Stop offset="0" stopColor="#0D4A55" />
            <Stop offset="0.42" stopColor="#07303A" />
            <Stop offset="0.78" stopColor="#04161A" />
            <Stop offset="1" stopColor="#030B0D" />
          </RadialGradient>
        </Defs>
        <Rect fill="url(#introBackdrop)" height="100%" width="100%" x="0" y="0" />
      </Svg>
      <Animated.View style={[styles.glow, { opacity: glowOpacity, transform: [{ scale: glowScale }] }]}>
        <Svg height="100%" width="100%">
          <Defs>
            <RadialGradient cx="50%" cy="50%" id="introGlow" r="50%">
              <Stop offset="0" stopColor="#12B5C9" stopOpacity="0.42" />
              <Stop offset="0.46" stopColor="#34E3C0" stopOpacity="0.14" />
              <Stop offset="0.7" stopColor="#34E3C0" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect fill="url(#introGlow)" height="100%" width="100%" x="0" y="0" />
        </Svg>
      </Animated.View>
      <Animated.View
        style={{
          opacity: tileIn,
          transform: [{ scale: tileIn.interpolate({ inputRange: [0, 1], outputRange: [0.84, 1] }) }],
        }}
      >
        <View style={styles.tile}>
          <Svg height="100%" style={StyleSheet.absoluteFill} width="100%">
            <Defs>
              <LinearGradient id="introTile" x1="0" x2="0" y1="0" y2="1">
                <Stop offset="0" stopColor="#031115" />
                <Stop offset="0.55" stopColor="#043A47" />
                <Stop offset="1" stopColor="#0B8092" />
              </LinearGradient>
            </Defs>
            <Rect fill="url(#introTile)" height="100%" width="100%" x="0" y="0" />
          </Svg>
          <View style={styles.chevrons}>
            {chevronIn.map((value, index) => (
              <Animated.View
                key={index}
                style={{
                  opacity: value,
                  transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
                }}
              >
                <Svg height={14} viewBox="0 0 560 92" width={86}>
                  <Polygon fill="#F2FEFF" points="74,0 560,0 486,92 0,92" />
                </Svg>
              </Animated.View>
            ))}
          </View>
        </View>
      </Animated.View>
      <Animated.Text
        style={[
          styles.name,
          {
            opacity: nameIn,
            transform: [{ translateY: nameIn.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
          },
        ]}
      >
        SeekerScope
      </Animated.Text>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  chevrons: { gap: 9 },
  glow: {
    height: 290,
    left: '50%',
    marginLeft: -145,
    marginTop: -162,
    position: 'absolute',
    top: '50%',
    width: 290,
  },
  name: { color: '#EAFFFB', fontSize: 21, fontWeight: '800', letterSpacing: 0.2, marginTop: 26 },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    backgroundColor: '#030B0D',
    elevation: 50,
    justifyContent: 'center',
    zIndex: 50,
  },
  tile: {
    alignItems: 'center',
    borderColor: 'rgba(120,240,220,0.28)',
    borderRadius: 38,
    borderWidth: 1,
    elevation: 12,
    height: 158,
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { height: 24, width: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 30,
    width: 158,
  },
})
