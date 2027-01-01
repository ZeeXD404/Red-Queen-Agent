import type { PaletteColors, ThemeConfig, ThemePresetId } from './types';

export interface ThemePresetDefinition {
  id: ThemePresetId;
  name: string;
  description: string;
  darkOnly?: boolean;
  dark: PaletteColors;
  light?: PaletteColors;
}

// Exact palette ports from app/src/main/java/com/m57/hermescontrol/theme/presets/
const DEFAULT_DARK: PaletteColors = {
  primary: '#80D5D2',
  onPrimary: '#0F1416',
  primaryContainer: '#303638',
  onPrimaryContainer: '#DEE3E5',
  secondary: '#B2CBD0',
  onSecondary: '#0F1416',
  secondaryContainer: '#252B2D',
  onSecondaryContainer: '#CEE7EC',
  tertiary: '#A3C9EC',
  onTertiary: '#0F1416',
  tertiaryContainer: '#303638',
  onTertiaryContainer: '#DEE3E5',
  background: '#0F1416',
  onBackground: '#DEE3E5',
  surface: '#0F1416',
  onSurface: '#DEE3E5',
  surfaceVariant: '#171C1E',
  onSurfaceVariant: '#BEC8CA',
  surfaceContainerLowest: '#0F1416',
  surfaceContainerLow: '#171C1E',
  surfaceContainer: '#1B2022',
  surfaceContainerHigh: '#252B2D',
  surfaceContainerHighest: '#303638',
  outline: '#889294',
  outlineVariant: '#252B2D',
  status: {
    success: '#81D692',
    successContainer: '#252B2D',
    onSuccess: '#0F1416',
    warning: '#ECC248',
    warningContainer: '#252B2D',
    onWarning: '#0F1416',
    error: '#FFB4AB',
    errorContainer: '#252B2D',
    onError: '#0F1416',
    info: '#8ECEFF',
    infoContainer: '#252B2D',
    onInfo: '#0F1416',
  },
};

const DEFAULT_LIGHT: PaletteColors = {
  primary: '#006A68',
  onPrimary: '#F5FAFC',
  primaryContainer: '#DEE3E5',
  onPrimaryContainer: '#171C1E',
  secondary: '#4A6367',
  onSecondary: '#F5FAFC',
  secondaryContainer: '#E3E8EA',
  onSecondaryContainer: '#051F23',
  tertiary: '#3B6184',
  onTertiary: '#F5FAFC',
  tertiaryContainer: '#DEE3E5',
  onTertiaryContainer: '#171C1E',
  background: '#F5FAFC',
  onBackground: '#171C1E',
  surface: '#F5FAFC',
  onSurface: '#171C1E',
  surfaceVariant: '#EFF4F6',
  onSurfaceVariant: '#3F484A',
  surfaceContainerLowest: '#F5FAFC',
  surfaceContainerLow: '#EFF4F6',
  surfaceContainer: '#E9EEF0',
  surfaceContainerHigh: '#E3E8EA',
  surfaceContainerHighest: '#DEE3E5',
  outline: '#3F484A',
  outlineVariant: '#D0D7D9',
  status: {
    success: '#126D2B',
    successContainer: '#E3E8EA',
    onSuccess: '#F5FAFC',
    warning: '#725C00',
    warningContainer: '#E3E8EA',
    onWarning: '#F5FAFC',
    error: '#BA1A1A',
    errorContainer: '#E3E8EA',
    onError: '#F5FAFC',
    info: '#006393',
    infoContainer: '#E3E8EA',
    onInfo: '#F5FAFC',
  },
};

// Garnet (Red Queen Sovereign Default) — seed #990000
const GARNET_DARK: PaletteColors = {
  ...DEFAULT_DARK,
  primary: '#FFB4AB',
  onPrimary: '#0F1416',
  primaryContainer: '#990000',
  onPrimaryContainer: '#FFDAD6',
  secondary: '#E6B7BE',
  onSecondary: '#0F1416',
  secondaryContainer: '#252B2D',
  onSecondaryContainer: '#F5D5DA',
  tertiary: '#E7BC96',
  onTertiary: '#0F1416',
  tertiaryContainer: '#303638',
  onTertiaryContainer: '#F5DFCB',
};

const GARNET_LIGHT: PaletteColors = {
  ...DEFAULT_LIGHT,
  primary: '#990000',
  onPrimary: '#F5FAFC',
  primaryContainer: '#DEE3E5',
  onPrimaryContainer: '#4D0000',
  secondary: '#7C444D',
  onSecondary: '#F5FAFC',
  secondaryContainer: '#E3E8EA',
  onSecondaryContainer: '#2B1015',
  tertiary: '#734E2E',
  onTertiary: '#F5FAFC',
  tertiaryContainer: '#DEE3E5',
  onTertiaryContainer: '#2A1808',
};

