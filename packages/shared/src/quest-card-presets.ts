/**
 * Built-in library of 10 default stamp presets, 1 default quest card preset,
 * and student visual customization themes. Shared across Student, Teacher,
 * and Admin portals without any database setup required.
 */

export type StampShape =
  | "circle"
  | "badge"
  | "hexagon"
  | "octagon"
  | "shield"
  | "starburst";

export type StampIconKey =
  | "rizal"
  | "quill"
  | "star"
  | "book"
  | "flame"
  | "laurel"
  | "medal"
  | "wax"
  | "compass"
  | "sun";

export interface StampPreset {
  id: string;
  name: string;
  topLabel: string;
  bottomLabel: string;
  shape: StampShape;
  icon: StampIconKey;
  bgColor: string;
  ringColor: string;
  textColor: string;
  description: string;
}

export const DEFAULT_STAMP_ID = "rizal-piso";

/**
 * 10 distinct default stamps available out of the box in the Teacher & Admin portals.
 */
export const DEFAULT_STAMPS: readonly StampPreset[] = [
  {
    id: "rizal-piso",
    name: "Rizal Piso Seal",
    topLabel: "JOSE RIZAL",
    bottomLabel: "STAMPED",
    shape: "circle",
    icon: "rizal",
    bgColor: "#0B8F41",
    ringColor: "#086B30",
    textColor: "#FAF6EC",
    description: "Classic emerald 1-peso coin profile of Dr. Jose Rizal.",
  },
  {
    id: "quill-ink",
    name: "Quill & Parchment",
    topLabel: "ILUSTRADO",
    bottomLabel: "VERIFIED",
    shape: "badge",
    icon: "quill",
    bgColor: "#1E3A8A",
    ringColor: "#172554",
    textColor: "#FAF6EC",
    description: "Royal indigo writer's quill for essays and reflections.",
  },
  {
    id: "la-solidaridad",
    name: "La Solidaridad Star",
    topLabel: "SOLIDARIDAD",
    bottomLabel: "EXCELLED",
    shape: "starburst",
    icon: "star",
    bgColor: "#B45309",
    ringColor: "#78350F",
    textColor: "#FFFBEB",
    description: "Warm amber starburst honoring reformist excellence.",
  },
  {
    id: "noli-seal",
    name: "Noli Heritage Crest",
    topLabel: "NOLI ME",
    bottomLabel: "MASTERED",
    shape: "shield",
    icon: "book",
    bgColor: "#7C2D12",
    ringColor: "#431407",
    textColor: "#FEF3C7",
    description: "Archival mahogany book crest for literary milestones.",
  },
  {
    id: "luneta-flame",
    name: "Luneta Torch",
    topLabel: "BAGUMBAYAN",
    bottomLabel: "HONORS",
    shape: "octagon",
    icon: "flame",
    bgColor: "#991B1B",
    ringColor: "#7F1D1D",
    textColor: "#FEF2F2",
    description: "Crimson heritage torch celebrating standout courage.",
  },
  {
    id: "emerald-laurel",
    name: "Emerald Laurel",
    topLabel: "ATENEO",
    bottomLabel: "APPROVED",
    shape: "circle",
    icon: "laurel",
    bgColor: "#065F46",
    ringColor: "#064E3B",
    textColor: "#ECFDF5",
    description: "Deep forest laurel wreath for scholarly distinction.",
  },
  {
    id: "gold-medal",
    name: "Ilustrado Gold Medal",
    topLabel: "SOBRESALIENTE",
    bottomLabel: "BRAVO",
    shape: "hexagon",
    icon: "medal",
    bgColor: "#A16207",
    ringColor: "#713F12",
    textColor: "#FEFCE8",
    description: "Gilded hexagonal medallion for top-tier outputs.",
  },
  {
    id: "crimson-wax",
    name: "Manila Wax Seal",
    topLabel: "MANILA 1896",
    bottomLabel: "CERTIFIED",
    shape: "badge",
    icon: "wax",
    bgColor: "#881337",
    ringColor: "#4C0519",
    textColor: "#FFF1F2",
    description: "Official burgundy postal wax seal for verified work.",
  },
  {
    id: "indigo-compass",
    name: "Voyager Compass",
    topLabel: "DAPITAN",
    bottomLabel: "EXPLORED",
    shape: "octagon",
    icon: "compass",
    bgColor: "#312E81",
    ringColor: "#1E1B4B",
    textColor: "#EEF2FF",
    description: "Navigator compass marking journeys and on-site quests.",
  },
  {
    id: "sun-of-liberty",
    name: "Sun of Liberty",
    topLabel: "KALAYAAN",
    bottomLabel: "COMPLETE",
    shape: "starburst",
    icon: "sun",
    bgColor: "#0F766E",
    ringColor: "#134E4A",
    textColor: "#F0FDFA",
    description: "Teal radiant sun celebrating full quest completion.",
  },
] as const;

