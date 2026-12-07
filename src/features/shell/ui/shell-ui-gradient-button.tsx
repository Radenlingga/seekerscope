import { Pressable, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

type ShellUiGradientButtonProps = {
  children: string
  // Compact variant for buttons that sit inside a card next to a note
  // (for example the Connect button in the wallet card): smaller radius,
  // padding and text than the full-width money action.
  compact?: boolean
  disabled?: boolean
  onPress?: () => void
}

// Primary action button in the demo's Seeker teal theme: a deep teal
// to cyan to mint gradient block with dark text and a 19px radius.
// Built on react-native-svg so no extra native module is needed. Used
// for the main money action (Swap).
export function ShellUiGradientButton({ children, compact, disabled, onPress }: ShellUiGradientButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: disabled ? 0.45 : pressed ? 0.85 : 1 })}
    >
      <View className={compact ? 'overflow-hidden rounded-[13px]' : 'overflow-hidden rounded-[19px]'}>
        <Svg height="100%" width="100%" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <Defs>
            <LinearGradient id="solanaGradient" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#12B5C9" />
              <Stop offset="0.42" stopColor="#12B5C9" />
              <Stop offset="1" stopColor="#34E3C0" />
            </LinearGradient>
          </Defs>
          <Rect fill="url(#solanaGradient)" height="100%" width="100%" x="0" y="0" />
        </Svg>
        <Text
          className={
            compact
              ? 'px-5 py-3 text-center text-sm font-extrabold text-[#0A0F0C]'
              : 'px-6 py-4 text-center text-[17px] font-extrabold text-[#0A0F0C]'
          }
        >
          {children}
        </Text>
      </View>
    </Pressable>
  )
}
