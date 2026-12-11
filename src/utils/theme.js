export const PRIMARY_PRESETS = [
  { name: "Terracotta", hex: "#972B16" },
  { name: "Ocean Blue", hex: "#1960A3" },
  { name: "Emerald", hex: "#166534" },
  { name: "Royal Indigo", hex: "#4338CA" },
  { name: "Plum Violet", hex: "#6D28D9" },
  { name: "Charcoal", hex: "#1F2937" }
];

export const SURFACE_PRESETS = {
  warm: {
    label: "Warm Cream",
    vars: {
      "--color-light-background": "#FFF8F6",
      "--color-light-on-background": "#251916",
      "--color-light-surface": "#FFF8F6",
      "--color-light-surface-dim": "#ECD5D1",
      "--color-light-surface-bright": "#FFF8F6",
      "--color-light-surface-container-lowest": "#FFFFFF",
      "--color-light-surface-container-low": "#FFF0EE",
      "--color-light-surface-container": "#FFE9E5",
      "--color-light-surface-container-high": "#FAE3DE",
      "--color-light-surface-container-highest": "#F4DED9",
      "--color-light-on-surface": "#251916",
      "--color-light-surface-variant": "#FCDBD4",
      "--color-light-on-surface-variant": "#58413D",
      "--color-light-outline": "#8B716B",
      "--color-light-outline-variant": "#DFBFB9",
      "--color-light-inverse-surface": "#3B2D2A",
      "--color-light-inverse-on-surface": "#FFEDE9"
    }
  },
  pure: {
    label: "Studio White",
    vars: {
      "--color-light-background": "#F9FAFB",
      "--color-light-on-background": "#111827",
      "--color-light-surface": "#F9FAFB",
      "--color-light-surface-dim": "#E5E7EB",
      "--color-light-surface-bright": "#FFFFFF",
      "--color-light-surface-container-lowest": "#FFFFFF",
      "--color-light-surface-container-low": "#F3F4F6",
      "--color-light-surface-container": "#E5E7EB",
      "--color-light-surface-container-high": "#D1D5DB",
      "--color-light-surface-container-highest": "#9CA3AF",
      "--color-light-on-surface": "#111827",
      "--color-light-surface-variant": "#E5E7EB",
      "--color-light-on-surface-variant": "#4B5563",
      "--color-light-outline": "#6B7280",
      "--color-light-outline-variant": "#E5E7EB",
      "--color-light-inverse-surface": "#111827",
      "--color-light-inverse-on-surface": "#F9FAFB"
    }
  },
  slate: {
    label: "Cool Slate",
    vars: {
      "--color-light-background": "#F1F5F9",
      "--color-light-on-background": "#0F172A",
      "--color-light-surface": "#F1F5F9",
      "--color-light-surface-dim": "#CBD5E1",
      "--color-light-surface-bright": "#F8FAFC",
      "--color-light-surface-container-lowest": "#FFFFFF",
      "--color-light-surface-container-low": "#E2E8F0",
      "--color-light-surface-container": "#CBD5E1",
      "--color-light-surface-container-high": "#94A3B8",
      "--color-light-surface-container-highest": "#64748B",
      "--color-light-on-surface": "#0F172A",
      "--color-light-surface-variant": "#E2E8F0",
      "--color-light-on-surface-variant": "#475569",
      "--color-light-outline": "#64748B",
      "--color-light-outline-variant": "#CBD5E1",
      "--color-light-inverse-surface": "#0F172A",
      "--color-light-inverse-on-surface": "#F8FAFC"
    }
  },
  dark: {
    label: "Midnight Dark",
    vars: {
      "--color-light-background": "#0F1117",
      "--color-light-on-background": "#F3F4F6",
      "--color-light-surface": "#0F1117",
      "--color-light-surface-dim": "#161922",
      "--color-light-surface-bright": "#1E222D",
      "--color-light-surface-container-lowest": "#171A23",
      "--color-light-surface-container-low": "#1F2430",
      "--color-light-surface-container": "#262C3A",
      "--color-light-surface-container-high": "#2D3445",
      "--color-light-surface-container-highest": "#363F54",
      "--color-light-on-surface": "#F3F4F6",
      "--color-light-surface-variant": "#262C3A",
      "--color-light-on-surface-variant": "#9CA3AF",
      "--color-light-outline": "#6B7280",
      "--color-light-outline-variant": "#2C3242",
      "--color-light-inverse-surface": "#F3F4F6",
      "--color-light-inverse-on-surface": "#111827"
    }
  }
};

const RADIUS_PRESETS = {
  sharp: {
    "--radius-sm": "2px",
    "--radius-DEFAULT": "3px",
    "--radius-md": "4px",
    "--radius-lg": "6px",
    "--radius-xl": "8px"
  },
  balanced: {
    "--radius-sm": "4px",
    "--radius-DEFAULT": "8px",
    "--radius-md": "12px",
    "--radius-lg": "16px",
    "--radius-xl": "24px"
  },
  rounded: {
    "--radius-sm": "8px",
    "--radius-DEFAULT": "14px",
    "--radius-md": "20px",
    "--radius-lg": "26px",
    "--radius-xl": "32px"
  }
};

function parseHex(hex) {
  const clean = String(hex || "").replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [151, 43, 22];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function toHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function applyUiTheme(theme = {}) {
  const root = document.documentElement;
  const surface = SURFACE_PRESETS[theme.surfacePreset] || SURFACE_PRESETS.warm;
  for (const [key, value] of Object.entries(surface.vars)) {
    root.style.setProperty(key, value);
  }

  const [r, g, b] = parseHex(theme.primaryColor || "#972B16");
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const hoverColor = toHex(r * 0.85 + 32, g * 0.85 + 32, b * 0.85 + 32);
  root.style.setProperty("--color-light-primary", toHex(r, g, b));
  root.style.setProperty("--color-light-primary-container", hoverColor);
  root.style.setProperty("--color-light-on-primary", luminance > 0.65 ? "#111827" : "#FFFFFF");

  const radius = RADIUS_PRESETS[theme.borderRadius] || RADIUS_PRESETS.balanced;
  for (const [key, value] of Object.entries(radius)) {
    root.style.setProperty(key, value);
  }

  if (theme.compactMode) {
    root.style.setProperty("--spacing-page-margin", "16px");
    root.style.setProperty("--spacing-gutter-lg", "16px");
    root.style.setProperty("--spacing-gutter-xl", "20px");
  } else {
    root.style.setProperty("--spacing-page-margin", "24px");
    root.style.setProperty("--spacing-gutter-lg", "24px");
    root.style.setProperty("--spacing-gutter-xl", "32px");
  }
}
