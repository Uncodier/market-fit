"use client"

import type {
  Location,
  SwotAnalysis,
  TeamMember,
  MarketingChannel,
  SocialMedia,
  MarketingBudget,
} from "@/lib/types/database.types"
import type { BillingData } from "../services/billing-types"
import type { OnboardingProgress } from "../lib/onboarding-completion"
import type { BrandVisualReferences } from "@/lib/branding/visual-references"
import type { BrandUsageExamples } from "@/lib/branding/style-usage"

export interface Site {
  id: string
  name: string
  url: string | null
  description: string | null
  logo_url: string | null
  user_id: string
  created_at: string
  updated_at: string
  resource_urls: ResourceUrl[] | null
  tracking?: {
    track_visitors: boolean;
    track_actions: boolean;
    record_screen: boolean;
    privacy?: {
      cookie_consent?: boolean;
    };
    enable_chat: boolean;
    chat_accent_color?: string;
    allow_anonymous_messages?: boolean;
    chat_position?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
    welcome_message?: string;
    chat_title?: string;
    analytics_provider?: string;
    analytics_id?: string;
    tracking_code?: string;
  }
  /** A failed financial read is not evidence of a missing billing record. */
  billing_read_status?: 'loaded' | 'missing' | 'unavailable'
  billing?: BillingData & {
    addons_count?: number
    masked_card_number?: string
    card_name?: string
    card_expiry?: string
    stripe_customer_id?: string
    stripe_payment_method_id?: string
    card_address?: string
    card_city?: string
    card_postal_code?: string
    card_country?: string
    tax_id?: string
    billing_address?: string
    billing_city?: string
    billing_postal_code?: string
    billing_country?: string
    auto_renew: boolean
    credits_available?: number
    credits_used?: number
    account_balance?: number
  }
  // New settings data
  settings?: SiteSettings
  /** Only set after a completed full settings read for the active selection. */
  settings_read_status?: 'loaded' | 'missing'
  /** Display only; never save a stale task map through a general settings edit. */
  onboardingProgress?: OnboardingProgress
}

export function hasSettledSiteSettings(site: Site | null | undefined): boolean {
  return site?.settings_read_status === 'loaded' || site?.settings_read_status === 'missing'
}

export type UpdateSiteOptions = {
  /** Defer resync when this site write is immediately followed by a settings write. */
  syncVoiceAgent?: boolean
}

export interface RoundRobinCalendar {
  id: string
  name: string
  slug: string
  member_ids: string[] // user IDs
  description?: string
  location?: string
  duration: number
  buffer: number
  created_at: string
}

type ActivityStatus = "active" | "inactive" | "default" | { status: "active" | "inactive" | "default" }

