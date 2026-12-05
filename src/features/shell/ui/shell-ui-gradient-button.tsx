import { Pressable, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

type ShellUiGradientButtonProps = {
  children: string
  disabled?: boolean
  onPress?: () => void
}

// Primary action button in the Dibs-style Solana theme: a purple to green
// gradient pill. Built on react-native-svg so no extra native module is
// needed. Used for the main money action (Swap).
export function ShellUiGradientButton({ children, disabled, onPress }: ShellUiGradientButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: disabled ? 0.45 : pressed ? 0.85 : 1 })}
    >
      <View className="overflow-hidden rounded-full">
        <Svg height="100%" width="100%" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <Defs>
            <LinearGradient id="solanaGradient" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#9945FF" />
              <Stop offset="1" stopColor="#14F195" />
            </LinearGradient>
          </Defs>
          <Rect fill="url(#solanaGradient)" height="100%" width="100%" x="0" y="0" />
        </Svg>
        <Text className="px-6 py-3.5 text-center text-base font-semibold text-white">{children}</Text>
      </View>
    </Pressable>
  )
}
