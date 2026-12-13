// The colour system (v12, plan section 9): grey-only light and dark. Every colour the popup and the
// Explain button use comes from TOKENS, written into their shadow roots as CSS custom properties
// (`--gl-*`) under `[data-theme="light|dark"]`; no other file in src/content/ui holds a colour (a
// test scans for one). There is no accent colour on purpose.
//
// Which mode a popup or button takes: the setting (`auto`, `light`, `dark`; options page), and on
// `auto` the page behind the highlight. pickTheme gets that page's background layers, from the
// highlight's element upward, already parsed by the browser (cssColor.ts), and composites the
// translucent ones onto the first opaque one beneath: claude.ai draws its own messages with a 5 %
// white overlay on a dark page, which read alone looks light (P5). The page reading only ever picks
// the look, never content. Pure: no DOM here.

export type ThemeName = 'light' | 'dark';
export type ThemeSetting = 'auto' | 'light' | 'dark';
/** r, g, b 0–255; a 0–1. */
export type Rgba = { r: number; g: number; b: number; a: number };

type TokenName = 'surface' | 'surface2' | 'border' | 'controlBorder' | 'text' | 'muted' | 'strong' | 'strongText' | 'soft';

/** The spec's table. `strongText` is the words on a Strong fill. */
export const TOKENS: Record<ThemeName, Record<TokenName, string>> = {
  light: {
    surface: '#FFFFFF',
    surface2: '#F4F5F7',
    border: '#D5D8DD',
    controlBorder: '#878C93',
    text: '#1B1C1E',
    muted: '#5E6268',
    strong: '#1B1C1E',
    strongText: '#FFFFFF',
    soft: '#EAEBEE',
  },
  dark: {
    surface: '#2B2C31',
    surface2: '#36373D',
    border: '#4C4E55',
    controlBorder: '#808387',
    text: '#ECECEE',
    muted: '#A9ADB4',
    strong: '#ECECEE',
    strongText: '#1B1C1E',
    soft: '#3C3D43',
  },
};

/**
 * The shadow's colour: light mode only (spec: the dark popup stands apart by its lighter surface
 * and its outline, not a heavy shadow). The shadow's geometry stays with each element's CSS.
 */
const SHADOW: Record<ThemeName, string> = {
  light: 'rgba(0, 0, 0, 0.25)',
  dark: 'transparent',
};

const VAR_NAMES: Record<TokenName, string> = {
  surface: '--gl-surface',
  surface2: '--gl-surface-2',
  border: '--gl-border',
  controlBorder: '--gl-control-border',
  text: '--gl-text',
  muted: '--gl-muted',
  strong: '--gl-strong',
  strongText: '--gl-strong-text',
  soft: '--gl-soft',
};

/**
 * Both modes as `[data-theme="…"] { --gl-…: …; }` blocks, for a shadow root's CSS. `color-scheme`
 * makes the browser's own parts (scrollbars, the text box's defaults) follow the mode too.
 */
export function themeCss(): string {
  return (['light', 'dark'] as const)
    .map((mode) => {
      const vars = (Object.keys(VAR_NAMES) as TokenName[]).map((token) => `${VAR_NAMES[token]}: ${TOKENS[mode][token]};`);
      return `[data-theme="${mode}"] { ${[...vars, `--gl-shadow: ${SHADOW[mode]};`, `color-scheme: ${mode};`].join(' ')} }`;
    })
    .join('\n');
}

/** A stored setting, as one of the three; anything else (missing, an old value) is auto. */
export function resolveThemeSetting(value: unknown): ThemeSetting {
  return value === 'light' || value === 'dark' || value === 'auto' ? value : 'auto';
}

/** WCAG 2 relative luminance of an sRGB colour, channels 0–255. */
function relativeLuminance(r: number, g: number, b: number): number {
  const linear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function parseHex(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`contrastRatio takes #RRGGBB colours, got ${hex}`);
  const n = parseInt(match[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The WCAG contrast ratio of two `#RRGGBB` colours, 1–21, in either order. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(...parseHex(a));
  const lb = relativeLuminance(...parseHex(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Light or dark. On `auto`: `layers` are the page's backgrounds from the highlight's element upward.
 * Alpha-0 layers are skipped; the first opaque one is the base, and the translucent ones above it
 * are painted onto it (source-over), the one nearest the base first. Dark when the result's relative
 * luminance is below 0.5. Nothing opaque: light.
 */
export function pickTheme(layers: Rgba[], setting: ThemeSetting): ThemeName {
  if (setting !== 'auto') return setting;
  const above: Rgba[] = [];
  for (const layer of layers) {
    if (layer.a <= 0) continue;
    if (layer.a < 1) {
      above.push(layer);
      continue;
    }
    let { r, g, b } = layer;
    for (let i = above.length - 1; i >= 0; i--) {
      const top = above[i]!;
      r = top.r * top.a + r * (1 - top.a);
      g = top.g * top.a + g * (1 - top.a);
      b = top.b * top.a + b * (1 - top.a);
    }
    return relativeLuminance(r, g, b) < 0.5 ? 'dark' : 'light';
  }
  return 'light';
}