export interface SiteSettings {
  id?: string
  site_id?: string
  about?: string | null
  company_size?: string | null
  legal_name?: string | null
  week_start?: number
  industry?: string | null
  products?: Product[] | null
  services?: Service[] | null
  swot?: SwotAnalysis | null
  locations?: Location[] | null
  business_hours?: BusinessHours[] | null
  marketing_budget?: MarketingBudget | null
  marketing_channels?: MarketingChannel[] | null
  social_media?: SocialMedia[] | null
  team_members?: TeamMember[] | null
  team_roles?: { name: string; permissions: string[]; description?: string }[] | null
  org_structure?: Record<string, any> | null
  currency?: string
  default_locale?: "en" | "es" | "fr" | "de" | "ja"
  created_at?: string
  updated_at?: string
  competitors?: CompetitorUrl[] | null
  focus_mode?: number
  business_model?: {
    b2b?: boolean
    b2c?: boolean
    b2b2c?: boolean
  } | null
  goals?: {
    quarterly?: string
    yearly?: string
    fiveYear?: string
    tenYear?: string
  } | null
  channels?: {
    email?: {
      enabled: boolean
      email: string
      password: string
      aliases?: string
      incomingServer?: string
      incomingPort?: string
      outgoingServer?: string
      outgoingPort?: string
      status?: "not_configured" | "password_required" | "pending_sync" | "synced"
    }
    whatsapp?: {
      enabled?: boolean
      setupType?: "use_own_account"
      country?: string
      region?: string
      number?: string
      existingNumber?: string
      setupRequested?: boolean
      apiToken?: string
      account_sid?: string
      messaging_service_sid?: string
      status?: "not_configured" | "pending" | "active"
    }
    agent_email?: {
      id?: string
      inbox_id?: string
      domain?: "makinari.email" | "custom"
      customDomain?: string
      username?: string
      displayName?: string
      setupRequested?: boolean
      status?: "not_configured" | "pending" | "active" | "waiting_for_verification"
      domain_id?: string
      dns_records?: Array<{
        name: string
        type: string
        value: string
        priority?: number
      }>
      domain_status?: string
      error_message?: string
      created_at?: string
      data?: {
        id?: string
        inbox_id?: string
        domain?: "makinari.email" | "custom"
        customDomain?: string
        username?: string
        displayName?: string
        domain_id?: string
        dns_records?: Array<{
          name: string
          type: string
          value: string
          priority?: number
        }>
        domain_status?: string
        error_message?: string
      }
    }
    agent_whatsapp?: {
      country?: string
      region?: string
      setupRequested?: boolean
      status?: "not_configured" | "pending" | "active"
    }
    connections?: Array<{
      id?: string
      type?: "whatsapp" | "messenger" | "sms" | "email" | "telegram" | "instagram" | "voice" | ""
      name?: string
      status: "pending" | "in_progress" | "connected" | "active" | "synced" | "disabled" | "license_suspended" | "failed" | "expired" | "cancelled" | "disconnected" | "not_configured"
      enabled?: boolean
      license_suspended?: boolean
      _license?: Record<string, unknown> & { manually_disabled?: boolean }
      zavu_sender_id?: string
      zavu_invitation_id?: string
      connected_account?: any
      metadata?: any
      created_at?: string
      updated_at?: string
    }>
    website?: {
      enabled?: boolean
      track_visitors?: boolean
      track_actions?: boolean
      record_screen?: boolean
      show_cookie_consent?: boolean
      enable_chat?: boolean
      chat_accent_color?: string
      chat_launcher_mask?: string
      allow_anonymous_messages?: boolean
      chat_position?: "bottom-right" | "bottom-left" | "top-right" | "top-left"
      welcome_message?: string
      chat_title?: string
      analytics_provider?: string
      analytics_id?: string
      tracking_code?: string
    }
  } | null
  calendars?: RoundRobinCalendar[] | null
  commerce?: {
    stripe_account_id?: string | null
    currency?: string
    shipping_methods?: Array<{ name?: string; cost?: number }>
  } | null
  shop?: {
    hero_title?: string
    hero_subtitle?: string
    hero_cta_label?: string
    hero_cta_destination_type?: 'scroll' | 'category' | 'item' | 'url'
    hero_cta_destination_value?: string
    hero_order_bar?: boolean
    hero_image_url?: string
    free_shipping_threshold?: number | null
    shipping_cost?: number | null
    delivery_time_min?: number | null
    delivery_time_max?: number | null
    return_policy_summary?: string
    trust_badges?: Array<{
      title: string
      subtitle: string
      icon: string
    }>
    payment_methods?: Array<'card' | 'cash_on_pickup' | 'bank_transfer'>
    bank_account_name?: string
    bank_name?: string
    bank_routing_number?: string
    bank_account_number?: string
    default_delivery_options?: Array<'pickup' | 'ship' | 'none' | 'dine_in'>
    self_service_fulfillment_options?: Array<'pickup' | 'dine_in'>
    bank_transfer?: {
      bank_name?: string
      account_holder?: string
      account_number?: string
      routing_number?: string
      instructions?: string
    }
  } | null
  printers?: {
    devices?: Array<{
      id: string
      name: string
      transport: "usb" | "bluetooth" | "system"
      paperWidthMm: 58 | 80
      copies: number
      enabled?: boolean
      modules: { pos: boolean; orders: boolean; inventory: boolean; shipments?: boolean }
      autoPrint: {
        posReceipt: boolean
        kitchenTicket: boolean
        orderDelta: boolean
        inventoryLabel: boolean
        shipmentPackingSlip?: boolean
      }
      station?: {
        workstationId: string
        workstationName: string
        hardwareName?: string
        bluetoothDeviceId?: string
        usbVendorId?: number
        usbProductId?: number
        usbKind?: "serial" | "webusb"
        usbSerialNumber?: string
        boundAt?: string
      }
    }>
  } | null
  branding?: {
    visual_references?: BrandVisualReferences
    usage_examples?: BrandUsageExamples
    brand_essence?: string
    brand_personality?: string
    brand_benefits?: string
    brand_attributes?: string
    brand_values?: string
    brand_promise?: string
    primary_color?: string
    secondary_color?: string
    accent_color?: string
    success_color?: string
    warning_color?: string
    error_color?: string
    background_color?: string
    surface_color?: string
    primary_font?: string
    secondary_font?: string
    font_size_scale?: "small" | "medium" | "large"
    communication_style?: "formal" | "casual" | "friendly" | "professional" | "playful"
    personality_traits?: string[]
    forbidden_words?: string[]
    preferred_phrases?: string[]
    logo_variations?: Array<{
      name: string
      url?: string
      usage?: string
    }>
    do_list?: string[]
    dont_list?: string[]
    emotions_to_evoke?: string[]
    brand_archetype?: "innocent" | "sage" | "explorer" | "outlaw" | "magician" | "hero" | "lover" | "jester" | "everyman" | "caregiver" | "ruler" | "creator"
  } | null
  customer_journey?: {
    awareness?: {
      metrics?: string[]
      actions?: string[]
      tactics?: string[]
    }
    consideration?: {
      metrics?: string[]
      actions?: string[]
      tactics?: string[]
    }
    decision?: {
      metrics?: string[]
      actions?: string[]
      tactics?: string[]
    }
    purchase?: {
      metrics?: string[]
      actions?: string[]
      tactics?: string[]
    }
    retention?: {
      metrics?: string[]
      actions?: string[]
      tactics?: string[]
    }
    referral?: {
      metrics?: string[]
      actions?: string[]
      tactics?: string[]
    }
  } | null
  activities?: {
    daily_resume_and_stand_up?: Partial<import("@/app/components/settings/daily-standup-settings").DailyStandupSettings> | ActivityStatus
    conversation_automation_snooze?: Partial<import("@/lib/chat/automation-snooze-policy").SiteAutomationSnooze>
    local_lead_generation?: ActivityStatus
    icp_lead_generation?: Partial<import("@/app/components/settings/icp-lead-generation-settings").IcpLeadGenerationSettings> | ActivityStatus
    leads_initial_cold_outreach?: Partial<import("@/lib/outreach-settings").OutreachSettings> | ActivityStatus
    leads_follow_up?: Partial<import("@/lib/outreach-settings").OutreachSettings> | ActivityStatus
    invoices_due?: Partial<import("@/lib/outreach-settings").OutreachSettings> | ActivityStatus
    email_sync?: ActivityStatus
    assign_leads_to_team?: ActivityStatus
    notify_team_on_inbound_conversations?: ActivityStatus
    supervise_conversations?: ActivityStatus
    [key: string]: unknown
  } | null
  // allowed_domains is handled in a separate table, not in settings
  // allowed_domains?: Array<{
  //   id?: string
  //   domain: string
  //   site_id?: string
  // }> | null
}

