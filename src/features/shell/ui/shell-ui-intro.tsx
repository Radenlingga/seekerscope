import { useEffect, useRef, useState } from 'react'

import { Animated, Easing, Image, StyleSheet } from 'react-native'

import seekerLogo from '@/assets/images/seeker-logo.jpg'
import { markIntroDone } from '@/features/shell/data-access/intro-store'

// Launch intro shown once when the app opens: the original Seeker logo
// (the white S on black the user supplied) scales and fades in on its
// own — no glyph bars, no wordmark — then the overlay fades out into the
// app. Pure JS animation, no extra native modules.
export function ShellUiIntro() {
  const [gone, setGone] = useState(false)
  const overlayOpacity = useRef(new Animated.Value(1)).current
  const logoIn = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const intro = Animated.sequence([
      Animated.timing(logoIn, { duration: 550, easing: Easing.out(Easing.cubic), toValue: 1, useNativeDriver: true }),
      Animated.delay(420),
      Animated.timing(overlayOpacity, { duration: 320, easing: Easing.in(Easing.cubic), toValue: 0, useNativeDriver: true }),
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
  }, [logoIn, overlayOpacity])

  if (gone) {
    return null
  }

  return (
    <Animated.View pointerEvents="none" style={[styles.overlay, { opacity: overlayOpacity }]}>
      <Animated.View
        style={{
          opacity: logoIn,
          transform: [
            {
              scale: logoIn.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }),
            },
          ],
        }}
      >
        <Image source={seekerLogo} style={styles.logo} />
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  logo: { borderRadius: 28, height: 132, width: 132 },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    backgroundColor: '#060608',
    elevation: 50,
    justifyContent: 'center',
    zIndex: 50,
  },
})
