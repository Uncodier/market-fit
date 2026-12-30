import type { WorkspaceArea } from "./navigation-areas"
import { FULL_SIZE_MODULE_IMAGE_KEYS } from "./module-icon-catalog"
export { FULL_SIZE_MODULE_IMAGE_KEYS, getModuleImageUrl } from "./module-icon-catalog"
import { getRealisticModuleImagePrompt } from "./module-image-realistic"

/** Short object noun so the model is not literal with screen names like "leads". */
export const MODULE_IMAGE_HINTS: Record<string, string> = {
  appsLauncher: "App Store symbol",
  businessOpen: "open storefront",
  businessClosed: "closed storefront",
  themeLight: "sun",
  themeDark: "crescent moon",
  theme: "sun moon emblem",
  notifications: "notification bell",
  campaigns: "target",
  adsConnectors: "handheld advertising megaphone",
  segments: "audience tags",
  promotions: "coupon",
  content: "play button",
  teleprompter: "studio teleprompter",
  contentCreator: "classic printer",
  canvases: "layered composition cards with timeline clips and a playhead",
  assets: "image folder",

  salesHome: "house",
  pos: "cash register",
  catalog: "product shelf",
  priceLists: "price tag",
  subscriptions: "ID card",
  sales: "coins",
  leads: "user avatar",
  deals: "briefcase",
  quotations: "stack of papers",
  salesContracts: "commercial agreement",
  contractTemplates: "fanned template stack",
  copywriting: "fountain pen nib",
  people: "magnifying glass",

  chat: "chat bubble",
  records: "spreadsheet sheet",
  orders: "clipboard",
  orderLines: "digital numbers",
  modifierGroups: "grouped option cards",
  shipments: "parcel",
  controlCenter: "check mark",
  reservations: "calendar",
  visits: "visitor ID badge",
  attendance: "employee ID badge",
  attendanceOpenShifts: "shift calendar",
  attendanceCorrections: "marked timecard",
  attendanceSettings: "punch clock",
  organizationChart: "employee team portrait",
  recruitment: "candidate search lens",
  hrJobs: "crystal briefcase",
  hrApplications: "application clipboard",
  hrCandidates: "portrait cards",
  hrInterviews: "interview calendar",
  hrOffers: "sealed offer letter",
  contracts: "signed employment agreement",
  employee: "employee profile card",
  payroll: "pay statement",
  payrollAccountingSettings: "accounting ledger",
  humanResources: "personnel folder",
  personalClock: "blue wristwatch",
  checkIn: "signature",
  inventory: "crates",
  inventoryMovements: "rotary stock-card file",
  inventoryTransfers: "loaded hand truck",
  inventoryMinimums: "empty retail shelf",
  printers: "thermal printer",

  suppliers: "supplier building",
  purchaseRequests: "request clipboard",
  procurementApprovals: "approval stamp",
  procurementTenders: "sealed envelope",
  procurementRules: "rule book",
  bills: "invoice",
  transactions: "payment card",
  purchasesOrders: "shopping cart",
  purchasesSubscriptions: "renewal calendar",
  purchasesQuotes: "inbox tray",
  purchasesLibrary: "single blown-glass musical note",

  aiWorkspace: "house",
  context: "book",
  agentsConfiguration: "robot",
  requirements: "checklist",
  channels: "classic telephone",
  activities: "AI sparkle",
  skills: "brain",
  connectors: "modular connector pair",
  workflows: "lightning bolt",

  applicationsDatabase: "database",
  applicationsRepositories: "code folder",
  applicationsSecrets: "key",

  financeReports: "stack of books",
  accountsReceivable: "invoice receipt",
  accountsPayable: "invoice receipt",
  journalEntries: "ledger",
  chartOfAccounts: "ledger book",
  payments: "wallet",

  reportPerformance: "speedometer gauge",
  reportOverview: "pie chart",
  reportAnalytics: "bar chart",
  reportTraffic: "globe",
  reportCosts: "cost chart",
  reportSales: "sales chart",
  reportSocial: "heart",
  reportRecruitment: "hiring chart",

  procurementSettings: "procurement gear",
  settingsGeneral: "gear",
  profile: "user avatar",
  company: "building",
  marketplace: "storefront",
  commerceSettings: "shopping bag sliders",
  settingsVisits: "location pin",
  team: "large avatar group",
  calendar: "calendar",
  social: "heart",
  integrations: "plug",
  billing: "credit card",
  security: "shield",
}