export interface ResourceUrl {
  key: string
  url: string
}

export interface BusinessHours {
  name: string
  timezone: string
  respectHolidays?: boolean
  force_closed?: boolean
  force_open_until?: string | null
  days: {
    monday: { enabled: boolean; start?: string; end?: string }
    tuesday: { enabled: boolean; start?: string; end?: string }
    wednesday: { enabled: boolean; start?: string; end?: string }
    thursday: { enabled: boolean; start?: string; end?: string }
    friday: { enabled: boolean; start?: string; end?: string }
    saturday: { enabled: boolean; start?: string; end?: string }
    sunday: { enabled: boolean; start?: string; end?: string }
  }
}

export interface CompetitorUrl {
  url: string
  name?: string
}

export interface Product {
  name: string
  description?: string
  cost?: number
  lowest_sale_price?: number
  target_sale_price?: number
}

export interface Service {
  name: string
  description?: string
  cost?: number
  lowest_sale_price?: number
  target_sale_price?: number
}

/** A same-tab read target only. This never authorizes a request or a mutation. */
export type WorkspaceRequestScope = { actorId: string; siteId: string }

export interface SiteContextType {
  sites: Site[]
  sitesLoaded?: boolean
  currentSite: Site | null
  requestScope?: WorkspaceRequestScope | null
  workspaceAccessLost?: boolean
  isLoading: boolean
  error: Error | null
  setCurrentSite: (site: Site) => void
  updateSite: (site: Site, options?: UpdateSiteOptions) => Promise<void>
  selectCreatedSite: (siteId: string) => Promise<void>
  createSite: (site: Omit<Site, 'id' | 'created_at' | 'updated_at'>) => Promise<Site>
  deleteSite: (id: string) => Promise<void>
  refreshSites: (options?: import("./site-refresh-policy").SiteRefreshOptions) => Promise<void>
  refreshSiteBilling: (siteId: string) => Promise<void>
  ownershipTransferred: (siteId: string, formerOwnerId: string, newOwnerId: string) => void
  updateSettings: (siteId: string, settings: Partial<SiteSettings>) => Promise<void>
  getSettings: (siteId: string) => Promise<SiteSettings | null>
  updateBilling: (siteId: string, billingData: Partial<BillingData>) => Promise<{ success: boolean; error?: string }>
  getBillingInfo: (siteId: string) => Promise<any>
  purchaseCredits: (siteId: string, amount: number) => Promise<{ success: boolean; error?: string }>
}
