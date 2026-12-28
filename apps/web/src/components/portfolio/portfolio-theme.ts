import type {
  PortfolioAccentColor,
  PortfolioFontFamily,
  PortfolioTheme,
  PublicPortfolioDTO,
  PublicPortfolioLinkDTO,
} from "@applyflow/shared";
import { Code2, FileText, Github, Globe, Linkedin } from "lucide-react";
import { getSafeExternalUrl } from "@/lib/utils";

export interface ThemeSurface {
  isLight: boolean;
  bg: string;
  headerBg: string;
  border: string;
  card: string;
  cardSoft: string;
  cardHover: string;
  ink: string;
  subtle: string;
  muted: string;
  pill: string;
  dock: string;
  dockHover: string;
  timelineDotBg: string;
  primaryBtn: string;
  secondaryBtn: string;
  divideY: string;
  divideX: string;
}

export interface AccentTokens {
  label: string;
  text: string;
  textLight: string;
  bgSoft: string;
  borderSoft: string;
  solidBtn: string;
  bar: string;
  wash: string;
  swatchHex: string;
}

export const THEME_SURFACE: Record<PortfolioTheme, ThemeSurface> = {
  navy: {
    isLight: false,
    bg: "bg-gradient-to-b from-[#0b132b] via-[#0f1b3d] to-[#081024] text-slate-100",
    headerBg: "bg-[#0b132b]/85",
    border: "border-white/[0.1]",
    card: "bg-white/[0.04] border-white/[0.1]",
    cardSoft: "bg-white/[0.025] border-white/[0.08]",
    cardHover: "hover:bg-white/[0.07] hover:border-white/20",
    ink: "text-slate-50",
    subtle: "text-slate-300",
    muted: "text-slate-400",
    pill: "border-white/[0.12] bg-white/[0.06] text-slate-200",
    dock: "border-white/15 bg-[#0f172a]/90 text-slate-200 shadow-black/50",
    dockHover: "hover:bg-white/10",
    timelineDotBg: "bg-[#0b132b]",
    primaryBtn: "bg-slate-100 text-[#0b132b] hover:bg-white",
    secondaryBtn: "border-white/15 bg-white/[0.05] text-slate-100 hover:bg-white/[0.1]",
    divideY: "divide-white/10",
    divideX: "divide-white/10",
  },
  obsidian: {
    isLight: false,
    bg: "bg-[#09090b] text-zinc-100",
    headerBg: "bg-[#09090b]/85",
    border: "border-white/[0.08]",
    card: "bg-zinc-900/75 border-white/[0.08]",
    cardSoft: "bg-white/[0.02] border-white/[0.07]",
    cardHover: "hover:bg-zinc-900 hover:border-white/20",
    ink: "text-zinc-50",
    subtle: "text-zinc-300",
    muted: "text-zinc-400",
    pill: "border-white/[0.1] bg-white/[0.05] text-zinc-200",
    dock: "border-white/12 bg-zinc-900/90 text-zinc-200 shadow-black/60",
    dockHover: "hover:bg-white/10",
    timelineDotBg: "bg-zinc-950",
    primaryBtn: "bg-zinc-100 text-zinc-950 hover:bg-white",
    secondaryBtn: "border-white/15 bg-white/[0.05] text-zinc-100 hover:bg-white/[0.1]",
    divideY: "divide-white/10",
    divideX: "divide-white/10",
  },
  slate: {
    isLight: false,
    bg: "bg-gradient-to-b from-[#0f172a] via-[#111c33] to-[#0c1322] text-slate-100",
    headerBg: "bg-[#0f172a]/85",
    border: "border-slate-700/60",
    card: "bg-slate-800/45 border-slate-700/60",
    cardSoft: "bg-slate-800/25 border-slate-700/50",
    cardHover: "hover:bg-slate-800/70 hover:border-slate-500/70",
    ink: "text-slate-50",
    subtle: "text-slate-300",
    muted: "text-slate-400",
    pill: "border-slate-600/60 bg-slate-800/70 text-slate-200",
    dock: "border-slate-700/80 bg-slate-900/90 text-slate-200 shadow-black/50",
    dockHover: "hover:bg-slate-800",
    timelineDotBg: "bg-slate-900",
    primaryBtn: "bg-slate-100 text-slate-950 hover:bg-white",
    secondaryBtn: "border-slate-600/70 bg-slate-800/50 text-slate-100 hover:bg-slate-700/60",
    divideY: "divide-slate-700/60",
    divideX: "divide-slate-700/60",
  },
  paper: {
    isLight: true,
    bg: "bg-[#fafafa] text-zinc-900",
    headerBg: "bg-[#fafafa]/90",
    border: "border-zinc-200/90",
    card: "bg-white border-zinc-200/90 shadow-[0_1px_2px_rgba(0,0,0,0.03)]",
    cardSoft: "bg-zinc-50 border-zinc-200/80",
    cardHover: "hover:bg-zinc-50 hover:border-zinc-300",
    ink: "text-zinc-950",
    subtle: "text-zinc-600",
    muted: "text-zinc-500",
    pill: "border-zinc-200 bg-zinc-100/80 text-zinc-700",
    dock: "border-zinc-200 bg-white/95 text-zinc-800 shadow-zinc-900/10",
    dockHover: "hover:bg-zinc-100",
    timelineDotBg: "bg-white",
    primaryBtn: "bg-zinc-950 text-white hover:bg-zinc-800",
    secondaryBtn: "border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50",
    divideY: "divide-zinc-200/80",
    divideX: "divide-zinc-200/80",
  },
};

