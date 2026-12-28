import { WorkspaceArea } from "./navigation-areas"
import {
  Megaphone,
  CanvasLayers,
  Briefcase,
  Zap,
  Smartphone,
  BarChart,
  Home,
  Target,
  Tag,
  FileText,
  Printer,
  Folder,
  BookOpen,
  ClipboardList,
  Cpu,
  DatabaseIcon,
  DollarSign,
  ActivitySquare,
  CreditCard,
  Building,
  Users,
  User,
  MessageCircle,
  Search,
  Rocket,
  CheckSquare,
  Phone,
  Activity,
  Brain,
  TrendingUp,
  TrendingDown,
  PieChart,
  Globe,
  Store,
  Send,
  Ticket,
  ListOrdered,
  Repeat,
  CalendarDays,
  PenTool,
  ShoppingCart,
  QrCode,
  Receipt,
  Package,
  Boxes,
  EmptyShelf,
  ModifierGroups,
  FileVideo,
  Monitor,
  Inbox,
  CalendarCheck,
  Clock,
  Settings,
  MapPin,
  Calendar,
  Plug,
  Shield,
  Code,
  TableRows,
  Workflow,
  ThumbsUp,
  Key,
  Wallet,
  Bell,
  LayoutGrid,
  Sun,
  Moon,
  type LucideIcon,
} from "@/app/components/ui/icons"

export const AREA_ICON: Record<WorkspaceArea, LucideIcon> = {
  marketing: Megaphone,
  sales: Briefcase,
  operations: ActivitySquare,
  hr: Users,
  buying: ShoppingCart,
  automation: Zap,
  applications: Smartphone,
  finance: Building,
  reports: BarChart,
  settings: Settings,
}

export const NAV_ITEM_ICON: Record<string, LucideIcon> = {
  appsLauncher: LayoutGrid,
  businessOpen: Store,
  businessClosed: Store,
  themeLight: Sun,
  themeDark: Moon,
  theme: Sun,
  notifications: Bell,
    suppliers: Building,
    purchaseRequests: ClipboardList,
    procurementApprovals: CheckSquare,
    procurementTenders: FileText,
    procurementRules: ClipboardList,
    procurementSettings: Settings,
    purchasesOrders: ShoppingCart,
    bills: Receipt,
    transactions: CreditCard,
    purchasesSubscriptions: CalendarCheck,
    purchasesQuotes: Inbox,
    purchasesLibrary: FileVideo,
    salesHome: Home,
    aiWorkspace: Home,
    pos: Store,
    checkIn: QrCode,
    catalog: Package,
  priceLists: Tag,
  inventory: Boxes,
  inventoryMovements: Repeat,
  inventoryTransfers: ClipboardList,
  inventoryMinimums: EmptyShelf,
  printers: Printer,
  records: TableRows,
  orders: ListOrdered,
  orderLines: ClipboardList,
  modifierGroups: ModifierGroups,
  shipments: Send,
  promotions: Ticket,
  subscriptions: Repeat,
  reservations: CalendarDays,
  visits: PenTool,
  attendance: CalendarCheck,
  attendanceOpenShifts: Clock,
  attendanceCorrections: PenTool,
  attendanceSettings: Clock,
  humanResources: Folder,
  employee: User,
  personalClock: Clock,
  organizationChart: Users,
  recruitment: Users,
  hrJobs: Briefcase,
  hrApplications: ClipboardList,
  hrCandidates: User,
  hrInterviews: CalendarDays,
  hrOffers: FileText,
  contracts: FileText,
  payroll: Receipt,
  payrollAccountingSettings: BookOpen,
  campaigns: Target,
  adsConnectors: Megaphone,
  segments: Tag,
  content: FileVideo,
  teleprompter: Monitor,
  contentCreator: Printer,
  canvases: CanvasLayers,
  assets: Folder,
  context: BookOpen,
  agentsConfiguration: Cpu,
  applicationsDatabase: DatabaseIcon,
  applicationsRepositories: Code,
  applicationsSecrets: Key,
  sales: DollarSign,
  leads: Users,
  deals: Briefcase,
  quotations: FileText,
  salesContracts: PenTool,
  contractTemplates: ClipboardList,
  copywriting: PenTool,
  chat: MessageCircle,
  people: Search,
  controlCenter: Rocket,
  requirements: CheckSquare,
  channels: Phone,
  activities: Activity,
  skills: Brain,
  connectors: Plug,
  workflows: Workflow,
  reportPerformance: TrendingUp,
  reportOverview: PieChart,
  reportAnalytics: BarChart,
  reportTraffic: Globe,
  reportCosts: TrendingDown,
  reportSales: ActivitySquare,
  reportSocial: ThumbsUp,
  reportRecruitment: Users,
  financeReports: Building,
  accountsReceivable: Receipt,
  accountsPayable: Receipt,
  journalEntries: ClipboardList,
  chartOfAccounts: FileText,
  payments: Wallet,
  settingsGeneral: Settings,
  profile: User,
  company: Building,
  marketplace: Store,
  commerceSettings: ShoppingCart,
  settingsVisits: MapPin,
  team: Users,
  calendar: Calendar,
  social: ThumbsUp,
  integrations: Plug,
  billing: CreditCard,
  security: Shield,
}

