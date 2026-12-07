import { ScrollView, View } from 'react-native'
import type { PropsWithChildren } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { cn } from 'heroui-native/utils'

type ShellUiPageProps = PropsWithChildren<{
  centered?: boolean
  contentClassName?: string
  contentContainerClassName?: string
  // For headerless tab screens (Wallet, Markets, Swap): push the content
  // below the device status bar using the real top safe-area inset, so the
  // in-page header is never clipped or overlapped on any phone. Stack
  // screens with a native header (Settings, Tools, Send, Receive) leave
  // this off because the native header already sits below the status bar.
  safeTop?: boolean
}>

export function ShellUiPage({
  centered,
  contentClassName,
  contentContainerClassName,
  safeTop,
  children,
}: ShellUiPageProps) {
  const insets = useSafeAreaInsets()
  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-[#071113]"
      contentContainerStyle={{ flexGrow: 1, paddingTop: safeTop ? insets.top + 6 : undefined }}
      contentContainerClassName={cn(
        'gap-4 px-[18px] py-2',
        {
          'flex-grow justify-center ': centered,
        },
        contentContainerClassName,
      )}
      contentInsetAdjustmentBehavior="automatic"
    >
      <View className={cn('gap-4', contentClassName)}>{children}</View>
    </ScrollView>
  )
}