export const ACCENT_TOKENS: Record<PortfolioAccentColor, AccentTokens> = {
  orange: {
    label: "Amber Orange",
    text: "text-orange-400",
    textLight: "text-orange-600",
    bgSoft: "bg-orange-500/12",
    borderSoft: "border-orange-500/30",
    solidBtn: "bg-orange-500 text-white hover:bg-orange-600",
    bar: "bg-orange-500",
    wash: "from-orange-500/18 via-amber-500/8 to-transparent",
    swatchHex: "#f97316",
  },
  sky: {
    label: "Sky Blue",
    text: "text-sky-400",
    textLight: "text-sky-700",
    bgSoft: "bg-sky-500/12",
    borderSoft: "border-sky-500/30",
    solidBtn: "bg-sky-500 text-white hover:bg-sky-600",
    bar: "bg-sky-500",
    wash: "from-sky-500/18 via-cyan-500/8 to-transparent",
    swatchHex: "#0ea5e9",
  },
  emerald: {
    label: "Emerald",
    text: "text-emerald-400",
    textLight: "text-emerald-700",
    bgSoft: "bg-emerald-500/12",
    borderSoft: "border-emerald-500/30",
    solidBtn: "bg-emerald-600 text-white hover:bg-emerald-700",
    bar: "bg-emerald-500",
    wash: "from-emerald-500/18 via-teal-500/8 to-transparent",
    swatchHex: "#10b981",
  },
  violet: {
    label: "Violet",
    text: "text-violet-400",
    textLight: "text-violet-700",
    bgSoft: "bg-violet-500/12",
    borderSoft: "border-violet-500/30",
    solidBtn: "bg-violet-600 text-white hover:bg-violet-700",
    bar: "bg-violet-500",
    wash: "from-violet-500/18 via-indigo-500/8 to-transparent",
    swatchHex: "#8b5cf6",
  },
  rose: {
    label: "Rose",
    text: "text-rose-400",
    textLight: "text-rose-700",
    bgSoft: "bg-rose-500/12",
    borderSoft: "border-rose-500/30",
    solidBtn: "bg-rose-600 text-white hover:bg-rose-700",
    bar: "bg-rose-500",
    wash: "from-rose-500/18 via-pink-500/8 to-transparent",
    swatchHex: "#f43f5e",
  },
  neutral: {
    label: "Monochrome",
    text: "text-zinc-300",
    textLight: "text-zinc-700",
    bgSoft: "bg-zinc-500/12",
    borderSoft: "border-zinc-500/30",
    solidBtn: "bg-zinc-900 text-white hover:bg-zinc-800",
    bar: "bg-zinc-400",
    wash: "from-zinc-500/15 via-zinc-500/5 to-transparent",
    swatchHex: "#71717a",
  },
};

export const FONT_CLASS: Record<PortfolioFontFamily, string> = {
  sans: "font-sans",
  serif: "font-serif",
  mono: "font-mono",
};

export interface ResolvedPortfolioStyle {
  surface: ThemeSurface;
  accent: AccentTokens;
  accentText: string;
  fontClass: string;
}

export function resolvePortfolioStyle(
  theme: PortfolioTheme,
  accentColor: PortfolioAccentColor,
  fontFamily: PortfolioFontFamily,
): ResolvedPortfolioStyle {
  const surface = THEME_SURFACE[theme] ?? THEME_SURFACE.navy;
  const accent = ACCENT_TOKENS[accentColor] ?? ACCENT_TOKENS.orange;
  const accentText = surface.isLight ? accent.textLight : accent.text;
  return {
    surface,
    accent,
    accentText,
    fontClass: FONT_CLASS[fontFamily] ?? FONT_CLASS.sans,
  };
}

export function splitParagraphLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function getCategoryIcon(category: string) {
  switch (category) {
    case "GITHUB":
      return Github;
    case "LINKEDIN":
      return Linkedin;
    case "LEETCODE":
    case "CODEFORCES":
    case "GEEKSFORGEEKS":
      return Code2;
    case "RESUME":
      return FileText;
    default:
      return Globe;
  }
}

export function getAllPublicLinks(
  portfolio: PublicPortfolioDTO,
  safeResumeUrl: string | null,
): Array<PublicPortfolioLinkDTO & { safeUrl: string }> {
  const result: Array<PublicPortfolioLinkDTO & { safeUrl: string }> = [];
  if (safeResumeUrl && portfolio.resumeLink) {
    result.push({ ...portfolio.resumeLink, safeUrl: safeResumeUrl });
  }
  for (const link of portfolio.links) {
    const safeUrl = getSafeExternalUrl(link.url);
    if (safeUrl) result.push({ ...link, safeUrl });
  }
  return result;
}