const CONTAINER_FREE_MODULE_IMAGE_KEYS = new Set([
  "settingsGeneral",
  "channels",
  "printers",
])

const ALTERNATIVE_MODULE_IMAGE_KEYS = new Set([
  "salesHome",
  "purchasesSubscriptions",
  "payments",
  "integrations",
  "company",
  "purchasesOrders",
  "context",
  "marketplace",
  "reportAnalytics",
  "reportCosts",
  "controlCenter",
])

const SECOND_GENERATION_PASS_MODULE_IMAGE_KEYS = new Set([
  "salesHome",
  "marketplace",
  "company",
  "printers",
  "channels",
  "payments",
  "financeReports",
  "reportAnalytics",
  "reportCosts",
  "controlCenter",
])

const FRONTAL_STUDIO_PALETTES: Partial<Record<string, string>> = {
  payroll: "emerald green glass, ivory paper and a gold coin on pale rose",
  recruitment: "cobalt glass and polished champagne metal on pale peach",
  hrJobs: "amber glass and brass fittings on pale mint",
  hrApplications: "teal glass, ivory paper and a champagne clip on pale lavender",
  hrInterviews: "coral glass and cobalt crystal with polished metal rings on pale sky-blue",
  hrOffers: "royal blue glass with an ivory insert and gold seal on pale rose",
  contracts: "deep plum lacquer, ivory paper and a brushed-gold nib on pale lavender",
  attendance: "turquoise enamel and an ivory portrait on pale peach",
  payrollAccountingSettings: "emerald green glass with a dark spine, ivory rules and a brass clasp on pale peach",
  humanResources: "coral red glass with an ivory portrait card on pale sky-blue",
  commerceSettings: "violet glass with a golden handle and ivory slider tracks on pale mint",
}

const MODULE_IMAGE_PALETTES: Partial<Record<string, string>> = {
  accountsPayable:
    "Use a luminous cream receipt with warm golden details against a saturated amber-orange background; keep the receipt clearly separated from the background with crisp edges and soft dimensional shadows. Do not use a green, emerald, sage, or teal background",
  campaigns:
    "Use vivid red with medium-to-high saturation as the unmistakable dominant hue across the target, supported by a smaller harmonious warm accent. Black, charcoal, gray, and white may appear only in small details, shadows, highlights, or separators; do not use pink, orange, neutrals, or any other hue as the dominant color, while maintaining strong contrast, clear separation between adjacent parts, defined edges, and a readable silhouette",
  billing:
    "Use a bright high-contrast palette led by luminous golden yellow and vivid warm orange across the credit card, with light cream highlights and clearly separated surfaces. Do not use blue and black together, do not place dark blue elements on black or charcoal surfaces, and never let black, charcoal, navy, or other dark tones dominate; reserve dark tones for small functional details only. Keep every major shape bright and immediately distinguishable from adjacent parts and the background",
  purchasesOrders:
    "Use a bright high-contrast palette led by luminous golden yellow and vivid warm orange across the shopping cart, with light cream highlights and clearly separated surfaces. Do not use blue and black together, do not place dark blue elements on black or charcoal surfaces, and never let black, charcoal, navy, or other dark tones dominate; reserve dark tones for small functional details only. Keep every major shape bright and immediately distinguishable from adjacent parts and the background",
}

