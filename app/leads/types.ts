import { Company } from "@/app/companies/types"
import type { CallConsentFields } from "./call-consent-schema"

export interface AttributionData {
  user_id: string
  user_name: string
  date: string
  final_amount?: number
  is_market_fit_influenced: boolean
  notes?: string
}

export interface Lead extends Partial<CallConsentFields> {
  id: string
  site_id?: string
  raw_origin?: string | null
  buyer_user_id?: string | null
  default_price_list_id?: string | null
  name: string
  email: string
  personal_email: string | null
  phone: string | null
  company_id: string | null
  company: {
    name?: string
    website?: string
    industry?: string
    size?: string
    annual_revenue?: string
    founded?: string
    description?: string
    address?: {
      street?: string
      city?: string
      state?: string
      zipcode?: string
      country?: string
      [key: string]: string | undefined
    }
    [key: string]: any
  } | null
  companies?: {
    name: string
  } | null
  position: string | null
  segment_id: string | null
  campaign_id: string | null
  status: "new" | "contacted" | "qualified" | "cold" | "converted" | "lost" | "not_qualified"
  created_at: string
  updated_at: string
  last_contact: string | null
  origin: string | null
  birthday: string | null
  language: string | null
  social_networks: {
    linkedin?: string | null
    twitter?: string | null
    facebook?: string | null
    instagram?: string | null
    tiktok?: string | null
    youtube?: string | null
    whatsapp?: string | null
    pinterest?: string | null
    threads?: string | null
    [key: string]: string | null | undefined
  } | null
  address: {
    street?: string
    city?: string
    state?: string
    zipcode?: string
    country?: string
    [key: string]: string | undefined
  } | null
  notes: string | null
  attribution?: AttributionData | null
  assignee_id?: string | null
}

export interface LeadFilters {
  status: string[]
  segments: string[]
  origin: string[]
  journeyStages: string[]
}

export interface Segment {
  id: string
  name: string
}

export interface JourneyEvent {
  id: string
  title: string
  description: string
  date: string
  status: "completed" | "in_progress" | "pending" | "failed"
  type: "website_visit" | "demo" | "meeting" | "email" | "call" | "quote" | "contract" | "payment" | "referral" | "feedback" | "trial" | "onboarding" | "refund" | "ticket" | "kyc" | "training" | "consultation" | "follow_up" | "survey" | "review" | "support" | "billing" | "documentation" | "integration"
  stage: "awareness" | "consideration" | "decision" | "purchase" | "retention" | "referral"
  amount?: number
}

// Helper type for events with amount
export interface JourneyEventWithAmount extends JourneyEvent {
  amount: number
}

// Helper for typeguard
export function hasAmount(event: JourneyEvent): event is JourneyEventWithAmount {
  return 'amount' in event && typeof event.amount === 'number';
}

// Task collection for customer journey - replacing the mock journey events
export interface Task {
  id: string
  serial_id: string
  lead_id?: string | null
  deal_id?: string | null
  title: string
  description: string
  created_at: string
  scheduled_date: string
  completed_date?: string
  status: "completed" | "in_progress" | "pending" | "failed"
  type: "website_visit" | "demo" | "meeting" | "email" | "call" | "quote" | "contract" | "payment" | "referral" | "feedback" | "trial" | "onboarding" | "refund" | "ticket" | "kyc" | "training" | "consultation" | "follow_up" | "survey" | "review" | "support" | "billing" | "documentation" | "integration"
  stage: "awareness" | "consideration" | "decision" | "purchase" | "retention" | "referral"
  amount?: number
  assignee?: string
  notes?: string
  priority: number
  address?: any
}

export interface TaskFilters {
  status: string[]
  type: string[]
  stage: string[]
  date_range?: {
    start: string
    end: string
  }
}