const MONOCHROME_DARK: PaletteColors = {
  primary: '#F2F2F2',
  onPrimary: '#121212',
  primaryContainer: '#363636',
  onPrimaryContainer: '#F2F2F2',
  secondary: '#CCCCCC',
  onSecondary: '#121212',
  secondaryContainer: '#2A2A2A',
  onSecondaryContainer: '#CCCCCC',
  tertiary: '#999999',
  onTertiary: '#121212',
  tertiaryContainer: '#2A2A2A',
  onTertiaryContainer: '#999999',
  background: '#121212',
  onBackground: '#F2F2F2',
  surface: '#121212',
  onSurface: '#F2F2F2',
  surfaceVariant: '#2A2A2A',
  onSurfaceVariant: '#B3B3B3',
  surfaceContainerLowest: '#0A0A0A',
  surfaceContainerLow: '#121212',
  surfaceContainer: '#1E1E1E',
  surfaceContainerHigh: '#2A2A2A',
  surfaceContainerHighest: '#363636',
  outline: '#808080',
  outlineVariant: '#404040',
  status: {
    success: '#999999',
    successContainer: '#2A2A2A',
    onSuccess: '#121212',
    warning: '#CCCCCC',
    warningContainer: '#2A2A2A',
    onWarning: '#121212',
    error: '#F2F2F2',
    errorContainer: '#2A2A2A',
    onError: '#121212',
    info: '#808080',
    infoContainer: '#2A2A2A',
    onInfo: '#121212',
  },
};

const MONOCHROME_LIGHT: PaletteColors = {
  primary: '#121212',
  onPrimary: '#FAFAFA',
  primaryContainer: '#D1D1D1',
  onPrimaryContainer: '#121212',
  secondary: '#333333',
  onSecondary: '#FAFAFA',
  secondaryContainer: '#E0E0E0',
  onSecondaryContainer: '#333333',
  tertiary: '#666666',
  onTertiary: '#FAFAFA',
  tertiaryContainer: '#E0E0E0',
  onTertiaryContainer: '#666666',
  background: '#FAFAFA',
  onBackground: '#121212',
  surface: '#FAFAFA',
  onSurface: '#121212',
  surfaceVariant: '#E0E0E0',
  onSurfaceVariant: '#4D4D4D',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#FAFAFA',
  surfaceContainer: '#F0F0F0',
  surfaceContainerHigh: '#E0E0E0',
  surfaceContainerHighest: '#D1D1D1',
  outline: '#666666',
  outlineVariant: '#CCCCCC',
  status: {
    success: '#666666',
    successContainer: '#E0E0E0',
    onSuccess: '#FAFAFA',
    warning: '#333333',
    warningContainer: '#E0E0E0',
    onWarning: '#FAFAFA',
    error: '#121212',
    errorContainer: '#E0E0E0',
    onError: '#FAFAFA',
    info: '#808080',
    infoContainer: '#E0E0E0',
    onInfo: '#121212',
  },
};

const AMOLED_DARK: PaletteColors = {
  primary: '#FFFFFF',
  onPrimary: '#000000',
  primaryContainer: '#262626',
  onPrimaryContainer: '#FFFFFF',
  secondary: '#CCCCCC',
  onSecondary: '#000000',
  secondaryContainer: '#1A1A1A',
  onSecondaryContainer: '#CCCCCC',
  tertiary: '#999999',
  onTertiary: '#000000',
  tertiaryContainer: '#1A1A1A',
  onTertiaryContainer: '#999999',
  background: '#000000',
  onBackground: '#FFFFFF',
  surface: '#000000',
  onSurface: '#FFFFFF',
  surfaceVariant: '#1A1A1A',
  onSurfaceVariant: '#B3B3B3',
  surfaceContainerLowest: '#000000',
  surfaceContainerLow: '#000000',
  surfaceContainer: '#0D0D0D',
  surfaceContainerHigh: '#1A1A1A',
  surfaceContainerHighest: '#262626',
  outline: '#808080',
  outlineVariant: '#404040',
  status: DEFAULT_DARK.status,
};

