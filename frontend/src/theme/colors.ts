export const COLORS = {
  // Core 4-color palette
  bg: "#040D12",
  surface: "#183D3D",
  primary: "#5C8374",
  accent: "#93B1A6",

  // Derived dark-teal surfaces & text for crisp readability
  surfaceDeep: "#0B1F22",
  surfaceElevated: "#1F4B4B",
  border: "#2A5858",
  textPrimary: "#F0F7F4",
  textSecondary: "#93B1A6",
  textMuted: "#6F9488",
  white: "#FFFFFF",

  // Semantic status colors (tuned for dark teal contrast)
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