export function getStampPreset(stampId?: string | null): StampPreset {
  if (!stampId) return DEFAULT_STAMPS[0];
  return DEFAULT_STAMPS.find((s) => s.id === stampId) ?? DEFAULT_STAMPS[0];
}

export type CardBorderStyle = "solid" | "double" | "dashed" | "ornate";
export type CardBannerStyle =
  | "vintage-collage"
  | "solid-crest"
  | "minimal-stripe"
  | "manila-grid";

export interface StudentCardCustomization {
  themePreset: string;
  outerBgColor: string;
  surfaceBgColor: string;
  accentColor: string;
  borderStyle: CardBorderStyle;
  bannerStyle: CardBannerStyle;
  showWatermark: boolean;
}

export interface CardThemePreset extends StudentCardCustomization {
  id: string;
  name: string;
  description: string;
}

export const DEFAULT_CARD_THEME_ID = "heritage-parchment";

export const CARD_THEME_PRESETS: readonly CardThemePreset[] = [
  {
    id: "heritage-parchment",
    name: "Heritage Parchment",
    description: "Classic Rizal vintage postcard & torn linen parchment.",
    themePreset: "heritage-parchment",
    outerBgColor: "#DFCFAF",
    surfaceBgColor: "#F7F1E2",
    accentColor: "#16192C",
    borderStyle: "solid",
    bannerStyle: "vintage-collage",
    showWatermark: true,
  },
  {
    id: "midnight-ilustrado",
    name: "Midnight Ilustrado",
    description: "Deep navy archive frame with warm gold accents.",
    themePreset: "midnight-ilustrado",
    outerBgColor: "#16192C",
    surfaceBgColor: "#FAF6EC",
    accentColor: "#C59B42",
    borderStyle: "double",
    bannerStyle: "solid-crest",
    showWatermark: true,
  },
  {
    id: "emerald-kalayaan",
    name: "Emerald Kalayaan",
    description: "Philippine forest frame with crisp ivory paper.",
    themePreset: "emerald-kalayaan",
    outerBgColor: "#1E4D3B",
    surfaceBgColor: "#F4F8F4",
    accentColor: "#0E8F47",
    borderStyle: "ornate",
    bannerStyle: "manila-grid",
    showWatermark: true,
  },
  {
    id: "crimson-katipunan",
    name: "Crimson Katipunan",
    description: "Archival burgundy frame with warm cream linen.",
    themePreset: "crimson-katipunan",
    outerBgColor: "#5B1D22",
    surfaceBgColor: "#FBF6F0",
    accentColor: "#9E2A2B",
    borderStyle: "double",
    bannerStyle: "minimal-stripe",
    showWatermark: true,
  },
  {
    id: "sapphire-manila",
    name: "Sapphire Manila Bay",
    description: "Coastal slate blue frame with bright ledger paper.",
    themePreset: "sapphire-manila",
    outerBgColor: "#1E3A5F",
    surfaceBgColor: "#F4F7FB",
    accentColor: "#1D4ED8",
    borderStyle: "dashed",
    bannerStyle: "manila-grid",
    showWatermark: true,
  },
  {
    id: "sepia-manuscript",
    name: "Sepia Manuscript",
    description: "Aged espresso border with warm antique folio tones.",
    themePreset: "sepia-manuscript",
    outerBgColor: "#7C5E3C",
    surfaceBgColor: "#FAF3E3",
    accentColor: "#4F453F",
    borderStyle: "ornate",
    bannerStyle: "vintage-collage",
    showWatermark: true,
  },
] as const;

export function getCardThemePreset(themeId?: string | null): CardThemePreset {
  if (!themeId) return CARD_THEME_PRESETS[0];
  return CARD_THEME_PRESETS.find((t) => t.id === themeId) ?? CARD_THEME_PRESETS[0];
}

export const DEFAULT_QUEST_CARD_PRESET = {
  title: "QUEST CARD",
  subtitle: "Life and Works of Rizal",
  description: "Default course Quest Card for tracking Rizal tasks and stamps.",
  defaultStampId: DEFAULT_STAMP_ID,
  themePreset: DEFAULT_CARD_THEME_ID,
  isDefault: true,
} as const;