const GRUVBOX_DARK: PaletteColors = {
  primary: '#FABD2F',
  onPrimary: '#1D2021',
  primaryContainer: '#504945',
  onPrimaryContainer: '#FBF1C7',
  secondary: '#83A598',
  onSecondary: '#1D2021',
  secondaryContainer: '#3C3836',
  onSecondaryContainer: '#EBDBB2',
  tertiary: '#D3869B',
  onTertiary: '#1D2021',
  tertiaryContainer: '#504945',
  onTertiaryContainer: '#FBF1C7',
  background: '#1D2021',
  onBackground: '#EBDBB2',
  surface: '#1D2021',
  onSurface: '#EBDBB2',
  surfaceVariant: '#282828',
  onSurfaceVariant: '#BDAE93',
  surfaceContainerLowest: '#1D2021',
  surfaceContainerLow: '#282828',
  surfaceContainer: '#32302F',
  surfaceContainerHigh: '#3C3836',
  surfaceContainerHighest: '#504945',
  outline: '#928374',
  outlineVariant: '#3C3836',
  status: {
    success: '#B8BB26',
    successContainer: '#3C3836',
    onSuccess: '#1D2021',
    warning: '#FABD2F',
    warningContainer: '#3C3836',
    onWarning: '#1D2021',
    error: '#FB4934',
    errorContainer: '#3C3836',
    onError: '#1D2021',
    info: '#83A598',
    infoContainer: '#3C3836',
    onInfo: '#1D2021',
  },
};

const GRUVBOX_LIGHT: PaletteColors = {
  primary: '#B57614',
  onPrimary: '#FBF1C7',
  primaryContainer: '#D5C4A1',
  onPrimaryContainer: '#3C3836',
  secondary: '#076678',
  onSecondary: '#FBF1C7',
  secondaryContainer: '#EBDBB2',
  onSecondaryContainer: '#282828',
  tertiary: '#8F3F71',
  onTertiary: '#FBF1C7',
  tertiaryContainer: '#D5C4A1',
  onTertiaryContainer: '#3C3836',
  background: '#FBF1C7',
  onBackground: '#3C3836',
  surface: '#FBF1C7',
  onSurface: '#3C3836',
  surfaceVariant: '#F2E5BC',
  onSurfaceVariant: '#665C54',
  surfaceContainerLowest: '#FBF1C7',
  surfaceContainerLow: '#F2E5BC',
  surfaceContainer: '#EBDBB2',
  surfaceContainerHigh: '#E2D0A4',
  surfaceContainerHighest: '#D5C4A1',
  outline: '#7C6F64',
  outlineVariant: '#D5C4A1',
  status: {
    success: '#79740E',
    successContainer: '#EBDBB2',
    onSuccess: '#FBF1C7',
    warning: '#B57614',
    warningContainer: '#EBDBB2',
    onWarning: '#FBF1C7',
    error: '#9D0006',
    errorContainer: '#EBDBB2',
    onError: '#FBF1C7',
    info: '#076678',
    infoContainer: '#EBDBB2',
    onInfo: '#FBF1C7',
  },
};

const CATPPUCCIN_DARK: PaletteColors = {
  primary: '#CBA6F7',
  onPrimary: '#11111B',
  primaryContainer: '#45475A',
  onPrimaryContainer: '#CDD6F4',
  secondary: '#89B4FA',
  onSecondary: '#11111B',
  secondaryContainer: '#313244',
  onSecondaryContainer: '#CDD6F4',
  tertiary: '#F38BA8',
  onTertiary: '#11111B',
  tertiaryContainer: '#45475A',
  onTertiaryContainer: '#CDD6F4',
  background: '#1E1E2E',
  onBackground: '#CDD6F4',
  surface: '#1E1E2E',
  onSurface: '#CDD6F4',
  surfaceVariant: '#181825',
  onSurfaceVariant: '#BAC2DE',
  surfaceContainerLowest: '#11111B',
  surfaceContainerLow: '#181825',
  surfaceContainer: '#1E1E2E',
  surfaceContainerHigh: '#313244',
  surfaceContainerHighest: '#45475A',
  outline: '#7F849C',
  outlineVariant: '#313244',
  status: {
    success: '#A6E3A1',
    successContainer: '#313244',
    onSuccess: '#11111B',
    warning: '#F9E2AF',
    warningContainer: '#313244',
    onWarning: '#11111B',
    error: '#F38BA8',
    errorContainer: '#313244',
    onError: '#11111B',
    info: '#89DCEB',
    infoContainer: '#313244',
    onInfo: '#11111B',
  },
};