const DEFAULT_MODULE_IMAGE_PALETTE =
  "Choose a simple harmonious palette freely, led by one clearly chromatic dominant hue with medium-to-high saturation and one supporting secondary hue; use only minimal functional accents when they improve recognition. Black, charcoal, gray, and white may appear only in small details, shadows, highlights, or separators and must never dominate the object or occupy large surfaces. Avoid busy multicolor treatment while maintaining strong contrast, clear separation between adjacent parts, defined edges, and a readable silhouette; prioritize icon visibility and clarity over any predetermined color family"

const COMPACT_SECOND_PASS_PALETTE =
  "Choose one clearly chromatic dominant hue with medium-to-high saturation and one supporting secondary hue. Use black, gray, and white only for small details, shadows, or highlights; maintain strong contrast and a readable silhouette"

const COMPACT_FULL_SIZE_COMPOSITION =
  "Use the Apple iOS Calendar, Notes, Contacts, and Reminders icons as references for visual polish, spacing discipline, and clarity rather than copying their symbols or outer app tiles: one recognizable object, full-size at 88 to 92 percent of the canvas, optically centered, evenly balanced, with a narrow consistent safe margin and softly rounded geometry; no app tile, iOS-style squircle, rounded-square container, badge, frame, floor, scenery, or secondary icon"

