import Ionicons from '@expo/vector-icons/Ionicons'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { useState } from 'react'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Input } from 'heroui-native/input'
import { Text, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { AppClusterSwitcher } from '@/features/core/ui/app-cluster-switcher'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function SettingsFeatureCluster() {
  const { cluster, clusters, resetClusters, updateClusterUrl } = useAppCluster()
  const { tintColor } = useTheme()
  const { t } = useLanguage()
  const [selectedClusterId, setSelectedClusterId] = useState<SolanaClusterId>(cluster.id)
  const selectedCluster = clusters.find((item) => item.id === selectedClusterId) ?? clusters[0]
  const [draftUrls, setDraftUrls] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<string | null>(null)
  const [rejected, setRejected] = useState(false)
  const url = selectedCluster ? (draftUrls[selectedCluster.id] ?? selectedCluster.url) : ''

  return (
    <ShellUiPage>
      <Card className="gap-4 p-5">
        <Card.Body className="gap-1">
          <View className="flex-row items-center gap-2">
            <Ionicons color={tintColor} name="server-outline" size={22} />
            <Card.Title className="text-xl font-bold">Cluster</Card.Title>
          </View>
          <Card.Description className="leading-relaxed">{t('settings.clusterDesc')}</Card.Description>
        </Card.Body>
        <AppClusterSwitcher
          onSelectCluster={(clusterId) => {
            setSelectedClusterId(clusterId)
            setStatus(null)
            setRejected(false)
          }}
          selectedClusterId={selectedClusterId}
        />
      </Card>
      {selectedCluster ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <View className="flex-row items-center gap-2">
              <Ionicons color={tintColor} name="link-outline" size={22} />
              <Card.Title className="text-xl font-bold">
                {t('settings.urlTitle').replace('{label}', selectedCluster.label)}
              </Card.Title>
            </View>
            <Card.Description className="leading-relaxed">{t('settings.clusterEmptyUrlHint')}</Card.Description>
          </Card.Body>
          <Input
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onChangeText={(value) => {
              setRejected(false)
              setDraftUrls((current) => ({
                ...current,
                [selectedCluster.id]: value,
              }))
            }}
            placeholder="RPC URL"
            value={url}
          />
          {status ? <Text className="text-sm text-neutral-600 dark:text-neutral-300">{status}</Text> : null}
          {rejected ? (
            <Text className="text-sm font-semibold text-[#FF7A7A]">{t('settings.clusterUrlRejected')}</Text>
          ) : null}
          <View className="gap-3">
            <Button
              variant="outline"
              onPress={() => {
                try {
                  const accepted = updateClusterUrl(selectedCluster.id, url)
                  if (!accepted) {
                    // Invalid RPC URL: the previous URL stays in use
                    // and the typed value is not stored (finding N4) —
                    // the same rejection pattern as the CoinGecko
                    // data source screen.
                    setRejected(true)
                    setStatus(null)
                    return
                  }
                  setRejected(false)
                  setDraftUrls((current) => {
                    const next = { ...current }
                    delete next[selectedCluster.id]
                    return next
                  })
                  setStatus(t('settings.clusterUrlUpdated').replace('{label}', selectedCluster.label))
                } catch (error) {
                  setStatus(error instanceof Error ? error.message : t('settings.clusterUrlUpdateFailed'))
                }
              }}
            >
              {t('settings.updateUrl')}
            </Button>
            <Button
              variant="ghost"
              onPress={() => {
                resetClusters()
                setDraftUrls({})
                setRejected(false)
                setStatus(t('settings.clusterResetDone'))
              }}
            >
              {t('settings.resetToDefault')}
            </Button>
          </View>
        </Card>
      ) : null}
    </ShellUiPage>
  )
}
