import { useState } from 'react'
import { Image, Text, View } from 'react-native'

export function WalletUiTokenIcon({
  imageUrl,
  label,
  size = 36,
}: {
  imageUrl?: string
  label: string
  size?: number
}) {
  const [failed, setFailed] = useState(false)
  if (imageUrl && !failed) {
    return (
      <Image
        onError={() => setFailed(true)}
        source={{ uri: imageUrl }}
        style={{ borderRadius: size / 2, height: size, width: size }}
      />
    )
  }
  return (
    <View
      className="items-center justify-center rounded-full bg-[#12B5C9]"
      style={{ height: size, width: size }}
    >
      <Text className="font-bold text-white" style={{ fontSize: size * 0.36 }}>
        {label.slice(0, 2).toUpperCase()}
      </Text>
    </View>
  )
}