export const TASK_TYPES = [
  { id: "website_visit", name: "Website Visit", icon: "Eye", emoji: "🌐" },
  { id: "demo", name: "Product Demo", icon: "PlayCircle", emoji: "🎮" },
  { id: "meeting", name: "Meeting", icon: "Users", emoji: "👥" },
  { id: "email", name: "Email", icon: "Mail", emoji: "📧" },
  { id: "call", name: "Call", icon: "Phone", emoji: "📞" },
  { id: "quote", name: "Quote", icon: "FileText", emoji: "💰" },
  { id: "contract", name: "Contract", icon: "FileText", emoji: "📝" },
  { id: "payment", name: "Payment", icon: "Tag", emoji: "💳" },
  { id: "referral", name: "Referral", icon: "User", emoji: "🤝" },
  { id: "feedback", name: "Feedback", icon: "MessageSquare", emoji: "💭" },
  { id: "trial", name: "Trial", icon: "PlayCircle", emoji: "🔬" },
  { id: "onboarding", name: "Onboarding", icon: "BookOpen", emoji: "🚀" },
  { id: "refund", name: "Refund", icon: "RotateCcw", emoji: "💸" },
  { id: "ticket", name: "Support Ticket", icon: "HelpCircle", emoji: "🎫" },
  { id: "kyc", name: "KYC/Verification", icon: "Shield", emoji: "🔐" },
  { id: "training", name: "Training", icon: "GraduationCap", emoji: "🎓" },
  { id: "consultation", name: "Consultation", icon: "UserCheck", emoji: "👨‍💼" },
  { id: "follow_up", name: "Follow Up", icon: "Clock", emoji: "🔄" },
  { id: "survey", name: "Survey", icon: "FileQuestion", emoji: "📊" },
  { id: "review", name: "Review", icon: "Star", emoji: "⭐" },
  { id: "support", name: "Support", icon: "Headphones", emoji: "🆘" },
  { id: "billing", name: "Billing", icon: "CreditCard", emoji: "🧾" },
  { id: "documentation", name: "Documentation", icon: "FileText", emoji: "📚" },
  { id: "integration", name: "Integration", icon: "Zap", emoji: "🔗" }
]

export const JOURNEY_STAGES = [
  { id: "awareness", label: "Awareness" },
  { id: "consideration", label: "Consideration" },
  { id: "decision", label: "Decision" },
  { id: "purchase", label: "Purchase" },
  { id: "retention", label: "Retention" },
  { id: "referral", label: "Referral" }
]

export const TASK_STATUSES = [
  { id: 'pending', name: 'Pending' },
  { id: 'in_progress', name: 'In Progress' },
  { id: 'completed', name: 'Completed' },
  { id: 'failed', name: 'Failed' }
]

export const STATUS_STYLES = {
  new: "bg-blue-100 text-blue-800 hover:bg-blue-200 border border-blue-200",
  contacted: "bg-yellow-100 text-yellow-800 hover:bg-yellow-200 border border-yellow-200",
  qualified: "bg-indigo-100 text-indigo-800 hover:bg-indigo-200 border border-indigo-200",
  cold: "bg-slate-100 text-slate-800 hover:bg-slate-200 border border-slate-200",
  converted: "bg-green-100 text-green-800 hover:bg-green-200 border border-green-200",
  lost: "bg-gray-100 text-gray-800 hover:bg-gray-200 border border-gray-200",
  not_qualified: "bg-orange-100 text-orange-800 hover:bg-orange-200 border border-orange-200"
}

export const LEAD_STATUSES = [
  { id: 'new', name: 'New' },
  { id: 'contacted', name: 'Contacted' },
  { id: 'qualified', name: 'Qualified' },
  { id: 'cold', name: 'Cold' },
  { id: 'converted', name: 'Converted' },
  { id: 'lost', name: 'Lost' },
  { id: 'not_qualified', name: 'Not Qualified' }
]

// Nuevo tipo para Lead con Company expandida
export interface LeadWithCompany extends Omit<Lead, 'company'> {
  company_data: Company | null
} 