const MODULE_IMAGE_CLARIFIERS: Partial<Record<string, string>> = {
  recruitment: "Show one jeweler's loupe with a convex blue glass lens magnifying a crystal portrait, turned brass bezel and a cobalt grip",
  hrJobs: "Show one transparent amber crystal briefcase with a real handle, polished brass latches, dark refracted edges and fine fitted seams",
  hrApplications: "Show one beveled teal crystal clipboard with a sprung metal clip, thin ivory application sheets, a portrait and three checkmarks",
  hrCandidates: "Show one fan of transparent portrait cards in violet, teal and amber glass, with refraction at overlapping edges and rectangular studio highlights",
  hrInterviews: "Show one translucent coral and clear glass calendar with polished binding rings and an embossed sapphire speech bubble",
  hrOffers: "Show one translucent blue crystal envelope, silver folded seams, an ivory letter visible inside and a gold check seal",
  attendance: "Show one clipped employee ID badge with a raised ivory portrait and attendance checkmark on its turquoise enamel face; no text or unrelated objects",
  employee: "Show one cobalt enamel employee profile card with a raised ivory portrait and three short embossed lines; no text, hanging clip, checkmark or unrelated objects",
  personalClock: "Show one cobalt wristwatch with a curved strap, polished crown and an unnumbered dial; no text or unrelated objects",
  attendanceOpenShifts: "Show one desktop shift calendar with turned leaves on a ring binding and a clock set into its face; no text or unrelated objects",
  attendanceCorrections: "Show one ivory timecard with a sharpened amber pencil clipped across its ruled face; no text or unrelated objects",
  organizationChart: "Show one team portrait of three coworkers shoulder to shoulder sculpted from translucent polished glass, with clear refraction where silhouettes overlap, thin bright rims, and crisp softbox reflections; no opaque plastic, name tags, text, or connecting lines",
  contracts: "Show one upright ivory sheet with a plum fountain pen across its lower right corner. Embossed lines and an abstract ink flourish; no folder or detached objects",
  contractTemplates: "Show one fanned stack of ivory and violet template sheets with raised form blocks and a gold paper clip at the lower right",
  salesContracts: "Show one commercial agreement with a fountain pen",
  payrollAccountingSettings: "Show one bound emerald payroll ledger with two engraved columns and an attached brass clasp; no text or extra objects",
  payroll: "Show one open pay envelope with one raised coin seal and a folded payslip inside; no text or unrelated objects",
  humanResources: "Show one tabbed personnel folder with a single portrait card tucked into the pocket; no text or unrelated objects",
  commerceSettings: "Show one shopping bag with a single arched handle and three horizontal slider controls with gold knobs embedded in its front face; no text or unrelated objects",
  attendanceSettings: "Show one punch clock with a raised brass bezel and an ivory timecard partly inserted in the casting; no text or unrelated objects",
  copywriting:
    "Show one fountain pen nib with broad tapered shoulders, a round breather hole, a split tip, and an attached short metal collar; no paper, pen body, ink, stars, or extra objects",
  businessOpen:
    "Show one compact welcoming storefront with a broad striped awning and an open doorway, instantly recognizable as a shop; no signs, text, letters, products, people, street, or extra objects",
  businessClosed:
    "Show one compact closed storefront with a broad striped awning and a fully lowered ribbed metal shutter covering its doorway; no open entrance, signs, text, letters, products, people, street, or extra objects",
  themeLight:
    "Show one bright solid sun disc with eight broad rounded rays, instantly recognizable as daytime; no moon, face, stars, clouds, text, switch, panel, or extra objects",
  themeDark:
    "Show one substantial crescent moon with a smooth curved silhouette, instantly recognizable as nighttime; no sun, face, stars, clouds, text, switch, panel, or extra objects",
  theme:
    "Show one unified day-and-night emblem: a large crescent moon embracing a small sun disc with a few broad rounded rays; no face, stars, clouds, text, switch, panel, or extra objects",
  appsLauncher:
    "Show one App Store-style emblem made of exactly three thick rounded bars: two diagonal bars crossing near the top and one horizontal crossbar, forming the recognizable triangular crossed-stick symbol; no grid, squares, phone, screen, written text, or extra objects",
  notifications:
    "Show one unmistakable notification bell with a broad rounded dome, gently flared rim and one large clapper, centered and optically balanced; no numeric badge, text, letters, alarm clock, ribbons, sound waves, or extra objects",
  profile:
    "Show one simple personal profile silhouette with a large rounded head and broad shoulders, representing a single user account; no facial features, full body, avatar group, ID card, text, letters, numbers, or extra objects",
  modifierGroups:
    "Show one compact group of three overlapping option cards, each with one large circular selection control, representing grouped product extras; no product shelf, crates, sliders, text, numbers, logos, or extra objects",
  suppliers:
    "Show one compact supplier office building with a broad centered entrance and a few large windows; no warehouse scene, people, parcels, storefront awning, text, logos, or extra objects",
  purchaseRequests:
    "Show one upright purchase request clipboard with a substantial top clip and three broad embossed horizontal lines; no checkmark, approval stamp, currency symbol, text, numbers, or extra objects",
  procurementApprovals:
    "Show one substantial approval stamp with a rounded handle and a large raised checkmark integrated into its visible front base; no document, ink pad, text, letters, numbers, or extra objects",
  procurementTenders:
    "Show one sealed bid envelope with a clear folded flap and one large round seal integrated into its center; no letter, mailbox, gavel, currency symbol, text, numbers, or extra objects",
  procurementRules:
    "Show one substantial closed procurement rule book with a large embossed shield integrated into its front cover and clearly visible page edges; no loose paper, clipboard, gavel, text, letters, numbers, or extra objects",
  procurementSettings:
    "Show one substantial gear with thick rounded teeth and a simple shopping bag silhouette integrated into its center; no separate objects, clipboard, book, text, letters, numbers, or extra symbols",
  salesHome:
    "Show one welcoming detached house with a broad roof, centered front door, and two simple windows; no dashboard, chart, sales board, storefront, office building, garden, street, text, or extra objects",
  financeReports:
    "Show exactly three substantial hardcover accounting books in one neat stack with clearly separated covers and visible page edges; no chart, graph, spreadsheet, loose paper, currency symbol, text, labels, or extra objects",
  accountsReceivable:
    "Show one upright invoice receipt with a folded upper corner, three broad embossed line items and one large raised coin emblem integrated into the lower half; no payment card, wallet, calculator, chart, numbers, text, labels, or extra objects",
  content:
    "Show one large triangular play symbol by itself; no screen, media player controls, file, document, or surrounding button container",
  contentCreator:
    "Show one recognizable classic desktop printer with a large sheet of paper; no printing press, modern multifunction copier, or extra objects",
  assets:
    "Show a folder containing one large landscape image thumbnail; no abstract shapes",
  pos:
    "Show one substantial cash register with a clearly visible display and cash drawer; no countertop, shop scene, receipt, payment card, products, or extra objects",
  catalog:
    "Show one retail shelf displaying several clearly separated products; no single box, shopping cart, storefront, or extra objects",
  inventoryMinimums:
    "Show one empty frosted-glass shelf on two teal wall brackets; no products, boxes, or extra objects",
  subscriptions:
    "Show one identification card with a person silhouette and a few simple detail lines; no credit card, membership text, lanyard, or extra objects",
  leads:
    "Show one simple Windows-style user avatar silhouette with only a round head and rounded shoulders or upper torso, centered and large; no face details, arms, lower body, card, group, badge, text, or extra objects",
  people:
    "Show one large magnifying glass centered by itself; no person, document, text, search bar, or extra objects",
  chat:
    "Show one single large message bubble with the familiar clean silhouette of a modern mobile messaging bubble: a horizontally wide body, fully rounded corners, and one small smooth tail integrated into the lower-left edge, centered by itself; no sharp corners, circular bubble, second bubble, Apple logo, app interface, phone, person, text, dots, or extra objects",
  records:
    "Show one spreadsheet sheet with a clear grid of rows and columns and one folded corner; no database cylinder, clipboard, chart, or extra objects",
  controlCenter:
    "Create a completely new Tasks variant as one large bold check mark symbol with a thick rounded stroke, angled upward and centered by itself; make it instantly recognizable as a completed-task tick, with no bird, dove, wings, feathers, olive branch, checklist, clipboard, document, circle, surrounding container, text, badge, or extra objects",
  orderLines:
    "Show only four large seven-segment digital digits reading 12:45; no timer body, clock casing, screen, border, buttons, label, or extra objects",
  shipments:
    "Show one substantial sealed shipping parcel with visible folded flaps and one simple blank label; no delivery truck, warehouse, hand, text, or extra objects",
  reservations:
    "Show one substantial desktop reservation calendar with two large binding rings and one date marked by color only; no clock, checkmark, text, numbers, badge, desk, or extra objects",
  quotations:
    "Show a simple stack of exactly three overlapping paper sheets with clearly visible offset edges; no currency symbol, writing, quotation marks, speech bubble, folder, clipboard, or extra objects",
  purchasesLibrary:
    "Show one single freestanding eighth note made of translucent glass: exactly one oval notehead, one upright stem, and one curved flag flowing from the top of that stem. Give it soft studio reflections and softly beveled edges; no second notehead, joined notes, beam, card, badge, text, or extra objects",
  visits:
    "Show one visitor identification badge with a person silhouette and lanyard; no map or route",
  checkIn:
    "Show one large handwritten signature stroke with a short underline; no pen, document, QR code, scanner, text, or extra objects",
  inventory:
    "Show exactly three substantial storage crates in one compact stack, with clearly separated silhouettes; no shelf, warehouse, forklift, labels, text, or extra objects",
  inventoryMovements:
    "Show one rotary stock-card file with a broad fan of upright ivory cards, an enamel base, and a visible round axle knob. The front card has two large green and amber stock-direction marks. No books, bindings, calendars, or floating arrows",
  inventoryTransfers:
    "Show one warehouse hand truck carrying a single taped cardboard carton, tilted back as one compact silhouette. Keep the metal handle, toe plate, and two chunky rubber wheels visible; no arrows, delivery van, person, or loose papers",
  printers:
    "Show one compact thermal receipt printer producing one visible receipt; no office printer, inkjet printer, copier, or extra objects",
  channels:
    "Show one classic landline telephone with a separate curved handset resting on top; no smartphone, mobile phone, headset, or extra objects",
  activities:
    "Show one simple four-point AI sparkle star, centered and large; no timeline, clock, robot, multiple stars, text, circle, or extra objects",
  workflows:
    "Show one large, unmistakable lightning bolt in saturated deep violet with a bright pearlescent highlight and crisp dark-violet edges, creating strong luminance and color contrast against the pale lime background; no washed-out tones, arrows, gears, flowchart, network, outline container, or extra objects",
  payments:
    "Show one open leather wallet with a visible bill compartment; no hand, coin, payment card, purse, or extra objects",
  reportTraffic:
    "Show one substantial freestanding globe with simplified continents and a short curved stand; no map pins, chart, arrows, airplane, text, desk, or extra objects",
  reportPerformance:
    "Show one highly readable speedometer-style semicircular gauge with a bold needle pointing upward and three broad colored zones; no chart, dashboard panel, numbers, or extra objects",
  reportAnalytics:
    "Create a completely new analytics variant as exactly three substantial vertical bars rising from left to right, with clearly different heights and one smooth upward trend line crossing their upper halves; no axes, grid, dashboard panel, pie chart, numbers, text, currency symbol, or extra objects",
  reportCosts:
    "Create a completely new cost-report variant as exactly three substantial stacks of thick golden coins, arranged as a clear descending staircase from a tall stack on the left to a short stack on the right; give every coin a visible raised rim and warm metallic highlights, with no chart, line, arrows, axes, grid, dashboard panel, receipt, calculator, banknotes, currency symbol, numbers, text, or extra objects",
  reportRecruitment: "Show one ascending three-column crystal chart with small matching portrait busts on each bar and a single polished champagne base",
  reportSocial:
    "Show one extremely simple solid heart silhouette centered and large, with a smooth clean outline; no chart, graph, counter, engagement badge, social media logo, inner symbol, text, or extra objects",
  company:
    "Show one substantial freestanding office building with a simple entrance and a few broad window rows; no street, trees, skyline, sign, text, base, or extra objects",
  marketplace:
    "Create a completely new marketplace variant as one open market stall with a broad scalloped canopy, a simple waist-high counter, and exactly two large produce crates tucked beneath it; use a wide airy silhouette with no enclosed shop facade, doorway, display window, street, vendor, sign, text, base, or extra objects",
  team:
    "Show exactly three oversized circular person avatar icons filling most of the canvas, arranged as a tight group; no full bodies, tiny icons, text, or surrounding container",
  connectors:
    "Show two chunky rounded connector halves joining at one visible central seam to form a single compact diagonal silhouette. Use a broad keyed coupling and a slim brushed-metal collar to make the connection unmistakable; no wall outlet, cable, exposed prongs, puzzle pieces, or extra objects",
  adsConnectors:
    "Show one chunky handheld advertising megaphone with an open bell angled up-right, a short visible handle, and one polished accent ring; no sound waves or extra objects",
  integrations:
    "Show one unmistakable electrical power plug with two metal prongs and a short curved cable; no socket, puzzle piece, connector nodes, or extra objects",
  social:
    "Show one extremely simple solid heart silhouette centered and large, with a smooth clean outline; no thumbs-up, share nodes, social media logos, inner symbols, text, or extra objects",
  calendar:
    "Show one substantial clean wall-calendar sheet with two large binding rings and a simple blank date grid; no marked date, clock, checkmark, text, numbers, badge, wall, or extra objects",
  security:
    "Show one extremely simple solid shield silhouette centered and large, with a smooth clean outline; no lock, key, checkmark, API text, inner symbols, badge, border, or extra objects",
}

