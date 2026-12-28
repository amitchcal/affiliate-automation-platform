/**
 * The looks a review site can take (AW-12). Each belongs to a kind of niche:
 * its paper, ink and one accent come from that world, and its typefaces are
 * self-hosted, so a visitor's browser asks no other company for anything.
 */
export interface Theme {
  label: string;
  suits: string;
  paper: string;
  raised: string;
  ink: string;
  text: string;
  muted: string;
  accent: string;
  head: "Newsreader Variable" | "Archivo Variable" | "Source Serif 4 Variable";
  body: "Public Sans Variable" | "Source Serif 4 Variable";
  match: RegExp;
}

export const THEMES = {
  workshop: {
    label: "Workshop", suits: "tools, software and productivity", paper: "#f5f4ef", raised: "#fffefa", ink: "#1c2321", text: "#343d3a", muted: "#59645f", accent: "#9a3a10",
    head: "Archivo Variable", body: "Source Serif 4 Variable", match: /software|tool|app|productiv|tech|comput|password|backup|office|desk|gadget|business|market/i,
  },
  study: {
    label: "Study", suits: "courses, books, languages and learning", paper: "#f4f6f8", raised: "#ffffff", ink: "#182233", text: "#334055", muted: "#566377", accent: "#1c4f80",
    head: "Newsreader Variable", body: "Public Sans Variable", match: /course|learn|book|language|read|school|teach|exam|career|writing|parent/i,
  },
  field: {
    label: "Field", suits: "pets, gardens and the outdoors", paper: "#f3f5ec", raised: "#fdfef9", ink: "#1f2a1b", text: "#38442f", muted: "#5b6852", accent: "#3a6120",
    head: "Source Serif 4 Variable", body: "Public Sans Variable", match: /dog|cat|pet|horse|bird|garden|plant|outdoor|hik|trek|camp|fish|farm/i,
  },
  kitchen: {
    label: "Kitchen", suits: "food, home and crafts", paper: "#f9f4ec", raised: "#fffdf8", ink: "#2d201a", text: "#4b3b33", muted: "#6f5d53", accent: "#97301f",
    head: "Newsreader Variable", body: "Source Serif 4 Variable", match: /food|cook|recipe|bak|kitchen|home|decor|craft|sew|knit|wood|coffee|tea/i,
  },
  studio: {
    label: "Studio", suits: "video, design, art and music", paper: "#f1f4f4", raised: "#ffffff", ink: "#132427", text: "#30444a", muted: "#536669", accent: "#0b5a62",
    head: "Archivo Variable", body: "Public Sans Variable", match: /video|design|art|draw|paint|music|guitar|piano|photo|film|anima|creat/i,
  },
} as const satisfies Record<string, Theme>;
export type ThemeKey = keyof typeof THEMES;
export const THEME_KEYS = Object.keys(THEMES) as ThemeKey[];
export const isTheme = (key: unknown): key is ThemeKey => typeof key === "string" && Object.hasOwn(THEMES, key);

/** The look that fits the niche. Subjects are asked before tools: "video software" is about video. */
export function themeFor(niche: string): ThemeKey {
  return (["studio", "field", "kitchen", "study", "workshop"] as ThemeKey[]).find((key) => THEMES[key].match.test(niche)) ?? "study";
}

/** The theme as CSS variables for the site's own wrapper. */
export function themeStyle(key: string | null | undefined): Record<string, string> | undefined {
  if (!isTheme(key)) return undefined;
  const { paper, raised, ink, text, muted, accent, head, body } = THEMES[key];
  return {
    "--paper": paper, "--raised": raised, "--site-ink": ink, "--site-text": text, "--site-muted": muted, "--accent": accent,
    "--head": `"${head}", ${head.startsWith("Archivo") ? "Arial, sans-serif" : "Georgia, serif"}`,
    "--body": `"${body}", ${body.startsWith("Public") ? "Arial, sans-serif" : "Georgia, serif"}`,
  };
}

/** WCAG contrast between two hex colours. */
export function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
