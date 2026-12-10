export const COLORS = {
  // Core 4-color espresso & warm parchment palette
  bg: "#000000",
  surface: "#1F150C",
  primary: "#412D15",
  accent: "#E1DCC9",

  // Derived warm dark surfaces & text for crisp readability
  surfaceDeep: "#120B06",
  surfaceElevated: "#2E2012",
  border: "#3A2817",
  textPrimary: "#F5F2E8",
  textSecondary: "#E1DCC9",
  textMuted: "#9C8F7A",
  white: "#FFFFFF",

  // Semantic status colors (tuned for dark espresso contrast)
  eventBlue: "#38BDF8",
  taskPurple: "#A78BFA",
  killSwitchRed: "#FB7185",
  overdueAmber: "#F59E0B",
  doneGreen: "#22C55E",
  incompleteSky: "#38BDF8",
  canceledGrey: "#64748B",

  // Error surface on dark theme
  errorBg: "#2A1215",
  errorBorder: "#7F1D1D",
  errorText: "#FCA5A5",
  errorHeading: "#FECACA",
} as const;