const CATPPUCCIN_LIGHT: PaletteColors = {
  primary: '#8839EF',
  onPrimary: '#EFF1F5',
  primaryContainer: '#CCD0DA',
  onPrimaryContainer: '#4C4F69',
  secondary: '#1E66F5',
  onSecondary: '#EFF1F5',
  secondaryContainer: '#DCE0E8',
  onSecondaryContainer: '#4C4F69',
  tertiary: '#D20F39',
  onTertiary: '#EFF1F5',
  tertiaryContainer: '#CCD0DA',
  onTertiaryContainer: '#4C4F69',
  background: '#EFF1F5',
  onBackground: '#4C4F69',
  surface: '#EFF1F5',
  onSurface: '#4C4F69',
  surfaceVariant: '#E6E9EF',
  onSurfaceVariant: '#5C5F77',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#E6E9EF',
  surfaceContainer: '#DCE0E8',
  surfaceContainerHigh: '#CCD0DA',
  surfaceContainerHighest: '#BCC0CC',
  outline: '#7C7F93',
  outlineVariant: '#CCD0DA',
  status: {
    success: '#40A02B',
    successContainer: '#DCE0E8',
    onSuccess: '#EFF1F5',
    warning: '#DF8E1D',
    warningContainer: '#DCE0E8',
    onWarning: '#EFF1F5',
    error: '#D20F39',
    errorContainer: '#DCE0E8',
    onError: '#EFF1F5',
    info: '#04A5E5',
    infoContainer: '#DCE0E8',
    onInfo: '#EFF1F5',
  },
};

const NORD_DARK: PaletteColors = {
  primary: '#88C0D0',
  onPrimary: '#2E3440',
  primaryContainer: '#4C566A',
  onPrimaryContainer: '#ECEFF4',
  secondary: '#81A1C1',
  onSecondary: '#2E3440',
  secondaryContainer: '#434C5E',
  onSecondaryContainer: '#D8DEE9',
  tertiary: '#B48EAD',
  onTertiary: '#0F1218',
  tertiaryContainer: '#4C566A',
  onTertiaryContainer: '#ECEFF4',
  background: '#2E3440',
  onBackground: '#ECEFF4',
  surface: '#2E3440',
  onSurface: '#ECEFF4',
  surfaceVariant: '#3B4252',
  onSurfaceVariant: '#D8DEE9',
  surfaceContainerLowest: '#2E3440',
  surfaceContainerLow: '#3B4252',
  surfaceContainer: '#434C5E',
  surfaceContainerHigh: '#4C566A',
  surfaceContainerHighest: '#4C566A',
  outline: '#D8DEE9',
  outlineVariant: '#434C5E',
  status: {
    success: '#A3BE8C',
    successContainer: '#434C5E',
    onSuccess: '#2E3440',
    warning: '#EBCB8B',
    warningContainer: '#434C5E',
    onWarning: '#2E3440',
    error: '#DE858F',
    errorContainer: '#434C5E',
    onError: '#0F1218',
    info: '#81A1C1',
    infoContainer: '#434C5E',
    onInfo: '#2E3440',
  },
};

const NORD_LIGHT: PaletteColors = {
  primary: '#486991',
  onPrimary: '#ECEFF4',
  primaryContainer: '#D8DEE9',
  onPrimaryContainer: '#2E3440',
  secondary: '#81A1C1',
  onSecondary: '#2E3440',
  secondaryContainer: '#E5E9F0',
  onSecondaryContainer: '#3B4252',
  tertiary: '#B48EAD',
  onTertiary: '#0F1218',
  tertiaryContainer: '#D8DEE9',
  onTertiaryContainer: '#2E3440',
  background: '#ECEFF4',
  onBackground: '#2E3440',
  surface: '#ECEFF4',
  onSurface: '#2E3440',
  surfaceVariant: '#E5E9F0',
  onSurfaceVariant: '#434C5E',
  surfaceContainerLowest: '#ECEFF4',
  surfaceContainerLow: '#E5E9F0',
  surfaceContainer: '#E5E9F0',
  surfaceContainerHigh: '#D8DEE9',
  surfaceContainerHighest: '#D8DEE9',
  outline: '#434C5E',
  outlineVariant: '#D8DEE9',
  status: {
    success: '#A3BE8C',
    successContainer: '#E5E9F0',
    onSuccess: '#2E3440',
    warning: '#EBCB8B',
    warningContainer: '#E5E9F0',
    onWarning: '#2E3440',
    error: '#A53547',
    errorContainer: '#E5E9F0',
    onError: '#ECEFF4',
    info: '#81A1C1',
    infoContainer: '#E5E9F0',
    onInfo: '#2E3440',
  },
};

