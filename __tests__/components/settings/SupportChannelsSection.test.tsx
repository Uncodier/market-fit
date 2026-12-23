import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FormProvider, useForm, useWatch } from "react-hook-form"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import {
  SupportChannelsSection,
} from "@/app/components/settings/SupportChannelsSection"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import { apiClient } from "@/app/services/api-client-service"
import type { ApiResponse } from "@/app/services/api-client-response"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { reconcileSupportConnectionById } from "@/app/components/settings/support-channel-connection-utils"

const checkStatus = jest.fn()
const invitationSync = jest.fn()

const canonicalConnections = [{
  id: "voice-1",
  type: "voice",
  name: "Voice",
  status: "pending",
  zavu_sender_id: "sender_new",
  metadata: { activation_pending: true },
}, {
  id: "sms-1",
  type: "sms",
  name: "SMS",
  status: "connected",
  zavu_sender_id: "sender_new",
  metadata: { phone_number: "+14155550102" },
}]

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}))
jest.mock("@/app/context/SiteContext", () => ({
  useSite: () => ({
    currentSite: {
      id: "site-1",
      billing: { plan: "pro", addons_count: 0 },
    },
  }),
}))
jest.mock("@/app/context/BillingLimitContext", () => ({
  useBillingLimit: () => ({
    showBillingLimit: jest.fn(),
    showBillingLimitFromError: jest.fn(),
  }),
}))
jest.mock("@/lib/billing-limits", () => ({
  countAgentChannels: () => 1,
  getAgentChannelLimit: () => 10,
  canConnectAgentChannel: () => true,
}))
jest.mock("@/lib/supabase/client", () => ({
  createClient: jest.fn(),
}))
jest.mock("@/app/components/settings/use-zavu-invitation-sync", () => ({
  useZavuInvitationSync: (options: unknown) => {
    invitationSync(options)
    return { checkStatus }
  },
}))
jest.mock("@/app/components/settings/use-zavu-phone-status-sync", () => ({
  useZavuPhoneStatusSync: jest.fn(),
}))
jest.mock("@/app/components/settings/VoiceChannelSetup", () => ({
  VoiceChannelSetup: ({ onConnected }: { onConnected: (payload: unknown) => void }) => (
    <button
      type="button"
      onClick={() => onConnected({ connections: canonicalConnections })}
    >
      Complete Voice setup
    </button>
  ),
}))
jest.mock("@/app/components/settings/SmsChannelSetup", () => ({
  SmsChannelSetup: () => null,
}))
jest.mock("@/app/components/settings/TelegramChannelSetup", () => ({
  TelegramChannelSetup: () => null,
}))
jest.mock("@/app/components/settings/EmailChannelSetup", () => ({
  EmailChannelSetup: ({ onUpdated }: {
    onUpdated: (payload: unknown) => Promise<void>
  }) => (
    <button
      type="button"
      onClick={() => {
        const payload = { metadata: { domain_status: "verified" } }
        void onUpdated(payload)
      }}
    >
      Reconcile email domain
    </button>
  ),
}))

function TestForm({
  onSave,
  initialConnections,
}: {
  onSave: jest.Mock
  initialConnections?: SiteFormValues["channels"]["connections"]
}) {
  const form = useForm<SiteFormValues>({
    defaultValues: {
      channels: {
        connections: initialConnections || [{
          id: "voice-1",
          type: "voice",
          name: "Voice",
          status: "pending",
          zavu_sender_id: "sender_old",
        }],
      },
    } as SiteFormValues,
  })
  const connections = useWatch({ control: form.control, name: "channels.connections" })

  return (
    <FormProvider {...form}>
      <LocalizationProvider preferredLocale="en">
        <SupportChannelsSection active siteId="site-1" onSave={onSave} />
      </LocalizationProvider>
      <output data-testid="connections">{JSON.stringify(connections)}</output>
    </FormProvider>
  )
}

