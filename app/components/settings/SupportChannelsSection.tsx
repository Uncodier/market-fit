"use client"
import { useCallback, useEffect, useState } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useFormContext, useFieldArray, useWatch } from "react-hook-form"
import { channelsSchema } from "./channel-form-schema"
import { type SiteFormValues } from "./form-schema"
import {
  SectionCard,
  SectionCardContent,
} from "@/app/components/ui/section-card"
import { Button } from "@/app/components/ui/button"
import { PlusCircle } from "@/app/components/ui/icons"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { GlobeIcon } from "@/app/components/ui/social-icons"
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog"
import { toast } from "sonner"
import { v4 as uuidv4 } from "uuid"
import { apiClient } from "@/app/services/api-client-service"
import { TelegramChannelSetup } from "./TelegramChannelSetup"
import { EmailChannelSetup } from "./EmailChannelSetup"
import { VoiceChannelSetup } from "./VoiceChannelSetup"
import { VoiceChannelSettings } from "./VoiceChannelSettings"
import { SmsChannelSetup } from "./SmsChannelSetup"
import { useZavuInvitationSync } from "./use-zavu-invitation-sync"
import { useZavuPhoneStatusSync } from "./use-zavu-phone-status-sync"
import { reconcilePhoneConnections } from "./zavu-phone-number-utils"
import {
  getSupportChannelAccountLabel,
  getSupportChannelLabel,
  ConnectedSupportChannelSummary,
  SupportChannelHeader,
  SupportChannelTypeSelector,
} from "./support-channel-card-parts"
import { getSenderPhoneNumberKey, useZavuSenderPhoneNumbers } from "./use-zavu-sender-phone-numbers"
import { countAgentChannels, getAgentChannelLimit, canConnectAgentChannel } from "@/lib/billing-limits"
import { connectionAddons } from '@/lib/billing/direct-plan'
import { effectiveBillingPlan } from "@/lib/billing/startup-trial"
import { useSite } from "@/app/context/SiteContext"
import { useBillingLimit } from "@/app/context/BillingLimitContext"
import { disconnectZavuChannel, shouldDeleteZavuSender } from "./disconnect-remote-accounts"
import { ChannelAgentRow } from "./channel-agent-row"
import { SupportChannelBody } from "./support-channel-footer"
import { buildSupportChannelNavigation } from "./support-channel-navigation"
import { useEmailConnectionReconciliation } from "./use-email-connection-reconciliation"
import { useAgentChannelActivation } from "./use-agent-channel-activation"
import { isActiveAgentChannel, isManuallyDisabledAgentChannel } from "@/lib/agent-channel-state"
import { PartnerSupportChannelSetup } from "./PartnerSupportChannelSetup"
import { PARTNER_LINK_TYPES } from "./zavu-invitation-helpers"
import { closePartnerSetupWindow, getPartnerSetupUrl, navigatePartnerSetupWindow, reservePartnerSetupWindow } from "./partner-setup-window"
import { ZavuChannelActivationRecovery, canRecoverZavuActivation } from "./ZavuChannelActivationRecovery"
type SupportChannelsSectionProps = {
  active: boolean
  siteId?: string
} & ({
  onSave?: (data: SiteFormValues) => void
  standalone?: never
} | {
  standalone: { draftId: string; receiptError: string }
  onSave?: never
})
const EMPTY_CONNECTIONS: SiteFormValues["channels"]["connections"] = []
export function SupportChannelsSection({ active, siteId, onSave, standalone }: SupportChannelsSectionProps) {
  const form = useFormContext<SiteFormValues>()
  const { t } = useLocalization()
  const { currentSite } = useSite()
  const activation = useAgentChannelActivation(standalone ? undefined : siteId)
  const reconcileEmailConnection = useEmailConnectionReconciliation(siteId)
  const { showBillingLimit, showBillingLimitFromError } = useBillingLimit()
  const openAccountLimit = () => {
    showBillingLimit({
      kind: "accounts",
      current: countAgentChannels(currentSite),
      limit: getAgentChannelLimit(effectiveBillingPlan(currentSite?.billing)) + connectionAddons(currentSite?.billing),
    })
  }
  const { fields, prepend, remove, replace, update } = useFieldArray({
    control: form.control,
    name: "channels.connections",
  })
  const watched = useWatch({ control: form.control, name: "channels.connections" }) || EMPTY_CONNECTIONS
  // The scoped form must never poll invitations, reconcile, or render controls for another account.
  const inScope = !standalone || (currentSite?.id === siteId && watched.length === 1 && watched[0].id === standalone.draftId)
  const connections = inScope ? watched : EMPTY_CONNECTIONS
  const [connectingIndex, setConnectingIndex] = useState<number | null>(null)
  const [checkingIndex, setCheckingIndex] = useState<number | null>(null)
  const [channelToDelete, setChannelToDelete] = useState<{ key: string; label: string } | null>(null)
  useEffect(() => {
    if (!active || standalone) return
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("supportChannelsUpdated", {
        detail: buildSupportChannelNavigation(connections),
      }))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [active, connections, standalone])
  const persistConnections = useCallback(async (nextConnections: unknown[]) => {
    form.setValue("channels.connections", channelsSchema.removeDefault().unwrap().shape.connections.parse(nextConnections), { shouldDirty: true })
    if (onSave) {
      await onSave(form.getValues())
    }
  }, [form, onSave])

  const { checkStatus } = useZavuInvitationSync({
    siteId: siteId || currentSite?.id,
    connections,
    enabled: active && inScope,
    update: (index, value) => update(index, channelsSchema.removeDefault().unwrap().shape.connections.parse([value])[0]),
    getValues: form.getValues,
    onSave,
  })
  useZavuPhoneStatusSync({
    connections,
    enabled: active && inScope,
    onConnectionsChange: persistConnections,
  })
  const senderPhoneNumbers = useZavuSenderPhoneNumbers({
    connections,
    enabled: active && inScope,
  })

  const addChannel = useCallback(() => {
    const limit = getAgentChannelLimit(effectiveBillingPlan(currentSite?.billing)) + connectionAddons(currentSite?.billing)
    const currentCount = countAgentChannels(currentSite)
    if (!canConnectAgentChannel(currentSite)) {
      showBillingLimit({ kind: "accounts", current: currentCount, limit })
      return
    }

    prepend({
      id: uuidv4(),
      type: "",
      name: "",
      status: "pending",
    })
  }, [prepend, currentSite, showBillingLimit])

  const persistPhoneConnection = useCallback((
    index: number,
    payload: Record<string, unknown>,
  ) => {
    const reconciled = reconcilePhoneConnections(
      form.getValues("channels.connections") || [],
      index,
      payload,
    )
    const scoped = standalone ? reconciled.filter(row => row.id === standalone.draftId) : reconciled
    if (standalone && (payload.channelId !== standalone.draftId || scoped.length !== 1 ||
      scoped[0].type !== form.getValues(`channels.connections.${index}.type`))) throw new Error(standalone.receiptError)
    const nextConnections = channelsSchema.removeDefault().unwrap().shape.connections.parse(scoped)
    replace(nextConnections)
    form.setValue("channels.connections", nextConnections, {
      shouldDirty: false,
    })
  }, [form, replace, standalone])

  const handleConnect = async (index: number) => {
    const channel = form.getValues(`channels.connections.${index}`)
    if (!siteId) {
      toast.error("Please save the site first")
      return
    }
    
    // Validate account limits
    const limit = getAgentChannelLimit(effectiveBillingPlan(currentSite?.billing)) + connectionAddons(currentSite?.billing)
    const currentCount = countAgentChannels(currentSite)
    
    if (channel.status !== "connected" && !canConnectAgentChannel(currentSite)) {
      showBillingLimit({ kind: "accounts", current: currentCount, limit })
      return
    }

    if (!channel?.type) {
      toast.error("Select a channel type first")
      return
    }
    if (!PARTNER_LINK_TYPES.has(channel.type)) {
      toast.error("Partner invitation setup is not available for this channel")
      return
    }

    if (getPartnerSetupUrl(channel.metadata?.invitation_url)) return

    let popup = reservePartnerSetupWindow()
    setConnectingIndex(index)
    try {
      const response = await apiClient.post("/api/integrations/zavu/invitations", {
        siteId,
        channelId: channel.id,
        connectionType: channel.type === "whatsapp" ? "whatsapp_waba" : "messenger",
        name: channel.name || getSupportChannelLabel(channel.type),
      })

      if (!response.success) {
        throw new Error(response.error?.message || "Failed to create invitation")
      }

      const payload = response.data || {}
      if (standalone && payload.channelId !== standalone.draftId) throw new Error(standalone.receiptError)
      const invitation = payload.invitation || {}
      const setupUrl = getPartnerSetupUrl(invitation.url)
      if (!invitation.id || !setupUrl) throw new Error("The server did not return a valid setup link. Please try again.")
      update(index, {
        ...channel,
        id: payload.channelId || channel.id,
        name: channel.name || getSupportChannelLabel(channel.type),
        status: "pending",
        zavu_invitation_id: invitation.id,
        metadata: {
          ...(channel.metadata || {}),
          invitation_url: setupUrl,
        },
      })

      if (!navigatePartnerSetupWindow(popup, setupUrl)) {
        toast.warning("Setup link is ready. Select Continue Setup to open authorization.")
      }
      popup = null

      if (onSave) {
        await onSave(form.getValues())
      }
    } catch (error) {
      closePartnerSetupWindow(popup)
      if (!showBillingLimitFromError(error)) {
        toast.error(error instanceof Error ? error.message : "An error occurred")
      }
    } finally {
      setConnectingIndex(null)
    }
  }

  const handleRemove = async (key: string) => {
    const latest = form.getValues("channels.connections")
    const index = latest.findIndex((item, i) => (item.id || fields[i]?.id) === key)
    if (index < 0) return
    const channel = latest[index]
    try {
      if (!channel?.zavu_sender_id || shouldDeleteZavuSender(channel, latest, index)) {
        await disconnectZavuChannel(channel || {}, siteId || currentSite?.id)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to disconnect channel")
      throw error
    }
    const currentIndex = form.getValues("channels.connections").findIndex((item, i) => (item.id || fields[i]?.id) === key)
    if (currentIndex < 0) return
    remove(currentIndex)
    if (onSave) {
      await onSave(form.getValues())
    }
  }

  if (!active || !inScope) return null

  return (
    <div id={standalone ? undefined : "support-channels"} className="space-y-6">
      {!standalone && <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Support Channels</h2>
          <p className="text-xs text-muted-foreground mt-1">
            Connect WhatsApp, Messenger and other channels to your AI Agent
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" type="button" onClick={addChannel}>
            <PlusCircle className="mr-2 h-4 w-4" />
            Add Channel
          </Button>
        </div>
      </div>}

      <div className="space-y-6">
        {fields.map((field, index) => {
          const channel = connections[index] || field
          if (standalone && channel.id !== standalone.draftId) return null
          const type = channel.type
          const hasType = !!type
          const recoverActivation = canRecoverZavuActivation(channel)
          const paused = isManuallyDisabledAgentChannel(channel) || channel.status === "disabled" || channel.status === "license_suspended"
          const isConnected = paused || (isActiveAgentChannel(channel) &&
            (type !== "email" || channel.metadata?.emailChannelActive === true))
          const invitationUrl = channel.metadata?.invitation_url
          const failureReason = channel.metadata?.failure_reason
          const label = channel.name || getSupportChannelLabel(type)
          const accountLabel = getSupportChannelAccountLabel(
            channel,
            label,
            senderPhoneNumbers[getSenderPhoneNumberKey(channel)],
          )

          const channelLabel = accountLabel === label ? label : `${label} · ${accountLabel}`
          return (
            <SectionCard key={`${siteId}:${channel.id || field.id}`} id={`support-channel-${index}`}>
              <SupportChannelHeader
                label={label}
                type={type}
                connectionId={channel.id} accountLabel={channelLabel}
                onRemove={standalone ? undefined : () => setChannelToDelete({ key: channel.id || field.id, label: channelLabel })}
                activation={!standalone && channel.id && (paused || isActiveAgentChannel(channel)) ? {
                  active: isActiveAgentChannel(channel), busy: activation.updatingId !== null,
                  canManage: activation.canManage,
                  onChange: enabled => { if (channel.id) void activation.setEnabled(channel.id, enabled) },
                } : undefined}
              />

              <SupportChannelBody agent={!standalone && hasType && (
                <ChannelAgentRow connectionId={channel.id} type={type} label={channelLabel} />
              )}>
                {!hasType && (
                  <SectionCardContent className="pt-0">
                    <SupportChannelTypeSelector form={form} index={index} />
                  </SectionCardContent>
                )}

                {isConnected && hasType && (
                  <SectionCardContent className="pt-0">
                    <ConnectedSupportChannelSummary
                      type={type}
                      accountLabel={accountLabel}
                      inactiveReason={paused ? channel.status === "license_suspended" ? "Inactive · plan limit" : "Inactive · manually disabled" : undefined}
                    />
                    {!standalone && channel.status === "license_suspended" && channel.id && activation.canManage && (
                      <Button type="button" variant="outline" size="sm" className="mt-3"
                        disabled={activation.updatingId !== null}
                        onClick={() => { if (channel.id) void activation.setEnabled(channel.id, false) }}>
                        Keep inactive after upgrades
                      </Button>
                    )}
                  </SectionCardContent>
                )}

                {recoverActivation && (
                  <ZavuChannelActivationRecovery siteId={siteId || currentSite?.id} channel={channel}
                    onActivated={() => {
                      const latest = form.getValues("channels.connections")
                      const target = latest.findIndex(item => item.id === channel.id)
                      if (target >= 0) update(target, { ...latest[target], status: "connected", metadata: {
                        ...latest[target].metadata, activation_pending: false, provider_channel_active: true,
                      } })
                    }} />
                )}

                {!standalone && isConnected && !paused && type === "voice" && siteId && (
                  <VoiceChannelSettings
                    siteId={siteId}
                    channel={channel}
                    onUpdated={async (payload) => {
                      await persistPhoneConnection(index, payload)
                    }}
                  />
                )}

                {hasType && !paused && type === "email" && siteId && channel.id && (
                  isConnected || canConnectAgentChannel(currentSite) ? (
                  <EmailChannelSetup
                    key={`${siteId}:${channel.id}`}
                    siteId={siteId}
                    channel={{ ...channel, id: channel.id }}
                    connections={standalone ? currentSite?.settings?.channels?.connections : connections}
                    onUpdated={() => reconcileEmailConnection(channel.id!)}
                  />
                  ) : (
                    <SectionCardContent className="pt-0">
                      <Button type="button" variant="outline" size="sm" onClick={openAccountLimit}>
                        Upgrade to connect
                      </Button>
                    </SectionCardContent>
                  )
                )}

                {hasType && !isConnected && type === "voice" && siteId && (
                  canConnectAgentChannel(currentSite) ? (
                  <VoiceChannelSetup
                    siteId={siteId}
                    channel={channel}
                    newAccountOnly={!!standalone}
                    onConnected={async (payload) => {
                      await persistPhoneConnection(index, payload)
                    }}
                  />
                  ) : (
                    <SectionCardContent className="pt-0">
                      <Button type="button" variant="outline" size="sm" onClick={openAccountLimit}>
                        Upgrade to connect
                      </Button>
                    </SectionCardContent>
                  )
                )}

                {hasType && !isConnected && type === "sms" && siteId && (
                  canConnectAgentChannel(currentSite) ? (
                  <SmsChannelSetup
                    siteId={siteId}
                    channel={channel}
                    newAccountOnly={!!standalone}
                    onConnected={async (payload) => {
                      await persistPhoneConnection(index, payload)
                    }}
                  />
                  ) : (
                    <SectionCardContent className="pt-0">
                      <Button type="button" variant="outline" size="sm" onClick={openAccountLimit}>
                        Upgrade to connect
                      </Button>
                    </SectionCardContent>
                  )
                )}

                {hasType && !isConnected && !recoverActivation && type === "telegram" && siteId && (
                  canConnectAgentChannel(currentSite) ? (
                  <TelegramChannelSetup
                    siteId={siteId}
                    channel={channel}
                    onConnected={(payload) => {
                      if (standalone && (payload?.channelId !== standalone.draftId || !payload.senderId)) throw new Error(standalone.receiptError)
                      if (!canConnectAgentChannel(currentSite)) {
                        openAccountLimit()
                        return
                      }
                      update(index, {
                        ...channel,
                        status: "connected",
                        zavu_sender_id: payload.senderId,
                        metadata: {
                          ...(channel.metadata || {}),
                          provider_channel_active: true,
                          activation_pending: false,
                          bot_username: payload.telegram?.botUsername,
                          bot_id: payload.telegram?.botId,
                        },
                      })
                    }}
                  />
                  ) : (
                    <SectionCardContent className="pt-0">
                      <Button type="button" variant="outline" size="sm" onClick={openAccountLimit}>
                        Upgrade to connect
                      </Button>
                    </SectionCardContent>
                  )
                )}

                {hasType && !isConnected && !recoverActivation && type !== "telegram" && type !== "email" && type !== "voice" && type !== "sms" && (
                  <PartnerSupportChannelSetup type={type} status={channel.status}
                    invitationUrl={invitationUrl} failureReason={failureReason}
                    activationPending={channel.metadata?.activation_pending === true}
                    connecting={connectingIndex === index} checking={checkingIndex === index}
                    onConnect={() => { void handleConnect(index) }}
                    onCheck={async () => {
                      setCheckingIndex(index)
                      try { await checkStatus() } finally { setCheckingIndex(null) }
                    }} />
                )}
              </SupportChannelBody>
            </SectionCard>
          )
        })}

        {!standalone && fields.length === 0 && (
          <EmptyCard
            icon={<GlobeIcon size={40} />}
            title="No channels connected"
            description="Connect WhatsApp, Messenger and other channels so your AI Agent can reply to customers."
            variant="fancy"
          />
        )}
      </div>

      {!standalone && <ConfirmDialog
        open={channelToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setChannelToDelete(null)
        }}
        title={t("settings.channelAgent.remove")}
        description={t("settings.channelAgent.removeNotice", { channel: channelToDelete?.label || "" })}
        confirmLabel={t("common.delete")} cancelLabel={t("common.cancel")} dataPermission="delete"
        variant="destructive"
        onConfirm={async () => {
          if (channelToDelete) await handleRemove(channelToDelete.key)
        }}
      />}
    </div>
  )
}