export const THEME_PRESETS: Record<ThemePresetId, ThemePresetDefinition> = {
  garnet: {
    id: 'garnet',
    name: 'Garnet (Red Queen)',
    description: 'Deep crimson sovereign accents over architectural slate surfaces.',
    dark: GARNET_DARK,
    light: GARNET_LIGHT,
  },
  default: {
    id: 'default',
    name: 'Default (Slate)',
    description: 'Cool slate neutral surfaces with luminous teal accents.',
    dark: DEFAULT_DARK,
    light: DEFAULT_LIGHT,
  },
  monochrome: {
    id: 'monochrome',
    name: 'Monochrome',
    description: 'Pure grayscale luminance hierarchy with zero hue distraction.',
    dark: MONOCHROME_DARK,
    light: MONOCHROME_LIGHT,
  },
  gruvbox: {
    id: 'gruvbox',
    name: 'Gruvbox',
    description: 'Retro warm dark/parchment surfaces with amber and sage highlights.',
    dark: GRUVBOX_DARK,
    light: GRUVBOX_LIGHT,
  },
  catppuccin: {
    id: 'catppuccin',
    name: 'Catppuccin',
    description: 'Mocha dark and Latte light pastel engineering palette.',
    dark: CATPPUCCIN_DARK,
    light: CATPPUCCIN_LIGHT,
  },
  amoled: {
    id: 'amoled',
    name: 'AMOLED',
    description: 'True #000000 black surfaces (dark-only; light mode falls back to Default).',
    darkOnly: true,
    dark: AMOLED_DARK,
  },
  nord: {
    id: 'nord',
    name: 'Nord',
    description: 'Arctic Polar Night & Snow Storm surfaces with Frost accents.',
    dark: NORD_DARK,
    light: NORD_LIGHT,
  },
};

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickReadableForeground(bgHex: string, darkInk = '#0F1416', lightInk = '#F5FAFC'): string {
  return contrastRatio(bgHex, darkInk) >= contrastRatio(bgHex, lightInk) ? darkInk : lightInk;
}

export interface ResolvedThemeResult {
  palette: PaletteColors;
  effectiveMode: 'dark' | 'light';
  usedModeFallback: boolean;
  accentAdjusted: boolean;
  backgroundAdjusted: boolean;
  userBubbleBg: string;
  userBubbleFg: string;
}

export function resolveThemePalette(
  config: ThemeConfig,
  systemIsDark = true,
): ResolvedThemeResult {
  const requestedMode: 'dark' | 'light' =
    config.mode === 'system' ? (systemIsDark ? 'dark' : 'light') : config.mode;

  const presetDef = THEME_PRESETS[config.preset] ?? THEME_PRESETS.garnet;

  let usedModeFallback = false;
  let basePalette: PaletteColors;
  if (requestedMode === 'light' && presetDef.darkOnly) {
    // Per THEMES.md: AMOLED is dark-only; light mode falls back to Default Light
    basePalette = DEFAULT_LIGHT;
    usedModeFallback = true;
  } else if (requestedMode === 'light' && presetDef.light) {
    basePalette = presetDef.light;
  } else {
    basePalette = presetDef.dark;
  }

  let palette: PaletteColors = { ...basePalette, status: { ...basePalette.status } };
  let accentAdjusted = false;
  let backgroundAdjusted = false;

  if (config.customBackground && parseHexRgb(config.customBackground)) {
    const bgLum = relativeLuminance(config.customBackground);
    const wantsDark = requestedMode === 'dark';
    const validForMode = wantsDark ? bgLum < 0.18 : bgLum > 0.55;
    if (validForMode) {
      palette.background = config.customBackground;
      palette.surface = config.customBackground;
      palette.surfaceContainerLowest = config.customBackground;
    } else {
      backgroundAdjusted = true;
    }
  }

  if (config.customAccent && parseHexRgb(config.customAccent)) {
    const ratio = contrastRatio(config.customAccent, palette.surface);
    if (ratio >= 3.0) {
      palette.primary = config.customAccent;
      palette.onPrimary = pickReadableForeground(config.customAccent);
    } else {
      accentAdjusted = true;
      palette.primary = config.customAccent;
      palette.onPrimary = pickReadableForeground(config.customAccent);
    }
  }

  let userBubbleBg = palette.primaryContainer;
  let userBubbleFg = palette.onPrimaryContainer;
  if (config.bubbleStyle === 'solid') {
    userBubbleBg = palette.primary;
    userBubbleFg = palette.onPrimary;
  } else if (config.bubbleStyle === 'neutral') {
    userBubbleBg = palette.surfaceContainerHigh;
    userBubbleFg = palette.onSurface;
  }

  return {
    palette,
    effectiveMode: requestedMode,
    usedModeFallback,
    accentAdjusted,
    backgroundAdjusted,
    userBubbleBg,
    userBubbleFg,
  };
}