export type ModulePattern = "mesh-1" | "mesh-2" | "mesh-3" | "mesh-4" | "mesh-5" | "mesh-6" | "mesh-7"

export type ModuleVariant = {
  /** Base icon / ring accent (solid HSL) */
  accent: string
  /** 
   * High contrast ink for icon strokes (darker/saturated in light mode,
   * brighter/clearer in dark mode) so icons pop against the gradient.
   */
  ink: string
  /** Primary tile fill gradient */
  gradient: string
  /** Soft orb wash for depth */
  wash: string
  /** Soft shadow tint matching accent */
  shadow: string
  pattern: ModulePattern
  animated: boolean
  /** Flagship tiles feel slightly elevated */
  elevated: boolean
  /** Orbs (x,y coords and scale) for mesh gradients */
  meshOrbs: {
    color1: string
    color2: string
    color3: string
    color4: string
  }
}

type AreaFamilyConfig = {
  centerHue: number
  defaultPattern: ModulePattern
}

export const AREA_FAMILY: Record<WorkspaceArea, AreaFamilyConfig> = {
  marketing: { centerHue: 355, defaultPattern: "mesh-1" },
  sales: { centerHue: 215, defaultPattern: "mesh-2" },
  operations: { centerHue: 175, defaultPattern: "mesh-3" },
  hr: { centerHue: 290, defaultPattern: "mesh-2" },
  buying: { centerHue: 38, defaultPattern: "mesh-4" },
  automation: { centerHue: 265, defaultPattern: "mesh-5" },
  applications: { centerHue: 230, defaultPattern: "mesh-6" },
  finance: { centerHue: 152, defaultPattern: "mesh-5" },
  reports: { centerHue: 75, defaultPattern: "mesh-7" },
  settings: { centerHue: 305, defaultPattern: "mesh-4" },
}

export const FLAGSHIP_MODULE_KEYS = new Set([
  "campaigns",
  "pos",
  "checkIn",
  "records",
  "orders",
  "purchasesOrders",
  "agentsConfiguration",
  "applicationsDatabase",
  "applicationsSecrets",
  "financeReports",
  "reportPerformance",
  "settingsGeneral",
])

/** Build a rich dual-stop gradient + wash for a hue family. */
function buildVariant(
  hue: number,
  hueB: number,
  angle: number,
  sat: number,
  light: number,
  pattern: ModulePattern,
  animated: boolean,
  elevated = false
): ModuleVariant {
  const accent = `hsl(${hue} ${sat}% ${light}%)`
  // Ink: push lightness far from the gradient mid-point for high contrast.
  // We use CSS variables to make the ink theme-aware (dark mode needs bright ink,
  // light mode needs deep dark ink).
  const isYellowOrLime = (hue > 40 && hue < 90)
  
  // In light mode: very dark, high saturation version of the hue
  // In dark mode: very bright, slightly desaturated version
  const ink = `hsl(${hue} ${Math.min(sat + 15, 100)}% calc(100% - (var(--is-dark, 1) * ${isYellowOrLime ? 20 : 15}% + (1 - var(--is-dark, 1)) * 75%)))`

  const mid = Math.min(light + 12, 72)
  
  // Generate 4 distinct orb colors for the mesh gradient based on the hue family
  const meshOrbs = {
    color1: `hsl(${hue} ${sat}% ${light}% / 0.6)`,
    color2: `hsl(${hueB} ${Math.max(sat - 10, 40)}% ${mid}% / 0.5)`,
    color3: `hsl(${(hue + 25) % 360} ${sat}% ${light}% / 0.4)`,
    color4: `hsl(${(hue - 15 + 360) % 360} ${Math.min(sat + 20, 100)}% ${mid}% / 0.3)`
  }
  
  return {
    accent,
    ink,
    gradient: `linear-gradient(${angle}deg, hsl(${hue} ${sat}% ${mid}% / 0.25) 0%, hsl(${hueB} ${Math.max(sat - 10, 40)}% ${light}% / 0.1) 55%, hsl(${hue} ${sat}% ${mid}% / 0.02) 100%)`,
    wash: `radial-gradient(circle at 30% 25%, hsl(${hue} ${sat}% ${mid}% / 0.35) 0%, transparent 55%), radial-gradient(circle at 80% 90%, hsl(${hueB} ${sat}% ${light}% / 0.25) 0%, transparent 50%)`,
    shadow: `hsl(${hue} ${sat}% ${light}% / 0.28)`,
    pattern,
    animated,
    elevated,
    meshOrbs
  }
}

