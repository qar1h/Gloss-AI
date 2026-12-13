// The colour system (v12, plan section 9): the token table, the WCAG contrast of every pair the
// popup and button use, the page-background rule that picks light or dark, and a scan that keeps
// every other colour out of src/content/ui.

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TOKENS, contrastRatio, pickTheme, resolveThemeSetting, themeCss, type Rgba, type ThemeName } from './theme';

const MODES: ThemeName[] = ['light', 'dark'];

const rgb = (r: number, g: number, b: number, a = 1): Rgba => ({ r, g, b, a });

describe('theme — tokens', () => {
  it('TOKENS match the spec table', () => {
    expect(TOKENS).toEqual({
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
    });
  });

  it('every text pair ≥ 4.5:1 in both modes', () => {
    for (const mode of MODES) {
      const t = TOKENS[mode];
      const pairs: [string, string, string][] = [];
      for (const fg of ['text', 'muted'] as const) {
        for (const bg of ['surface', 'surface2', 'soft'] as const) pairs.push([`${fg} on ${bg}`, t[fg], t[bg]]);
      }
      pairs.push(['strongText on strong', t.strongText, t.strong]);
      for (const [name, fg, bg] of pairs) {
        expect(contrastRatio(fg, bg), `${mode}: ${name}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('focus ring ≥ 3:1', () => {
    for (const mode of MODES) {
      expect(contrastRatio(TOKENS[mode].strong, TOKENS[mode].surface), mode).toBeGreaterThanOrEqual(3);
    }
  });

  it('controlBorder ≥ 3:1 on Surface and Surface 2 in both modes', () => {
    for (const mode of MODES) {
      const t = TOKENS[mode];
      expect(contrastRatio(t.controlBorder, t.surface), `${mode} on surface`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(t.controlBorder, t.surface2), `${mode} on surface2`).toBeGreaterThanOrEqual(3);
    }
  });

  it('controlBorder check fails below 3:1 (the formula is real)', () => {
    // A grey that is visibly too faint for a control outline on white.
    expect(contrastRatio('#BBBBBB', '#FFFFFF')).toBeLessThan(3);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5); // order does not matter
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('soft border ratio recorded', () => {
    // Recorded, not required: Border only draws dividers and the popup's edge (spec, conflict 17).
    // If a token changes, this shows what the new ratio is.
    const round = (n: number) => Math.round(n * 100) / 100;
    expect({
      light: [round(contrastRatio(TOKENS.light.border, TOKENS.light.surface)), round(contrastRatio(TOKENS.light.border, TOKENS.light.surface2))],
      dark: [round(contrastRatio(TOKENS.dark.border, TOKENS.dark.surface)), round(contrastRatio(TOKENS.dark.border, TOKENS.dark.surface2))],
    }).toEqual({ light: [1.43, 1.31], dark: [1.68, 1.43] });
  });

  it('themeCss writes every token for both modes under data-theme, and the shadow only in light', () => {
    const css = themeCss();
    for (const mode of MODES) {
      const block = new RegExp(`\\[data-theme="${mode}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1];
      expect(block, mode).toBeDefined();
      expect(block).toContain(`--gl-surface: ${TOKENS[mode].surface};`);
      expect(block).toContain(`--gl-surface-2: ${TOKENS[mode].surface2};`);
      expect(block).toContain(`--gl-border: ${TOKENS[mode].border};`);
      expect(block).toContain(`--gl-control-border: ${TOKENS[mode].controlBorder};`);
      expect(block).toContain(`--gl-text: ${TOKENS[mode].text};`);
      expect(block).toContain(`--gl-muted: ${TOKENS[mode].muted};`);
      expect(block).toContain(`--gl-strong: ${TOKENS[mode].strong};`);
      expect(block).toContain(`--gl-strong-text: ${TOKENS[mode].strongText};`);
      expect(block).toContain(`--gl-soft: ${TOKENS[mode].soft};`);
      expect(block).toContain(`color-scheme: ${mode};`);
    }
    const dark = /\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(css)![1]!;
    expect(dark).toContain('--gl-shadow: transparent;');
  });

  it('a stored theme setting is read back as one of the three, else auto', () => {
    expect(resolveThemeSetting('light')).toBe('light');
    expect(resolveThemeSetting('dark')).toBe('dark');
    expect(resolveThemeSetting('auto')).toBe('auto');
    expect(resolveThemeSetting('sepia')).toBe('auto');
    expect(resolveThemeSetting(null)).toBe('auto');
    expect(resolveThemeSetting(undefined)).toBe('auto');
  });
});

describe('theme — pickTheme (layers from the highlight upward)', () => {
  it('pickTheme: first opaque dark → dark', () => {
    expect(pickTheme([rgb(0, 0, 0), rgb(255, 255, 255)], 'auto')).toBe('dark');
    expect(pickTheme([rgb(255, 255, 255), rgb(0, 0, 0)], 'auto')).toBe('light');
  });

  it('alpha-0 layers skipped', () => {
    expect(pickTheme([rgb(255, 255, 255, 0), rgb(255, 255, 255, 0), rgb(15, 15, 15)], 'auto')).toBe('dark');
    expect(pickTheme([rgb(0, 0, 0, 0), rgb(250, 249, 249)], 'auto')).toBe('light');
  });

  it('a 5 % white overlay on rgb(25,25,25) is dark (claude.ai, P5)', () => {
    // hsl(none 0% 100% / 0.05) on div[data-autoscroll-container] rgb(25,25,25). The first-draft rule
    // took the overlay as the background and read LIGHT on a dark page.
    expect(pickTheme([rgb(0, 0, 0, 0), rgb(255, 255, 255, 0.05), rgb(25, 25, 25)], 'auto')).toBe('dark');
  });

  it('a 5 % near-black overlay (hsl(none 0% 4.31373% / 0.05)) on rgb(255,255,255) is light (claude.ai light, P5)', () => {
    expect(pickTheme([rgb(0, 0, 0, 0), rgb(11, 11, 11, 0.05), rgb(255, 255, 255)], 'auto')).toBe('light');
  });

  it("P5's colours: ChatGPT bubble rgb(23,62,118) dark, rgb(232,243,254) light; Gemini app span rgb(23,23,23) dark, rgb(242,240,240) light", () => {
    expect(pickTheme([rgb(23, 62, 118), rgb(0, 0, 0)], 'auto')).toBe('dark');
    expect(pickTheme([rgb(232, 243, 254), rgb(252, 252, 252)], 'auto')).toBe('light');
    expect(pickTheme([rgb(23, 23, 23), rgb(15, 15, 15)], 'auto')).toBe('dark');
    expect(pickTheme([rgb(242, 240, 240), rgb(250, 249, 249)], 'auto')).toBe('light');
    // The answer bodies themselves.
    expect(pickTheme([rgb(0, 0, 0)], 'auto')).toBe('dark');
    expect(pickTheme([rgb(252, 252, 252)], 'auto')).toBe('light');
    expect(pickTheme([rgb(15, 15, 15)], 'auto')).toBe('dark');
    expect(pickTheme([rgb(250, 249, 249)], 'auto')).toBe('light');
  });

  it('a 90 % white layer over black is light (compositing, not skipping)', () => {
    expect(pickTheme([rgb(255, 255, 255, 0.9), rgb(0, 0, 0)], 'auto')).toBe('light');
    // And the other way round: a 90 % black layer over white is dark.
    expect(pickTheme([rgb(0, 0, 0, 0.9), rgb(255, 255, 255)], 'auto')).toBe('dark');
  });

  it('translucent layers composite in paint order: the one nearest the base first', () => {
    // Base black; above it 50 % white (→ 127.5); above that 50 % black (→ 63.75): dark.
    // In the wrong order (black first, then white) it would be 191: light.
    expect(pickTheme([rgb(0, 0, 0, 0.5), rgb(255, 255, 255, 0.5), rgb(0, 0, 0)], 'auto')).toBe('dark');
  });

  it('layers above the first opaque one are all that count; those beneath it are hidden', () => {
    expect(pickTheme([rgb(255, 255, 255, 0.05), rgb(25, 25, 25), rgb(255, 255, 255)], 'auto')).toBe('dark');
  });

  it('all transparent → light, or the setting', () => {
    expect(pickTheme([], 'auto')).toBe('light');
    expect(pickTheme([rgb(0, 0, 0, 0), rgb(0, 0, 0, 0)], 'auto')).toBe('light');
    // Translucent with nothing opaque beneath: still nothing opaque found.
    expect(pickTheme([rgb(0, 0, 0, 0.5)], 'auto')).toBe('light');
    expect(pickTheme([], 'dark')).toBe('dark');
    expect(pickTheme([rgb(0, 0, 0, 0)], 'light')).toBe('light');
  });

  it('setting light/dark wins over the page', () => {
    expect(pickTheme([rgb(0, 0, 0)], 'light')).toBe('light');
    expect(pickTheme([rgb(255, 255, 255)], 'dark')).toBe('dark');
  });
});

// ---- the colour-literal scan ----------------------------------------------------------------------

const FUNCTIONS = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
const HEX = /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/gi;
// prettier-ignore
const NAMED = ['aliceblue','antiquewhite','aqua','aquamarine','azure','beige','bisque','black','blanchedalmond','blue','blueviolet','brown','burlywood','cadetblue','chartreuse','chocolate','coral','cornflowerblue','cornsilk','crimson','cyan','darkblue','darkcyan','darkgoldenrod','darkgray','darkgreen','darkgrey','darkkhaki','darkmagenta','darkolivegreen','darkorange','darkorchid','darkred','darksalmon','darkseagreen','darkslateblue','darkslategray','darkslategrey','darkturquoise','darkviolet','deeppink','deepskyblue','dimgray','dimgrey','dodgerblue','firebrick','floralwhite','forestgreen','fuchsia','gainsboro','ghostwhite','gold','goldenrod','gray','green','greenyellow','grey','honeydew','hotpink','indianred','indigo','ivory','khaki','lavender','lavenderblush','lawngreen','lemonchiffon','lightblue','lightcoral','lightcyan','lightgoldenrodyellow','lightgray','lightgreen','lightgrey','lightpink','lightsalmon','lightseagreen','lightskyblue','lightslategray','lightslategrey','lightsteelblue','lightyellow','lime','limegreen','linen','magenta','maroon','mediumaquamarine','mediumblue','mediumorchid','mediumpurple','mediumseagreen','mediumslateblue','mediumspringgreen','mediumturquoise','mediumvioletred','midnightblue','mintcream','mistyrose','moccasin','navajowhite','navy','oldlace','olive','olivedrab','orange','orangered','orchid','palegoldenrod','palegreen','paleturquoise','palevioletred','papayawhip','peachpuff','peru','pink','plum','powderblue','purple','rebeccapurple','red','rosybrown','royalblue','saddlebrown','salmon','sandybrown','seagreen','seashell','sienna','silver','skyblue','slateblue','slategray','slategrey','snow','springgreen','steelblue','tan','teal','thistle','tomato','turquoise','violet','wheat','white','whitesmoke','yellow','yellowgreen'];
const NAMED_WORD = new RegExp(`\\b(?:${NAMED.join('|')})\\b`, 'gi');
// The start of a CSS declaration (`prop:`): at a line start or after `{`, `;`, a quote, a backtick or
// the end of a comment, so a declaration inside a style string or after `/* edge */` is seen too.
const DECLARATION_START = /(?:^|[{;'"`]|\*\/)[ \t]*-{0,2}[a-z][a-z-]*[ \t]*:/gim;
const QUOTED = /(['"`])([^'"`\n]*)\1/g;

/**
 * The value that follows a declaration's `:`, or null when what follows is a selector.
 * It ends at `;`, `}`, a quote or a backtick, or at the end of the line; a `${...}` interpolation is
 * skipped over; it carries on to the next line only when nothing is written yet or the line ended in
 * a comma (`box-shadow:\n  0 0 4px #ccc;`). A `{` ends it as a selector (`a:hover #face {`).
 */
function declarationValue(source: string, from: number): string | null {
  let value = '';
  for (let i = from; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === '$' && source[i + 1] === '{') {
      const close = source.indexOf('}', i);
      if (close < 0) break;
      value += ' ';
      i = close;
    } else if (ch === '{') {
      return null;
    } else if (ch === ';' || ch === '}' || ch === "'" || ch === '"' || ch === '`') {
      break;
    } else if (ch === '\n') {
      const t = value.trim();
      if (t !== '' && !t.endsWith(',')) break;
      value += ' ';
    } else {
      value += ch;
    }
  }
  return value;
}

/**
 * Every colour literal in `source`: a colour function anywhere; a hex or named colour inside a CSS
 * declaration's value, or as a whole quoted string (`el.style.color = 'red'`). `transparent`,
 * `currentColor`, `inherit` and friends are not colours here. Comments in prose and `#id`
 * selectors are not flagged. `color-mix(...)` is allowed exactly when every colour in it is a
 * `var(--gl-*)`: a literal inside it is found like any other.
 */
function findColourLiterals(source: string): string[] {
  const found = [...source.matchAll(FUNCTIONS)].map((m) => m[0]);
  for (const m of source.matchAll(DECLARATION_START)) {
    const value = declarationValue(source, m.index! + m[0].length);
    if (value === null) continue;
    found.push(...[...value.matchAll(HEX)].map((h) => h[0]), ...[...value.matchAll(NAMED_WORD)].map((n) => n[0]));
  }
  for (const m of source.matchAll(QUOTED)) {
    const inner = m[2]!.trim();
    if (new RegExp(`^${HEX.source}$`, 'i').test(inner) || NAMED.includes(inner.toLowerCase())) found.push(inner);
  }
  return found;
}

describe('theme — no colour outside theme.ts', () => {
  it('the scanner finds colours in values and quoted strings, and not selectors or prose', () => {
    expect(findColourLiterals('.a { color: #fff; }')).toEqual(['#fff']);
    expect(findColourLiterals('  border: 1px solid #CCCCCC;\n')).toEqual(['#CCCCCC']);
    expect(findColourLiterals('  background: #1a1a1a80\n')).toEqual(['#1a1a1a80']);
    expect(findColourLiterals('box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);')).toEqual(['rgba(']);
    expect(findColourLiterals('x { color: hsl(0 0% 10%) }')).toEqual(['hsl(']);
    expect(findColourLiterals('x { color: oklch(0.2 0 0); background: color(srgb 1 1 1) }')).toEqual(['oklch(', 'color(']);
    expect(findColourLiterals('.a { border: 1px solid red; }')).toEqual(['red']);
    expect(findColourLiterals("el.style.color = 'white';")).toEqual(['white']);
    expect(findColourLiterals("el.style.background = '#abc';")).toEqual(['#abc']);
    // Not colours:
    expect(findColourLiterals('#chat { margin: 0; }')).toEqual([]);
    expect(findColourLiterals('#face { margin: 0; }\n#add:hover { margin: 0 }\na:hover #bead {\n  margin: 0;\n}')).toEqual([]);
    expect(findColourLiterals("doc.querySelector('#popup-close')")).toEqual([]);
    expect(findColourLiterals('x { color: transparent; background: currentColor; border-color: inherit; outline: none }')).toEqual([]);
    expect(findColourLiterals('x { color: var(--gl-text); background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface)) }')).toEqual([]);
    expect(findColourLiterals('// a white overlay on a dark page, a red herring\n/** the words are white */')).toEqual([]);
    expect(findColourLiterals("button.textContent = 'Explain';")).toEqual([]);
    expect(findColourLiterals('const x = &#123;')).toEqual([]);
  });

  it('the scan finds a colour in a style string, after an interpolation, on a continued line and after a comment', () => {
    // review minor T2-1: each of these four slipped past the first scanner.
    expect(findColourLiterals("el.style.cssText = 'color: #f00; background: #fff';")).toEqual(['#f00', '#fff']);
    expect(findColourLiterals('const s = `border: 1px solid ${w} #ccc;`;')).toEqual(['#ccc']);
    expect(findColourLiterals('const s = `border: ${a}px solid ${w.x} red;`;')).toEqual(['red']);
    expect(findColourLiterals('box-shadow:\n  0 0 4px #ccc;')).toEqual(['#ccc']);
    expect(findColourLiterals('x { box-shadow:\n    0 0 4px rgb(0 0 0),\n    0 0 1px white; }')).toEqual(['rgb(', 'white']);
    expect(findColourLiterals('/* edge */ color: #ccc;')).toEqual(['#ccc']);
    expect(findColourLiterals('x { /* edge */ border: 1px solid navy }')).toEqual(['navy']);
  });

  it('color-mix is allowed only when every colour in it is a --gl- variable', () => {
    expect(findColourLiterals('background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface));')).toEqual([]);
    expect(findColourLiterals('background: color-mix(in srgb, #fff 50%, var(--gl-surface));')).toEqual(['#fff']);
    expect(findColourLiterals('background: color-mix(in srgb, var(--gl-strong) 50%, red);')).toEqual(['red']);
    expect(findColourLiterals('background: color-mix(in srgb, rgb(0 0 0) 50%, var(--gl-surface));')).toEqual(['rgb(']);
  });

  it('the scan does not flag selectors, prose, a ternary or a multi-line selector list', () => {
    expect(findColourLiterals('a:hover #bead,\n#face { margin: 0 }')).toEqual([]);
    expect(findColourLiterals("el.className = open ? 'a' : 'b';\nconst note = 'Note: see below';")).toEqual([]);
    expect(findColourLiterals('/* a white pill */ .x { margin: 0 }')).toEqual([]);
    expect(findColourLiterals('x { margin:\n  0 6px; }\n#chat { margin: 0 }')).toEqual([]);
  });

  it('no colour literal in src/content/ui outside theme.ts', () => {
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const files = readdirSync(dir).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'theme.ts' && name !== 'cssColor.ts',
    );
    expect(files).toContain('popup.ts');
    expect(files).toContain('explainButton.ts');
    expect(files).toContain('mark.ts');
    const offenders = files.flatMap((name) =>
      findColourLiterals(readFileSync(`${dir}/${name}`, 'utf8')).map((literal) => `${name}: ${literal}`),
    );
    expect(offenders).toEqual([]);
  });
});