describe("SupportChannelsSection", () => {
  it.each([
    { type: "whatsapp", connectionType: "whatsapp_waba", label: "WhatsApp" },
    { type: "messenger", connectionType: "messenger", label: "Messenger" },
  ])("sends only accepted invitation fields for $type setup", async ({ type, connectionType, label }) => {
    const invitationUrl = "https://example.test/invite"
    const post = jest.spyOn(apiClient, "post").mockResolvedValue({
      success: true,
      data: { channelId: "partner-pending", invitation: { id: "inv-1", url: invitationUrl } },
    })
    const open = jest.spyOn(window, "open").mockReturnValue(null)
    const warning = jest.spyOn(toast, "warning")
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} initialConnections={[{
      id: "partner-pending", type, name: "", status: "pending",
    }]} />)

    fireEvent.click(screen.getByRole("button", { name: "Connect Account" }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith("/api/integrations/zavu/invitations", {
      siteId: "site-1",
      channelId: "partner-pending",
      connectionType,
      name: label,
    })
    expect(open).toHaveBeenCalledWith("about:blank", "_blank", expect.stringContaining("popup=yes"))
    expect(open).toHaveBeenCalledTimes(1)
    expect(warning).toHaveBeenCalledWith("Setup link is ready. Select Continue Setup to open authorization.")
    const continueSetup = screen.getByRole("link", { name: "Continue Setup" })
    expect(continueSetup).toHaveAttribute("href", invitationUrl)
    expect(continueSetup).toHaveAttribute("target", "_blank")
    expect(continueSetup).toHaveAttribute("rel", "noopener noreferrer")
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      channels: expect.objectContaining({ connections: [expect.objectContaining({
        id: "partner-pending", type, name: label, status: "pending",
        zavu_invitation_id: "inv-1", metadata: { invitation_url: invitationUrl },
      })] }),
    }))
    expect(screen.queryByText("Connected")).not.toBeInTheDocument()
  })

  it("reserves the setup tab during the click before awaiting invitation creation", async () => {
    let resolveInvitation!: (value: ApiResponse<unknown>) => void
    const post = jest.spyOn(apiClient, "post").mockImplementation(() => new Promise(resolve => {
      resolveInvitation = resolve
    }))
    const popup = { opener: window, closed: false, location: { replace: jest.fn() }, close: jest.fn() }
    const open = jest.spyOn(window, "open").mockReturnValue(popup as unknown as Window)
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} initialConnections={[{
      id: "wa-pending", type: "whatsapp", name: "WhatsApp", status: "pending",
    }]} />)

    fireEvent.click(screen.getByRole("button", { name: "Connect Account" }))
    expect(open).toHaveBeenCalledWith("about:blank", "_blank", expect.stringContaining("popup=yes"))
    expect(open.mock.invocationCallOrder[0]).toBeLessThan(post.mock.invocationCallOrder[0])
    expect(popup.opener).toBeNull()
    expect(popup.location.replace).not.toHaveBeenCalled()

    resolveInvitation({ success: true, data: { invitation: { id: "inv-1", url: "https://example.test/invite" } } })
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(popup.location.replace).toHaveBeenCalledWith("https://example.test/invite")
    expect(open).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("link", { name: "Continue Setup" })).toBeInTheDocument()
  })

  it.each([
    { success: false, error: { message: "Creation failed" } },
    { success: true, data: { invitation: { id: "inv-1" } } },
    { success: true, data: { invitation: { url: "https://example.test/invite" } } },
    { success: true, data: { invitation: { id: "inv-1", url: "javascript:alert(1)" } } },
  ])("closes the reserved tab when creation fails or returns an invalid link (%#)", async response => {
    jest.spyOn(apiClient, "post").mockResolvedValue(response)
    const popup = { opener: window, closed: false, location: { replace: jest.fn() }, close: jest.fn() }
    jest.spyOn(window, "open").mockReturnValue(popup as unknown as Window)
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} initialConnections={[{
      id: "wa-pending", type: "whatsapp", name: "WhatsApp", status: "pending",
    }]} />)
    fireEvent.click(screen.getByRole("button", { name: "Connect Account" }))
    await waitFor(() => expect(popup.close).toHaveBeenCalledTimes(1))
    expect(popup.location.replace).not.toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.queryByRole("link", { name: "Continue Setup" })).not.toBeInTheDocument()
    expect(screen.queryByText("Connected")).not.toBeInTheDocument()
  })

  it("uses the site-scoped invitation hook for manual status checks", async () => {
    render(<TestForm onSave={jest.fn()} initialConnections={[{
      id: "wa-pending", type: "whatsapp", name: "WhatsApp", status: "pending", zavu_invitation_id: "inv-1",
      metadata: { invitation_url: "https://example.test/invite" },
    }]} />)
    expect(invitationSync).toHaveBeenCalledWith(expect.objectContaining({ siteId: "site-1", enabled: true }))
    fireEvent.click(screen.getByRole("button", { name: "Check setup status" }))
    await waitFor(() => expect(checkStatus).toHaveBeenCalled())
    expect(screen.queryByText("Connected")).not.toBeInTheDocument()
  })

  it("does not offer Messenger invitations for unsupported Instagram onboarding", () => {
    render(<TestForm onSave={jest.fn()} initialConnections={[{
      id: "ig-pending", type: "instagram", name: "Instagram", status: "pending",
    }]} />)
    expect(screen.getByText("Partner invitation setup is not available for this channel.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Connect Account" })).not.toBeInTheDocument()
  })

  it("keeps a pending linked account unconnected when activation fails", async () => {
    jest.spyOn(apiClient, "post").mockResolvedValue({ success: false, status: 502 })
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} initialConnections={[{
      id: "ig-pending", type: "instagram", name: "Instagram", status: "pending", zavu_sender_id: "snd-1",
    }]} />)
    fireEvent.click(screen.getByRole("button", { name: "Activate channel" }))
    fireEvent.click(screen.getByRole("button", { name: "Confirm activation" }))
    await waitFor(() => expect(apiClient.post).toHaveBeenCalled())
    expect(screen.queryByText("Connected")).not.toBeInTheDocument()
    expect(JSON.parse(screen.getByTestId("connections").textContent || "[]")[0].status).toBe("pending")
    expect(onSave).not.toHaveBeenCalled()
  })

  it("adopts confirmed activation without resaving server-owned metadata", async () => {
    jest.spyOn(apiClient, "post").mockResolvedValue({ success: true, data: { status: "connected", activationPending: false } })
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} initialConnections={[{
      id: "ig-pending", type: "instagram", name: "Instagram", status: "pending", zavu_sender_id: "snd-1",
      metadata: { activation_pending: true },
    }]} />)
    fireEvent.click(screen.getByRole("button", { name: "Activate channel" }))
    fireEvent.click(screen.getByRole("button", { name: "Confirm activation" }))
    await waitFor(() => expect(screen.getByText("Connected")).toBeInTheDocument())
    expect(JSON.parse(screen.getByTestId("connections").textContent || "[]")[0]).toEqual(expect.objectContaining({
      status: "connected", metadata: { activation_pending: false, provider_channel_active: true },
    }))
    expect(screen.queryByRole("button", { name: "Verify activation" })).not.toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it("keeps manually disabled connections visible without restarting provider setup", () => {
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} initialConnections={[{
      id: "voice-1", type: "voice", name: "Paused Voice", status: "disabled", enabled: false,
      zavu_sender_id: "sender-existing", _license: { manually_disabled: true, order: 1 },
    }]} />)
    expect(screen.getByText("Inactive · manually disabled")).toBeInTheDocument()
    expect(screen.getByRole("switch", { name: "Activate Paused Voice" })).not.toBeChecked()
    expect(screen.queryByRole("button", { name: "Complete Voice setup" })).not.toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByTestId("connections")).toHaveTextContent("sender-existing")
  })

  it("adopts the backend connection snapshot without resaving stale form data", async () => {
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} />)

    fireEvent.click(screen.getByRole("button", { name: "Complete Voice setup" }))

    await waitFor(() => {
      expect(screen.getByTestId("connections")).toHaveTextContent("sender_new")
      expect(screen.getByTestId("connections")).toHaveTextContent(
        '"activation_pending":true'
      )
    })
    expect(onSave).not.toHaveBeenCalled()
  })

  it("shows assigned numbers for connected WhatsApp, Voice, and SMS cards", async () => {
    const getSpy = jest.spyOn(apiClient, "get").mockResolvedValue({
      success: true,
      data: { id: "sender-whatsapp", whatsapp: { displayPhoneNumber: "+14155550101" } },
    })
    const onSave = jest.fn()

    render(
      <TestForm
        onSave={onSave}
        initialConnections={[{
          id: "whatsapp-1",
          type: "whatsapp",
          name: "WhatsApp",
          status: "connected",
          zavu_sender_id: "sender-whatsapp",
        }, {
          id: "voice-1",
          type: "voice",
          name: "Voice / Audio Agent",
          status: "connected",
          metadata: { phone_number: "+14155550102" },
        }, {
          id: "sms-1",
          type: "sms",
          name: "SMS",
          status: "connected",
          metadata: { routing: { phone_number: "+14155550103" } },
        }]}
      />
    )

    expect(screen.getByText("+1 (415) 555-0102")).toBeInTheDocument()
    expect(screen.getByText("+1 (415) 555-0103")).toBeInTheDocument()
    expect(await screen.findByText("Call language")).toBeInTheDocument()
    expect(screen.getByText("Speaking voice")).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText("+1 (415) 555-0101")).toBeInTheDocument()
    })
    expect(getSpy).toHaveBeenCalledWith(
      "/api/integrations/zavu/senders/sender-whatsapp?siteId=site-1",
      { timeout: 10000 },
    )
    expect(onSave).not.toHaveBeenCalled()
  })

  it("keeps the channel connected without inventing a number when lookup fails", async () => {
    jest.spyOn(apiClient, "get").mockResolvedValue({ success: false, status: 503 })
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} initialConnections={[{
      id: "whatsapp-1", type: "whatsapp", name: "WhatsApp", status: "connected",
      zavu_sender_id: "sender-whatsapp",
    }]} />)

    await waitFor(() => expect(apiClient.get).toHaveBeenCalled())
    expect(screen.getByText("Connected")).toBeInTheDocument()
    expect(screen.getAllByText("WhatsApp")).toHaveLength(2)
    expect(onSave).not.toHaveBeenCalled()
  })

  it.each([
    { phoneNumber: "+14155550101" },
    { whatsapp: { displayPhoneNumber: "+14155550101" } },
    { whatsapp: { display_phone_number: "+14155550101" } },
  ])("shows a stored WhatsApp account number without a lookup (%#)", (connectedAccount) => {
    const get = jest.spyOn(apiClient, "get")
    render(<TestForm onSave={jest.fn()} initialConnections={[{
      id: "whatsapp-1", type: "whatsapp", name: "WhatsApp", status: "connected",
      zavu_sender_id: "sender-whatsapp", connected_account: connectedAccount,
    }]} />)
    expect(screen.getByText("+1 (415) 555-0101")).toBeInTheDocument()
    expect(screen.getByText("Connected")).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
  })

  it("refreshes the saved email domain without writing the channel array back", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    const email = { id: "email-1", type: "email", name: "Email", status: "pending", metadata: { domain_status: "verified" } }
    const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
      abortSignal: jest.fn().mockReturnThis(), maybeSingle: jest.fn(async () => ({ data: { channels: { connections: [email] } } })) }
    jest.mocked(createClient).mockReturnValueOnce({ from: () => query } as unknown as ReturnType<typeof createClient>)
    render(
      <TestForm
        onSave={onSave}
        initialConnections={[{
          id: "email-1",
          type: "email",
          name: "Email",
          status: "pending",
          metadata: { domain_status: "pending" },
        }]}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: "Reconcile email domain" }))

    await waitFor(() => expect(JSON.parse(screen.getByTestId("connections").textContent || "[]")).toEqual([expect.objectContaining(email)]))
    expect(query.eq).toHaveBeenCalledWith("site_id", "site-1")
    expect(onSave).not.toHaveBeenCalled()
  })

  it("reconciles a delayed update by stable id after connections reorder", () => {
    const reordered = [{
      id: "voice-1",
      type: "voice",
      metadata: { untouched: true },
    }, {
      id: "email-1",
      type: "email",
      metadata: { domain_status: "pending" },
    }]

    expect(reconcileSupportConnectionById(
      reordered,
      "email-1",
      { metadata: { domain_status: "verified" } },
    )).toEqual([reordered[0], expect.objectContaining({
      id: "email-1",
      metadata: { domain_status: "verified" },
    })])
    expect(reconcileSupportConnectionById(reordered, "deleted-email", {})).toBeNull()
  })
})