/**
 * Curated per-module visuals. Same area = same hue family, but each key
 * gets a distinct angle / hue shift / pattern so tiles never look cloned.
 */
export const MODULE_VARIANTS: Record<string, ModuleVariant> = {
  // —— Marketing (coral → rose → magenta) ——
  campaigns: buildVariant(350, 12, 135, 85, 52, "mesh-1", true, true),
  segments: buildVariant(340, 320, 45, 72, 50, "mesh-2", false),
  promotions: buildVariant(8, 28, 200, 80, 54, "mesh-3", false),
  content: buildVariant(355, 330, 90, 68, 48, "mesh-4", false),
  contentCreator: buildVariant(328, 350, 160, 78, 50, "mesh-5", false),
  canvases: buildVariant(316, 346, 20, 60, 52, "mesh-5", false),
  assets: buildVariant(18, 350, 310, 70, 52, "mesh-6", false),

  // —— Sales (sky → azure → indigo) ——
  pos: buildVariant(210, 230, 135, 88, 50, "mesh-7", true, true),
  catalog: buildVariant(200, 185, 45, 70, 48, "mesh-1", false),
  priceLists: buildVariant(222, 245, 200, 75, 54, "mesh-2", false),
  subscriptions: buildVariant(195, 215, 90, 72, 46, "mesh-3", false),
  sales: buildVariant(215, 200, 160, 80, 48, "mesh-4", false),
  leads: buildVariant(230, 210, 310, 78, 52, "mesh-5", false),
  deals: buildVariant(205, 225, 50, 82, 46, "mesh-6", false),
  quotations: buildVariant(218, 200, 120, 68, 50, "mesh-7", false),
  people: buildVariant(240, 220, 220, 65, 54, "mesh-1", false),

  // —— Operations (teal → cyan → seafoam) ——
  chat: buildVariant(185, 200, 45, 72, 44, "mesh-2", false),
  records: buildVariant(180, 195, 135, 75, 45, "mesh-1", true, true),
  orders: buildVariant(172, 190, 135, 82, 42, "mesh-3", true, true),
  orderLines: buildVariant(176, 188, 155, 78, 44, "mesh-2", true, true),
  modifierGroups: buildVariant(182, 165, 90, 76, 46, "mesh-4", false),
  shipments: buildVariant(190, 170, 200, 75, 46, "mesh-4", false),
  controlCenter: buildVariant(165, 150, 90, 70, 44, "mesh-5", false),
  reservations: buildVariant(178, 195, 310, 68, 48, "mesh-6", false),
  visits: buildVariant(170, 185, 150, 74, 46, "mesh-1", false),
  checkIn: buildVariant(175, 190, 135, 80, 46, "mesh-2", true, true),
  inventory: buildVariant(160, 175, 160, 65, 42, "mesh-7", false),
  printers: buildVariant(168, 155, 210, 70, 44, "mesh-3", false),

  // —— Buying (amber → gold → soft orange) ——
  purchasesOrders: buildVariant(34, 45, 135, 90, 48, "mesh-1", true, true),
  bills: buildVariant(30, 48, 160, 88, 46, "mesh-5", true, false),
  transactions: buildVariant(15, 25, 120, 85, 45, "mesh-2", true, false),
  purchasesSubscriptions: buildVariant(42, 28, 45, 78, 50, "mesh-2", false),
  purchasesQuotes: buildVariant(28, 40, 200, 82, 52, "mesh-3", false),
  purchasesLibrary: buildVariant(38, 20, 90, 70, 46, "mesh-4", false),

  // —— Automation (violet → periwinkle) ——
  context: buildVariant(255, 270, 45, 65, 54, "mesh-5", false),
  agentsConfiguration: buildVariant(268, 285, 135, 78, 56, "mesh-6", true, true),
  requirements: buildVariant(275, 255, 200, 70, 52, "mesh-7", false),
  channels: buildVariant(248, 265, 90, 68, 54, "mesh-1", false),
  activities: buildVariant(260, 245, 310, 72, 50, "mesh-2", false),
  skills: buildVariant(280, 265, 160, 75, 56, "mesh-3", false),
  connectors: buildVariant(195, 180, 150, 75, 56, "mesh-3", false),
  workflows: buildVariant(262, 248, 120, 80, 52, "mesh-4", true, true),

  // —— Applications (slate → indigo, lower chroma) ——
  applicationsDatabase: buildVariant(225, 245, 135, 58, 48, "mesh-4", true, true),
  applicationsRepositories: buildVariant(235, 220, 45, 48, 50, "mesh-5", false),
  applicationsSecrets: buildVariant(240, 230, 290, 52, 45, "mesh-1", false),

  // —— Finance (emerald → sage) ——
  financeReports: buildVariant(152, 168, 135, 72, 40, "mesh-5", true, true),
  accountsReceivable: buildVariant(150, 170, 90, 72, 44, "mesh-4", false),
  accountsPayable: buildVariant(38, 24, 90, 88, 52, "mesh-4", false),
  journalEntries: buildVariant(145, 160, 45, 65, 42, "mesh-3", false),
  chartOfAccounts: buildVariant(160, 140, 200, 68, 44, "mesh-6", false),
  payments: buildVariant(155, 145, 180, 70, 45, "mesh-2", false),

  // —— Reports (chartreuse → brand lime) ——
  reportPerformance: buildVariant(72, 88, 135, 95, 42, "mesh-6", true, true),
  reportOverview: buildVariant(78, 65, 45, 80, 40, "mesh-7", false),
  reportAnalytics: buildVariant(68, 90, 200, 85, 38, "mesh-1", false),
  reportTraffic: buildVariant(85, 70, 90, 75, 40, "mesh-2", false),
  reportCosts: buildVariant(55, 75, 310, 88, 42, "mesh-3", false),
  reportSales: buildVariant(80, 95, 160, 82, 40, "mesh-4", false),
  reportSocial: buildVariant(75, 85, 135, 80, 42, "mesh-5", false),
  reportRecruitment: buildVariant(82, 68, 120, 85, 40, "mesh-6", false),

  // —— Settings (Magenta → Fuchsia → Pink) ——
  settingsGeneral: buildVariant(310, 295, 135, 75, 52, "mesh-4", true, true),
  company: buildVariant(295, 285, 45, 68, 48, "mesh-5", false),
  marketplace: buildVariant(320, 305, 200, 80, 54, "mesh-6", false),
  commerceSettings: buildVariant(302, 282, 175, 75, 50, "mesh-5", false),
  settingsVisits: buildVariant(290, 310, 90, 72, 46, "mesh-7", false),
  team: buildVariant(315, 300, 310, 85, 56, "mesh-1", false),
  calendar: buildVariant(305, 290, 160, 70, 50, "mesh-2", false),
  social: buildVariant(298, 315, 50, 78, 52, "mesh-3", false),
  integrations: buildVariant(318, 305, 120, 82, 55, "mesh-4", false),
  billing: buildVariant(288, 298, 220, 65, 45, "mesh-5", false),
  security: buildVariant(312, 325, 180, 88, 58, "mesh-6", false),
}