function screenIconSubject(itemKey: string, title: string): string {
  const hint = MODULE_IMAGE_HINTS[itemKey]
  if (hint) return hint
  const fromTitle = title.trim().toLowerCase()
  return fromTitle || "simple object"
}

export function getModuleImagePrompt(
  _area: WorkspaceArea,
  itemKey: string,
  title: string,
): string {
  // AI Workspace replaces the old Home tile, but keeps its exact image prompt.
  const imageKey = itemKey === "aiWorkspace" ? "salesHome" : itemKey === "accountsPayable" ? "accountsReceivable" : itemKey
  const subject = screenIconSubject(imageKey, title)
  const clarifier = MODULE_IMAGE_CLARIFIERS[imageKey]
  const realisticPrompt = getRealisticModuleImagePrompt(itemKey, subject, clarifier)
  if (realisticPrompt) return realisticPrompt
  const isFullSize = FULL_SIZE_MODULE_IMAGE_KEYS.has(imageKey)
  const isContainerFree = CONTAINER_FREE_MODULE_IMAGE_KEYS.has(imageKey)
  const studioPalette = FRONTAL_STUDIO_PALETTES[imageKey]
  const palette = studioPalette
    ? `Use ${studioPalette}. Keep the main silhouette upright and optically centered with even margins, filling 72 to 80 percent of the canvas. Use a luminous pastel gradient, subtle reflected color, soft contact shadows and fine bright rims. Completely textless`
    : MODULE_IMAGE_PALETTES[itemKey] ?? MODULE_IMAGE_PALETTES[imageKey]
  const isAlternative = ALTERNATIVE_MODULE_IMAGE_KEYS.has(imageKey)
  const needsSecondGenerationPass =
    SECOND_GENERATION_PASS_MODULE_IMAGE_KEYS.has(imageKey)
  const fullSizeComposition = needsSecondGenerationPass
    ? COMPACT_FULL_SIZE_COMPOSITION
    : "Use the Apple iOS Calendar, Notes, Contacts, and Reminders icons as visual references for exceptionally precise icon composition: a single instantly recognizable object, full-size at 88 to 92 percent of the canvas, optically centered, evenly balanced, with a narrow consistent safe margin, polished dimensional layers, softly rounded geometry, and a crisp readable silhouette. Replicate their visual polish, spacing discipline, and clarity rather than copying their symbols or outer app tiles; no app tile, iOS-style squircle, rounded-square container, badge, button, frame, plaque, pedestal, floor, horizon, scenery, or secondary icon"

  return [
    `Front-facing 3D ${subject}, viewed straight on at eye level, centered and symmetrical, no isometric angle and no tilted perspective`,
    clarifier,
    isAlternative &&
      "Create a fresh alternative composition with a distinctly new arrangement and proportions while preserving the same single recognizable subject and minimalist visual language",
    needsSecondGenerationPass &&
      "Generate this as a completely new second-pass render rather than reusing any previous result",
    isContainerFree &&
      "Show only the standalone symbol itself with its natural silhouette completely visible; remove any surrounding icon container, enclosing shell, outer tile, background plate, bezel, frame, or housing that is not an intrinsic functional part of the object",
    isFullSize
      ? fullSizeComposition
      : "Render the subject itself directly on the background, large and filling most of the canvas; do not place it inside an app tile, iOS-style squircle, rounded-square container, badge, button, frame, plaque, or secondary icon",
    "Minimalist design, smooth glossy plastic and frosted glass texture, soft rounded edges",
    palette ?? (needsSecondGenerationPass
      ? COMPACT_SECOND_PASS_PALETTE
      : DEFAULT_MODULE_IMAGE_PALETTE),
    "Keep the composition simple, with one primary symbol, few large components, no tiny details, and strong legibility at small UI sizes",
    "Pearlescent finish, gentle ambient inner glow, soft studio lighting",
    itemKey === "accountsPayable"
      ? "Set against a clean, seamless saturated amber-orange background, not a green background"
      : !isFullSize &&
      "Set against a clean, seamless background chosen to provide maximum contrast with the object",
    "Dreamy, modern UI asset style, clean geometry, Octane render, 8k resolution",
  ].filter(Boolean).join(". ")
}