function hashString(str: string) {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  return Math.abs(hash)
}

/** Fallback for any key not curated yet — still in-family and distinct. */
function deriveVariant(area: WorkspaceArea, itemKey: string): ModuleVariant {
  const family = AREA_FAMILY[area]
  const hash = hashString(itemKey)
  const hueShift = (hash % 41) - 20
  const hue = (family.centerHue + hueShift + 360) % 360
  const hueB = (hue + 18 + (hash % 20)) % 360
  const angle = 40 + (hash % 5) * 55
  let sat = 68 + (hash % 18)
  let light = 46 + (hash % 12)
  if (area === "applications") sat = 45 + (hash % 16)
  if (area === "settings") {
    sat = 75 + (hash % 15)
    light = 50 + (hash % 8)
  }
  if (area === "finance") {
    sat = 70 + (hash % 14)
    light = 40 + (hash % 8)
  }
  if (area === "reports") {
    sat = 82 + (hash % 16)
    light = 38 + (hash % 10)
  }
  const elevated = FLAGSHIP_MODULE_KEYS.has(itemKey)
  return buildVariant(
    hue,
    hueB,
    angle,
    sat,
    light,
    elevated ? family.defaultPattern : `mesh-${(hash % 7) + 1}` as ModulePattern,
    elevated,
    elevated
  )
}

export function getModuleVisual(area: WorkspaceArea, itemKey: string): ModuleVariant {
  const visualKey = itemKey === "aiWorkspace" ? "salesHome" : itemKey
  return MODULE_VARIANTS[visualKey] ?? deriveVariant(area, visualKey)
}

export function getAreaFamilyAccent(area: WorkspaceArea): string {
  const family = AREA_FAMILY[area]
  if (area === "reports") return "hsl(72 95% 40%)"
  if (area === "finance") return "hsl(152 72% 38%)"
  if (area === "applications") return "hsl(230 52% 50%)"
  if (area === "settings") return "hsl(305 78% 52%)"
  return `hsl(${family.centerHue} 78% 50%)`
}
