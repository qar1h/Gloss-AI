# v11: Gemini app (gemini.google.com) Support — Plan, Phase 0 (before any capture)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Work on a plain branch (`v11-gemini-app`), no ledger, no worktree. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Highlighting text on gemini.google.com gives a correct explanation, with chunking, indexing and retrieval working on its chats, and claude.ai and chatgpt.com behaving exactly as they do today.

**Status of this document:** written BEFORE any Gemini fixture exists. Everything about Gemini's DOM below is either (a) a question with the capture or probe that answers it, or (b) a hypothesis marked **UNVERIFIED**. No selector in this file may be used in code. The fixtures decide. Phase 1 replaces the hypotheses with what the fixtures show.

## Naming (read first)

"Gemini" now means two different things in this project:

| Term in this plan | What it is | Where it lives |
|---|---|---|
| **Gemini app** (the site) | gemini.google.com, the chat site we read | `src/sites/geminiApp*.ts` (new), fixtures `fixtures/gemini-app-*.html` |
| **Gemini API** (our LLM) | the `streamGenerateContent` endpoint that writes our explanations | `src/llm/gemini.ts` (unchanged) |

Proposed: `SiteId = 'gemini-app'`, adapter `geminiAppAdapter`. "Gemini app" is Google's own name for the site, and it keeps `grep gemini` readable: `llm/gemini` is the API, `sites/geminiApp` is the site.

**Places that are ambiguous today** (found by grep; all are outside `src/sites/`):

| Where | Text | Problem on gemini.google.com |
|---|---|---|
| `src/content/explainCall.ts:35` | "No reply from Gemini for 60 seconds…" | Reads as "the site didn't reply". User-visible. |
| `src/background/handleExplain.ts:53` | "Unknown error while calling Gemini." | User-visible. |
| `src/llm/gemini.ts:59,65,109,118,177` | "Gemini blocked the request…", "Gemini stopped without a full answer…", "Gemini request failed (…)", "Gemini response had no readable body.", "Gemini returned no text…" | User-visible in the popup's error line. |
| `src/content/index.ts:147`, `src/content/threadState.ts:172` | debug label "prompt sent to Gemini" | Console only, still ambiguous. |
| `CLAUDE.md`, Known limitations | "Gemini is a different model from the one that wrote the answer" | On the Gemini app the answer WAS written by a Gemini model. What stays true: our explanation is a separate API call with no memory of that chat. |
| `CLAUDE.md`, v11 heading and status | "Gemini support" | Fine as a title, but should say "Gemini app (gemini.google.com)". |

Fine as they are: `handleExplain.ts:26` ("No Gemini API key set"), the options page ("Gemini API key"), every comment inside `src/llm/`.

**Proposal:** reword the user-visible strings to "the Gemini API" (wording only, no behaviour change, Task 1). These are outside `src/sites/`. They are cosmetic, but they are the first thing v11 has to change outside `src/sites/`.

---

## 1. What to capture (you, before anything else)

### Why so many

v8's lesson: one chat showed one answer renderer, and anchoring on it broke every answer of a chat in the other layout. On the Gemini app, the features most likely to render answers differently are **thinking models, Google Search grounding (source chips), Canvas, Deep Research, image generation, Gems, attachments, and older chats**. The capture list covers each one, so the widest common element can be found from evidence.

### Privacy rules for capturing (the fixtures are committed to a public repo)

- **Make fresh, throwaway chats with harmless prompts** for every fixture (suggested prompts below). Never capture a real working chat.
- **Capture only the conversation area, not the whole page.** The whole page includes your Google account name, email, avatar and the sidebar list of every chat title.
- **Probes on your real, long chats are fine.** They print only tag names, counts and attribute names, never text.
- An old chat (C9) may hold private content. If it does, capture it, keep it **out of `fixtures/`** (save it somewhere else), and tell me. I can read it for structure, and you then reproduce the layout in a harmless chat for the committed fixture.
- New fixtures stay **untracked** until I have scanned them for your email, name, `googleusercontent.com` avatar URLs and token-shaped strings, and you have looked at them once.

### How to capture (no editor in the loop)

v8's fixtures were reformatted by the editor when they were saved (CRLF, wrapped lines, collapsed spaces), which is why they can't be trusted for whitespace. To avoid that, these are saved straight from the browser as a download, byte for byte.

1. Paste this helper once into the DevTools console of the gemini.google.com tab. It reads nothing until you call it.

```js
// Gloss v11 fixture saver. Saves ONE element (the one you pass) as an HTML file, exactly as the page
// has it, minus <script>/<style>. Downloads the file; prints nothing from the page.
window.__glossSave = (name, el) => {
  if (!(el instanceof Element)) return console.warn('pass an element, e.g. __glossSave("prose", $0)');
  const clone = el.cloneNode(true);
  clone.querySelectorAll('script, style').forEach((n) => n.remove());
  const path = location.pathname.replace(/[^/]+$/, '<id>'); // the URL's shape, without the chat id
  const html = `<!-- gloss fixture, captured ${new Date().toISOString()}, path ${path} -->\n${clone.outerHTML}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = `gemini-app-${name}.html`;
  a.click();
  console.log('saved gemini-app-' + name + '.html,', html.length, 'characters');
};
```

2. Right-click the **first message** of the chat → Inspect.
3. In the Elements panel, click upward through the parents until the blue highlight on the page covers **the whole conversation, from the first message to the last, and nothing else** (no sidebar, no top bar). Then go **one or two levels higher still**, but stop before the sidebar gets included. Going higher is deliberate: the widest stable element might be above the one that looks right, and anything extra can be ignored.
4. In the console: `__glossSave('prose', $0)` (`$0` is the element selected in the Elements panel).
5. Move the downloaded file into `fixtures/` with the file manager. **Don't open it in VS Code and save it**; format-on-save would undo the point of all this.

### The captures, in priority order

Use **Chrome**, signed into the account you normally use (Google tests layouts per account). Make every chat at least 3 turns long so the turn-to-turn structure is visible.

| # | File name (`__glossSave` name) | What the chat must contain | Suggested prompt | Why |
|---|---|---|---|---|
| C1 | `prose` | Headings, a numbered list, a **nested** bullet list, bold/italic, a blockquote, a link; 3+ turns | "Explain how bicycle gears work. Use two headings, a numbered list, a nested bullet list and one quote." Then 2 short follow-ups. | Baseline answer and user-message structure; turn container; role markers. |
| C2 | `code` | 2+ short code blocks in different languages, one Python block with nested indentation, and inline `code` | "Show a Python function with a nested loop and a small JavaScript equivalent." | Code block shape(s); where the language label and copy button sit, so they can be excluded. |
| C3 | `long-code-top`, `long-code-bottom` | One code block of **300+ lines**. Save twice: scrolled so the block's first lines are on screen, then its last lines. | "Write a 350-line Python script that implements a text adventure game, in one code block." | The `.cm-gap` question (§5): is a long block fully in the DOM, or only the visible part? |
| C4 | `table-math` | A markdown table, an inline formula, a display formula | "Give the quadratic formula as a display equation, explain each symbol with inline math, then a table comparing three ways to solve quadratics." | Table structure; how formulas are rendered (KaTeX? MathJax? images?) and whether the TeX source is in the DOM. |
| C5 | `thinking-collapsed`, `thinking-expanded` | One answer from a **thinking** model (the "Thinking"/Pro choice). Save with the thoughts panel closed, then open. | Any question that makes it think, e.g. "What's the probability two of 23 people share a birthday? Show the reasoning." | A probable second renderer: the thoughts sit inside the answer but are not the answer. |
| C6 | `search` | An answer that used Google Search, with source chips / citations | "What is the latest LTS version of Node.js? Cite your sources." | Citation markers inside sentences (they must not be glued into words); source cards to exclude. |
| C7 | `streaming` | An answer **captured while it is still being written** (see below) | "Write a 1200-word essay about the history of maps." | The streaming signal. On claude.ai this was only ever inferred, never seen live, and that stayed an open issue. |
| C8 | `attachment` | One user turn with an image or file **plus** typed text, and one turn with **only** an attachment | Upload a harmless image (e.g. a photo of a mug): "What is this?" | User-message shape with attachments; the empty-question case v5 hit on claude.ai. |
| C9 | `old-chat` | A chat **several months old** (see the privacy rule) | none (an existing chat) | The likeliest "other renderer" case, exactly like ChatGPT's B5. |
| C10 | `gem` | A chat inside a **Gem** (URL contains `/gem/`) | Any Gem, any harmless prompt | A different URL form; possibly a different layout. |
| C11 | `edited`, `regenerated` | One chat where you **edited** a prompt, one where you **regenerated** an answer (if a "drafts" switcher appears, save that too) | Any | What the DOM keeps after an edit/regenerate: drafts, version switchers, more than one answer body per turn. |
| C12 | `canvas` (optional) | A turn that opened **Canvas** | "Open a canvas and write a short Python script." | Content in a side editor rather than the chat. Probably out of scope (see decisions); needed to show a clear "can't read this" reason. |
| C13 | `deep-research`, `image` (optional) | Only if you use these features | none | Further renderers. Skip if you never use them. |

**Capturing C7 mid-stream:** select the conversation element as in step 3 first, then run this, and send the prompt within 3 seconds:

```js
{ const el = $0; setTimeout(() => __glossSave('streaming', el), 8000); console.log('saving in 8 s; send the prompt now'); }
```

**Also write down, as a short note (paths only, chat id replaced by `<id>`):** the URL of a new empty chat, of a normal chat, of a Gem chat, and of a chat in a second Google account if you have one (Google uses `/u/1/…`). Also note whether "temporary chat" gives a URL with an id.

**Do not capture the long chat.** It is a real chat. Use the probes on it instead.

---

## Phase 0 probes (you, on the live page, about 10 minutes, text-free)

These don't need any selector, because I don't know Gemini's yet. Paste each into the console of a gemini.google.com tab.

### Probe 0: does the page enforce Trusted Types? (30 seconds)

```js
try { document.createElement('div').innerHTML = '<b>x</b>'; console.log('innerHTML allowed in the page world'); }
catch (e) { console.log('Trusted Types ENFORCED in the page world:', e.message); }
```

The popup puts sanitized markdown into the page with `innerHTML` (`src/content/ui/popup.ts:230,237,441,447`). If Google's page enforces Trusted Types, that may throw. **The result in the page world does not settle it for us**, because a content script runs in an isolated world and may be exempt (UNVERIFIED). If the probe says ENFORCED, the first build checks the extension's own world; if we are affected too, the fix is a Trusted Types policy plus DOMPurify's `RETURN_TRUSTED_TYPE`, in `popup.ts`. That would be a change outside `src/sites/` (see §6).

### Probe 1: virtualization, using what appears and disappears while you scroll

Open your **longest** Gemini app chat, at the bottom. Paste, then **scroll slowly all the way to the top** (wait for older messages to load each time it stops), then **all the way back to the bottom**, then run `__glossProbe1Stop()`.

```js
// Gloss v11 probe 1. Tracks every custom element (tag with a hyphen, which is how Angular renders
// components) while you scroll: how many there are, how many were added and how many REMOVED.
// Prints tag names and numbers only. Never text, never attribute values.
(() => {
  const ids = new WeakMap(); let next = 0;
  const live = new Map();   // element id -> tag
  const stats = new Map();  // tag -> counts
  const scroller = [...document.querySelectorAll('*')]
    .filter((e) => e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY))
    .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
  const startHeight = scroller?.scrollHeight;
  const sample = (first) => {
    const now = new Set();
    for (const el of document.querySelectorAll('*')) {
      const tag = el.tagName.toLowerCase();
      if (!tag.includes('-')) continue;
      let id = ids.get(el);
      if (id === undefined) {
        id = next++; ids.set(el, id); live.set(id, tag);
        const s = stats.get(tag) ?? { atStart: 0, added: 0, removed: 0, fewest: Infinity, most: 0 };
        if (first) s.atStart++; else s.added++;
        stats.set(tag, s);
      }
      now.add(id);
    }
    for (const [id, tag] of live) if (!now.has(id)) { stats.get(tag).removed++; live.delete(id); }
    const count = new Map();
    for (const tag of live.values()) count.set(tag, (count.get(tag) ?? 0) + 1);
    for (const [tag, s] of stats) { const c = count.get(tag) ?? 0; s.fewest = Math.min(s.fewest, c); s.most = Math.max(s.most, c); }
  };
  sample(true);
  const timer = setInterval(() => sample(false), 200);
  window.__glossProbe1Stop = () => {
    clearInterval(timer); sample(false);
    const shadowHosts = new Set([...document.querySelectorAll('*')].filter((e) => e.shadowRoot).map((e) => e.tagName.toLowerCase()));
    console.log('scroller found:', !!scroller, '| its height at start:', startHeight, '| now:', scroller?.scrollHeight,
      '| iframes:', document.querySelectorAll('iframe').length, '| elements with a shadow root:', [...shadowHosts]);
    console.table(Object.fromEntries([...stats].filter(([, s]) => s.atStart + s.added > 1)));
  };
  console.log('recording: scroll slowly to the very top, then back to the bottom, then run __glossProbe1Stop()');
})();
```

Paste the table back, and tell me roughly how many prompts the chat has. How to read it:

| What the turn-like tag shows | Meaning |
|---|---|
| `added` > 0, `removed` = 0, and the scroller grew | **Lazy-loads older history and keeps everything.** The best case: the mounted turns are always one unbroken run ending at the newest message. |
| `removed` > 0 (thousands of px of scrolling) | **Unmounts what scrolled away.** A window like ChatGPT's (contiguous) or islands like claude.ai's. Probe 3 tells which. |
| `added` = `removed` = 0 and `most` ≈ number of turns | The whole chat is in the DOM at once. |

`removed` can also come from Angular re-rendering a component that never left the screen, so probe 3 (identity, after the fixtures) confirms whatever this suggests. The last line also answers two risk questions: **elements with a shadow root** (§5, §6) and **iframes** (content we cannot read at all).

### Probe 2: what changes while an answer is being written

Paste, send a prompt that gives a long answer, wait until it has **completely finished**, then run `__glossProbe2Stop()`.

```js
// Gloss v11 probe 2. Records which attributes change on the page while an answer streams.
// Values are shown only for class (as added/removed class names), aria-busy and short data-*;
// for everything else only the attribute's name. Never text.
(() => {
  const seen = new Map();
  const show = (name, v) => v == null ? '(none)' : (name === 'aria-busy' || (name.startsWith('data-') && v.length <= 40)) ? v : `(${v.length} chars)`;
  const obs = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type !== 'attributes' || r.attributeName === 'style') continue;
      const tag = r.target.tagName.toLowerCase(), name = r.attributeName, now = r.target.getAttribute(name);
      let change;
      if (name === 'class') {
        const before = new Set((r.oldValue ?? '').split(/\s+/).filter(Boolean)), after = new Set((now ?? '').split(/\s+/).filter(Boolean));
        change = [...after].filter((c) => !before.has(c)).map((c) => '+' + c).concat([...before].filter((c) => !after.has(c)).map((c) => '-' + c)).join(' ');
        if (!change) continue;
      } else change = `${show(name, r.oldValue)} -> ${show(name, now)}`;
      const key = `${tag} [${name}] ${change}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  });
  obs.observe(document.body, { attributes: true, attributeOldValue: true, subtree: true });
  window.__glossProbe2Stop = () => { obs.disconnect(); console.table([...seen].map(([change, times]) => ({ change, times }))); };
  console.log('recording: send a prompt, wait until the answer has fully finished, then run __glossProbe2Stop()');
})();
```

What I am looking for: something that flips once at the start and once at the end of the answer (an attribute, a class, `aria-busy`, a stop button that appears and goes away). That becomes `isStreaming` and `observedAttributes`. The C7 fixture is the same moment frozen in HTML.

---

## Phase 0 results (2026-11-17)

**DISCARDED (2026-11-18), user's decision.** The six first-round files below came from a real work chat (project paths, a screenshot, a signed image URL), so they were deleted from `fixtures/`, never committed. The tests cite only the second round.

**Second round (2026-11-19): seven throwaway-chat fixtures** (raw blob downloads, no editor involved, 0 CR characters), now in `fixtures/` as:
- `gemini-app-prose.html`: headings, nested lists, prose, 4 inline formulas, and an inserted search image with a caption.
- `gemini-app-code.html`: a 16-line Python block.
- `gemini-app-table.html`: a 5-row table.
- `gemini-app-formula.html`: 23 formulas, 2 of them display.
- `gemini-app-math.html`: 11 inline formulas, lists, and **code the model ran**.
- `gemini-app-attachment.html`: an image attachment, plus inline source chips.
- `gemini-app-sources.html`: a web search, with a source chip and a weather card.

They are still untracked. Each holds one turn. §2 below is now re-confirmed against them.

**Privacy (second round):**
- **Fixed:** the signed attachment preview URL (332 characters, `lh3.googleusercontent.com`) is replaced by `https://placeholder.invalid/gemini-app-attachment-preview.png`.
- **Checked, harmless:** no email, API key or OAuth token.
- **Remaining:**
  - A public licensed thumbnail URL (`encrypted-tbn1.gstatic.com`) in `prose`.
  - Google's `jslog` analytics attributes, base64 of `[["r_<turn id>","c_<chat id>",…,"rc_<draft id>",…]]`. They contain these throwaway chats' ids, which are useless without the account.
  - The weather question names a city ("…weather in Chennai"). It is the user's own wording, not something detected; if that is the user's home city, it is theirs to keep or recapture.

**Fixtures received, first round (now deleted)** (untracked; raw blob downloads, so for the first time in this project their whitespace can be trusted): `gemini-prose.html`, `gemini-lists.html`, `gemini-code.html`, `gemini-math.html` (code + inline math), `gemini-attachment.html`, `gemini-three-turns.html`. Each holds **one turn** (`.conversation-container`), captured below the turn list. `gemini-three-turns.html` is three real turns inside a **hand-made** `<div id="conversation-run">` wrapper, so its parent structure is not real and no test may rely on it. Its first turn is the same turn as `gemini-prose.html`.

**Privacy:** no email, name or token-shaped string. One signed image URL (`lh3.googleusercontent.com/gg/…`, the uploaded image's preview in `gemini-attachment.html`) must be replaced with a placeholder before committing. **The chats are real working chats** (a finance Angular project: file paths, a screenshot of the app), not throwaway ones. Committing them is the user's call; until then they stay untracked. When they are added, they are renamed to `gemini-app-*.html` (decision 1).

**Probes (user, live):**
- **Probe 0: Trusted Types IS enforced in the page world** ("This document requires 'TrustedHTML' assignment"). The extension's isolated world is still untested, and that is what decides it (see "Still needed").
- **Trusted Types in the isolated world (2026-11-18): NOT A BLOCKER.** The test build added only `https://gemini.google.com/*` to `matches`. The same three lines ran on the same page at the same moment, in two console contexts:

  | Line | "Highlight Explainer" context (our content script) | "top" context (the page) |
  |---|---|---|
  | 1. `innerHTML = '<b>x</b>'` | allowed | **BLOCKED**: "This document requires 'TrustedHTML' assignment." |
  | 2. our own policy | allowed | allowed |
  | 3. `DOMParser.parseFromString` | allowed | **BLOCKED**: same message |

  The content script's isolated world is exempt from the page's Trusted Types CSP. `popup.ts` needs no change, and neither does DOMPurify's use of `DOMParser`. The contrast with "top" shows the test ran in the right context: the page itself is still restricted. The one-line `matches` change stays on the branch, because v11 needs it anyway.
- **Probe 1: no shadow roots** (0 open shadow roots; `attachShadow` is native). The selection-code risk and the possible interface change are gone. Turns went from 10 to 20 while scrolling up: the last turn stayed, ten were added above it, and scrolling to the top afterwards lost nothing and added nothing. This points to **progressive history loading that keeps what it loaded**, not a sliding window. Not confirmed: the chat had only 20 turns.

## 2. How the Gemini app's DOM answers each adapter question (verified in the seven second-round fixtures, 2026-11-19)

```
div.conversation-container#<16 hex>              the TURN; its id is the only identity in the turn
├── user-query                                    the QUESTION (no id)
│   └── … div.query-text
│       ├── h5.cdk-visually-hidden.screen-reader-user-query-label   EXCLUDE: "You said " + the whole question
│       └── p.query-text-line × N                 one per line; a blank line is an empty p
│   (also: user-query-file-carousel = attachments; div.luminous-actions-container = icon buttons)
└── model-response                                the ANSWER (no id)
    └── … div.response-container
        ├── div.response-container-header         EXCLUDE. Empty, except the "Show code" toggle when the model ran code
        ├── … div.response-content
        │   ├── thinking-overlay                  EXCLUDE (empty in all seven)
        │   ├── … h6.cdk-visually-hidden          EXCLUDE: "Gemini said" (always 11 characters)
        │   ├── … message-content > div.markdown.markdown-main-panel
        │   │     its children: p, h2, h3, ol, ul, blockquote … (prose, never wrapped)
        │   │                   response-element.no-md (one per COMPONENT) holding one of:
        │   │                     code-block  → READ its pre(s), skip .code-block-decoration
        │   │                     table-block → READ the table inside
        │   │                     follow-up   → EXCLUDE (suggested next questions)
        │   │                     card > weather-card → RICH CARD, decision pending
        │   │                   div.attachment-container.search-images > response-element > single-image → decision pending
        │   │     INSIDE a p:  span.math-inline[data-math]                 → read the attribute
        │   │                  sources-carousel-inline > source-inline-chip → EXCLUDE (source title, 6–42 chars)
        │   │                  span > span > response-element > source-footnote → EXCLUDE (empty so far)
        │   └── div.response-footer(.complete) > sources-list, disclaimers   (all empty)
        └── sensitive-memories-banner, message-actions, model-response-disclaimers,
            freemium-*-disclaimer × 3, election-/finance-info-disclaimer      (all empty)
```

| Adapter question | Answer from the fixtures |
|---|---|
| Turn | `.conversation-container` with a 16-hex `id`. Every fixture turn has exactly one `user-query` and one `model-response`. |
| User vs assistant | By element: `user-query` / `model-response`. No text involved (the hidden labels are localized text and are never used). |
| User text | `p.query-text-line`, one per line, empty `p` for a blank line. The `h5` beside them is "You said " plus the **whole** question in all seven (its length is always exactly 9 + the lines' length: 33, 54, 61, 62, 67, 78, 92). So reading `.query-text` whole puts the question in twice ("what is in this picture? what is in this picture?"). (The first round saw it cut with "…" on 86–110-character questions; excluded either way.) |
| Answer blocks | Prose blocks are direct children of `div.markdown-main-panel`. **`response-element` is the wrapper Gemini puts around every non-markdown component, not around the answer's parts**: code, a table, the suggested follow-ups, a card, an image, and even an inline source footnote inside a `p` (the attachment answer has 7, all footnotes). So an answer is not "a sequence of response-elements"; the reader walks the markdown panel, and a response-element's child decides what it is. |
| Inline chrome inside paragraphs | **New and important:** source chips (`sources-carousel-inline > source-inline-chip`) sit **inside** `p`, so a paragraph's `textContent` would glue the source's title into the sentence (attachment: 6 chips, 237 characters). Inline formulas are inside `p` too. The reader cannot take a block's `textContent`: it walks inside each block, skipping exclusions and substituting `data-math`. |
| Code | `response-element > code-block > div.code-block > … > div.code-block-decoration` (the label "Python" as text; "Download code" / "Copy code" buttons whose text is only in `aria-label`) and `pre`. `code-block.textContent` starts "Pythondef …" and `pre.textContent` starts "def …", so read the `pre`. **No CodeMirror** (0 `.cm-line`, 0 `.cm-gap`); a 16-line block is complete. Indentation is real spaces (0,4,4,4,8,8,4,4,8,8,…), 0 tabs. **A code block can hold two `pre`s:** see "code the model ran" below. |
| Formulas | `span.math-inline[data-math]` and `div.math-block[data-math]`. 23 `data-math` = 23 `.katex` = 23 `<math>`, one each. The KaTeX inside holds each formula three times (`ax2+bx+c=0ax^2 + bx + c = 0ax2+bx+c=0`), so the reader takes the attribute, skips the subtree, and writes `$…$` (inline) or `$$…$$` (block). Key off `math-inline` / `math-block`; `.katex-display` agreed with `math-block` here (2 and 2), but nothing relies on it. |
| Tables | `response-element > table-block > … table` with ordinary `tr`/`th`/`td` (5 rows: 3 `th`, 12 `td`). `table-block` adds no text of its own. Read as one `list-item` per row, as on ChatGPT. |
| Code the model ran | **New (`math`):** the answer ran Python. Its `code-block` holds the code **and** its output (two `pre`s, decorations "Python" and "Code output"), inside `div.code-block` with an inline `display: none`, opened by a `button.toggle-code` ("Show code") in `.response-container-header`. Turn-level marks: `contains-extensions-response` and `has-thoughts` on the footer and on `structured-content-container`. **No class on the block itself separates it from ordinary code** (both are `div.code-block … ng-trigger-codeBlockRevealAnimation`); only `display: none` does, and that is view state, which changes when the user clicks. Decision pending (below). |
| Rich cards | **New (`sources`):** `response-element > card > weather-card` holds about half the answer's text (189 of 337 characters), but it mixes data ("27", "Partly Cloudy", "High: 31") with control labels ("Temperature Precipitation Wind", "°C \| °F") and an hourly strip. It is neither a markdown block nor chrome. Decision pending (below). |
| Inserted images | **New (`prose`):** `div.attachment-container.search-images > response-element > single-image` with an 80-character caption ("Overview of … AI generated", "Source: … / Getty Images"). The draft accounting test flagged it as unclassified, which is exactly its job. Decision pending (below). |
| Streaming | **Confirmed both ways (C7, `gemini-app-streaming.html`, 2026-11-19).** Compared over all nine fixtures:<br>• **`response-footer.complete`:** absent while writing (`response-footer.animated.is-mobile.gap`), present on all 8 finished answers.<br>• **`.pending`:** on the elements still arriving (19: `p`, `span`, `i`), only in the streaming file, and only at the tail (blocks 9–10 of 10, nothing finished after them).<br>• **Meaningless, present in all 9:** `processing-state-visible` and `div.response-container-header-processing-state`.<br>• **Draft id:** the streaming answer's `jslog` has the turn and chat ids but **not yet** the draft id (`rc_`) every finished answer has.<br>• **Turn id:** the streaming turn already has its 16-hex id. Whether it is the *same* id after finishing is probe 3 (A2).<br>**Rule (recommended):** an answer is streaming if its footer exists without `complete`, **or** if anything inside it is `.pending`. The two are read independently, so a layout that drops one still reads correctly. `.pending` is **not** used to index the finished part early: a block can still change while later ones arrive (for example, a paragraph becoming part of a list), and v8 already chose to keep a message out until it finishes. A message that never gets `complete` (a stopped or failed answer) is caught by the indexer's existing 60 s stuck-streaming fallback. Probe 3 checks what a stopped answer shows.<br>**`has-thoughts`:** on only 2 of 9 answers, the two that used a tool (code execution, search), together with `contains-extensions-response`. So on this account "thoughts" may mean tool use. |
| Not an exclusion | **`collapsible-content-wrapper`** (user's finding, 2026-11-19): a `div` in all nine fixtures, directly under `model-response-content`, containing `message-content`, never hidden. It wraps the whole answer and is a container like any other. **`is-mobile`** appears on the footer and `structured-content-container` in `streaming` and `two-code-blocks` (captured in a narrower window); it changed nothing the reader uses, and both files account fully. |
| Conversation id | **Candidate found in the DOM:** Google's `jslog` attribute (on `response-container`, the code block, and some buttons) is base64 of `[["r_<turn id>","c_<chat id>",null,"rc_<draft id>",…]]`. So each turn names its chat (and its draft, relevant to C11). It is analytics data in a positional array, so it is more fragile than a named attribute. Probe 3 still decides whether a cleaner source exists. Not used yet. |
| Transcript root | **`infinite-scroller.chat-history[data-test-id="chat-history-container"]`** (fixture `gemini-app-three-turns.html`, 2026-11-19). The file's root **is** the scroller. Its parent, `div#chat-history.chat-history-scroll-container`, was seen live but is not in the file. The scroller has **exactly the turns as direct children and nothing else** (3 of 3, nothing between them), simpler than claude.ai's rows and ChatGPT's nesting. The `data-test-id` is the preferred anchor (test ids usually outlive classes). Its own `jslog` carries no chat id. The two off-screen turns have `turn-content-visibility`; the last does not. |
| URL shapes | User's note (2026-11-19). The probe-0 assumption `/c/<id>` was ChatGPT's shape and **wrong** here:<br>• **A brand-new chat has no id at all** (`/app`) until its first message is sent. The adapter must then return `null` and do nothing, never guess.<br>• **A normal chat** is `/app/<16 hex>`.<br>• **A second account** is `/u/1/app?pageId=none`, a **`/u/N/` prefix before `/app`** and a query string.<br>• **Gems** are not in use, so their shape is unseen; a Gem chat gets `null` (do nothing) until one is captured.<br>**Rule:** take the id from `/app/<hex>` **anywhere in the path**, never anchored to the path's start (an anchored pattern would silently find no chat for every multi-account user), and ignore the query string. `/u/1/app/<id>` itself is inferred from the two shapes, not seen; probe 3 or the live checklist (B14) confirms it. |
| Other | Some turns have `turn-content-visibility` (CSS `content-visibility`): the turn is still fully in the DOM, it is only not painted off screen. |

### Draft accounting run (2026-11-19, a scratch script, not the real test)

Every non-whitespace text node in each `model-response` was classified by its nearest match: an exclusion, a `data-math` formula, or a block (`p`, `h1`–`h6`, `li`, `pre`, `td`, `th`, `blockquote`). Six of the seven files account fully with the list below. The `prose` one has 80 unclassified characters, the image caption. Sources has the weather card, which was counted separately. The real test classifies **leaf** blocks by walking, not by summing `querySelectorAll` (user's finding: `li > p` double-counts, 2348 against 1984 characters).

### Anchors (the widest-element rule, applied in two halves)

- **Identify** a message by the widest element: `user-query` and `model-response` (not `message-content`). Both exist in every fixture; `message-content` is just a known container inside one of them. If an older or different layout puts its blocks somewhere else inside `model-response`, the message is still found, and the reader's accounting reports the unfamiliar part instead of the message disappearing (the ChatGPT B5 failure).
- **Read** with an explicit walk of that element: known containers are entered, known blocks are read, listed exclusions are skipped, and anything else is "unclassified" (a test failure in fixtures, a structural debug log live).

### Exclusion list, second draft (each entry: what, why, where found)

The user found 18 names across the fixtures. They split by **whether they hold text in any fixture**, which decides how well each can be tested.

**Hold text, so each gets a real test** (its text appears in no block, and the content around it is still read):

| Exclude | Why | Text seen in |
|---|---|---|
| `.cdk-visually-hidden` (`h5.screen-reader-user-query-label`, `h6.screen-reader-model-response-label`) | screen-reader-only; the h5 repeats the whole question | all seven (h5 33–92 characters, h6 always 11) |
| `source-inline-chip` (inside `sources-carousel-inline`, **inside a `p`**) | a source's title, not the answer; would glue into the sentence | `attachment` (6 × 39–42), `sources` (1 × 6) |
| `follow-up` | Gemini's suggested next questions; would read as answer content | `code` (67), `formula` (81), `table` (72) |
| `.code-block-decoration` | the language label ("Python", "Code output") and icon buttons | `code`, `math` |
| `.response-container-header` | draft controls and the "Show code" toggle | `math` ("Show code", 9) |
| the KaTeX subtree under `[data-math]` (read the attribute) | each formula three times over | `prose`, `formula`, `math` |

**Present but EMPTY in all seven, so tested only for not swallowing content** (plus a synthetic-text test for `thinking-overlay`, see "Still needed" item 7). The list keeps them because each is a place where non-answer text will appear: `thinking-overlay`, `sources-list`, `source-footnote`, `overview-carousel`, `copy-button`, `message-actions`, `sensitive-memories-banner`, `model-response-disclaimers`, `election-info-disclaimer`, `finance-info-disclaimer`, `freemium-rag-disclaimer`, `freemium-file-upload-near-quota-disclaimer`, `freemium-file-upload-quota-exceeded-disclaimer`, `.response-footer`, `user-query-file-carousel`, `.luminous-actions-container`.

**Decided 2026-11-19 (decisions 6–8), excluded with a popup reason:** `card` (rich cards), `single-image` with its caption, and the code the model ran. The selector for the last waits for the capture in "Still needed" item 6a. Each gets the same per-exclusion test as the others: its text reaches no block, and the content around it is still read.

Matching: by **tag name** for the custom elements, by **class** for the rest, exactly as found (the user listed the h5/h6 by class; `cdk-visually-hidden` covers both). Unknown custom elements inside the markdown panel that held no text (`gem-icon`, `gem-icon-button`, `mat-icon`, `gem-popover`, `mat-divider`) need no entry. If one ever holds text, the accounting test flags it.

### Decisions 6–8 (2026-11-19): all three accepted as recommended

- **6. Rich cards:** the whole `card` wrapper is left out of the index and the prompt. A highlight inside one gets a one-sentence reason.
- **7. Inserted search images:** `single-image`, with its caption, is left out. A highlight inside one gets the image reason (decision 4).
- **8. Code the model ran: Option A.** It is left out of the index and the prompt, the same as thinking, and a highlight in it, once shown, gets a reason.
  - **The deciding point (the user's):** the rule must never depend on `display: none` or any other view state. "Show code" flips it, so the answer would be re-indexed, and its content would change, on every click.
  - **The rule (confirmed 2026-12-04 by capture 6a):** a `code-block` that contains `.code-result-divider`. Decided per code block, never per answer (see "Still needed", item 6a).

The three questions, as they were put (kept for the reasoning):

1. **Rich cards** (`card > weather-card`). **Recommended: exclude the whole `card` wrapper, with a popup reason** ("This is an interactive card, which I don't read. Highlight the text around it instead."). Why:
   - Its text mixes data with control labels ("Temperature Precipitation Wind", "°C | °F"), so flattening it would index a garbled string that looks like content.
   - Reading it properly needs a reader per card type: weather today, flights, stocks or maps tomorrow, each fragile.
   - Matching `card` rather than `weather-card` covers card types we have not seen.
   - Cost: retrieval cannot find the card's numbers. The prose around the card (141 characters here) is still read.

   The alternative is to read each card type's data fields, which means one reader per type.
2. **Inserted search images** (`single-image` and its caption). **Recommended: exclude, with the reason that images are out of scope** (decision 4 already covers image answers). The caption describes a picture the explainer cannot see, and the credit line is plainly not content.
3. **Code the model ran** (the `code-block` hidden behind "Show code"). Like thinking, this is the model's working, hidden until asked for, and the answer's prose already states the result.
   - **Option A, recommended: exclude it from the index and the prompt**, the same as decision 3. A highlight inside it, once shown, gets a reason.
   - **Option B: read it as ordinary code.** It is real code the user can open and might want explained.

   **Either way, one capture is not enough to write the selector.** On the block itself only `display: none` marks it, and that is view state (it flips when you click "Show code"; reading it would re-index the message on every click). The turn-level marks (`button.toggle-code`, `contains-extensions-response`) say "this answer ran code" but not which block is the ran one. If an answer can hold both ran code and ordinary code, that matters. **Needed: one capture of an answer that runs code AND shows an ordinary code block** (e.g. "Use Python to compute 2^64, then show me the same in JavaScript as a code snippet"), saved once with "Show code" closed and once open.

## 3. Message identity and ordering

**What it hinges on:** does a turn carry an id that is (a) stable while the page is open and (b) unique per turn? And is there anything in the DOM that is an **absolute position** in the chat (claude.ai's `data-index`)?

- **If there's an absolute position (like claude.ai):** use it directly. This is the simplest case, the index survives reloads, and none of the ChatGPT machinery is needed. I'd be surprised (most Angular lists don't number their rows), but the fixtures decide.
- **If there's a stable per-turn id but no position (like ChatGPT):** **reuse `TurnSequence` (`src/sites/turnSequence.ts`) unchanged.** It is already site-neutral (it takes a list of string keys, knows nothing about ChatGPT) and is pure and tested. The page-load namespace (`src/rag/namespace.ts`), the generation gate and the `OrderStatus` note channel are site-neutral too, and are driven entirely through the optional `getIndexGeneration` / `getOrderStatus` hooks. So **no third scheme**. One detail favours the Gemini app: if probe 1 shows "lazy-loads history and keeps everything", then older turns are always discovered *above* the first window. `TurnSequence` already handles that (it gives them slots below `BASE_SLOT`, which is 5000), and the "detached window" case (a scrollbar jump) would never happen.
- **If there's no stable per-turn id at all:** stop and re-plan with you, as v8 did. Positions are not derived from DOM order alone, from labels, or from pixel geometry.

**What gets duplicated:** the ChatGPT adapter wraps `TurnSequence` in about 150 lines of glue (snapshot, tracker, `chooseRoot`, order status). The Gemini adapter needs the same shape. **I recommend copying the pattern, not extracting a shared helper in v11.** Extracting it means editing the working ChatGPT adapter in the same version that adds a site, which mixes two risks. Two copies are worth comparing after v11; a refactor can be its own small step later, with ChatGPT's tests as the guard.

**Edit and regenerate:** whether a regenerated answer keeps its turn id decides how `TurnSequence` reacts (no change, or a conflict that rebuilds the index with a visible note). C11 and the live checklist answer it.

**Stale tail:** if probe 1 shows the newest turn is always mounted, the last mounted turn IS the chat's last message, so `getLastMessagePosition()` could return it and the stale-tail cleanup after an edit would work on the Gemini app (it doesn't on ChatGPT). Only if probes prove it; otherwise `null`, as on ChatGPT. **Probe 3 (2026-12-03) proved the newest turn is always mounted;** the `edited` write step still has to show what an edit does to later turns (§4, "Is TurnSequence still needed?").

## 4. Virtualization: how to check

Probe 1 (above) gives the first answer from what appears and disappears. Once the fixtures show the turn element and its id, I write **probe 3**: an id recorder like v8's `__probe3` that logs only turn ids and their order every 150 ms while you (a) sweep top to bottom slowly and (b) drag the scrollbar fast. It reports chains, jumps, conflicts, and whether any element was **recycled** (the same element showing a different turn). Expected readings:

| Shape | Probe 3 says |
|---|---|
| Keeps everything (lazy history) | 1 chain on both runs; turns only ever added at the top; 0 removed |
| Contiguous window (ChatGPT) | slow sweep: 1 chain; fast drag: several chains with jumps, 0 conflicts |
| Islands (claude.ai) | turns mounted that are not adjacent: only safe with an absolute index |

**Verified so far (2026-11-17):** the turn id (`.conversation-container#<16 hex>`) carries no ordering information, and `user-query` / `model-response` have no ids of their own. That is ChatGPT's `data-turn-key` situation, so **`TurnSequence` keyed by the turn id, with the ChatGPT glue copied** (decision 5). Ids stay `slot*2` (question) and `slot*2+1` (answer). Still to confirm with probe 3: the id survives an answer finishing, scrolling away and back, and history loading; and what regenerate and edit do to it.

### Probe 3 results, read-only steps (user, live, 2026-12-03, a 31-turn chat)

| Step | Result |
|---|---|
| `start` | mounted 10, chains 1, jslog agree 10, DISAGREE 0 |
| `top` | mounted 31, distinct 31, left 0, chains 1, conflicts 0, recycled 0 |
| `bottom` | identical to `top`: nothing lost coming back down |
| `drag` | identical again. Fast drags produced **no detached windows** (ChatGPT: 2 chains, 5 jumps) |
| `switched` | mounted 31 → 2, left 31, DISAGREE 0: **the old chat is removed, not hidden.** There is no stale tree, so ChatGPT's B4 case does not arise |
| `switched-back` | all 31 back, same ids, same order, conflicts 0 |
| `reload` | **turn ids survive a reload** (first `a0d1dc`, last `e16cef` before and after). `87c0e1` also matches a first-round fixture turn captured two weeks earlier, so the ids are server-side and durable |

**What it establishes:**
- **Keeps everything it loads.** History loads above, and turns are never removed while the chat is open (fewest 10, most 31, only ever grew). There are no islands, no window and no holes.
- **Turn ids are durable across reloads and sessions.**
- **No element is recycled.** `isMessageCurrent` stays as a cheap check (element connected and its `id` unchanged); it is not expected to fire.
- **Two `infinite-scroller` elements exist at all times, one always empty**, even without switching. The root is picked by its turns and the chat-id check, **never by position**.
- **During a switch there is a moment with 0 turns mounted.** The adapter must read that as "not ready", never as "an empty chat" (an empty frame must not reseed anything or purge rows).
- **The `jslog` chat id held at DISAGREE 0 through every step, including the switch.** It becomes the right-chat guard, scoped per scroller (the ChatGPT `chooseRoot` lesson).
- **A reload shows only the newest 10 turns,** so coverage still builds by scrolling up, but on this site what is scrolled through stays.

### Is `TurnSequence` still needed? Yes, in its simplest regime (recommendation, 2026-12-03)

**Why positions still need it:** the pipeline needs integer positions (`positionFromId`, the chunk ids, chat order, before/after labels). The DOM offers durable ids but **no absolute position**. A turn's index in the list is not a position either: older turns load *above*, so the turn that is 1st of 10 at load is 22nd of 31 after scrolling up. Something has to number a list that grows at both ends (history above, new messages below) consistently. That is exactly what `TurnSequence` does: the first window at slot 5000, history below it, new turns above.

**The simpler scheme considered, and why not.** Remember one anchor turn at slot 5000, and number every turn by its list distance from the anchor.
- **In the happy path it gives identical numbers,** because on this site the list is always one chain and the anchor never leaves.
- **But it has no way to notice when that stops being true:** an edit that replaces later turns, a regenerate that changes a turn id, or a future redesign that starts virtualizing. It would then number wrongly and silently. That is the recurring failure mode (reading order from the page on an assumption that held on the site it was written for).
- **`TurnSequence` makes the same assumption, but checks it** on every snapshot (a known turn at a new distance or a slot taken by another turn becomes a conflict, a reseed and a visible note). Its 20 tests already cover this.

**On Gemini its extra paths should simply stay quiet.** If they ever fire, that is the signal Gemini changed, which is what they are for. The glue is copied anyway (decision 5), so keeping them costs nothing.

**What the probe does simplify:**
1. **Stale-tail cleanup can work here, unlike on ChatGPT.** The newest turn is always loaded, so the last turn in the list is the chat's last message. `getLastMessagePosition()` can return its answer's id, which retires ChatGPT's "a stale tail survives an edit" limitation for this site. It returns `null` while nothing is mounted (the switch moment) and while the last turn is still being written. **To be confirmed by the `edited` write step** (an edit could replace later turns rather than keep them).
2. **No stale-tree handling beyond the guard:** a switch removes the old chat, so root choice is just "the non-empty scroller whose turns name the URL's chat".
3. **Detached windows should never occur.** The path stays, but expect it never to fire.

**Persisting the index across reloads: possible here, NOT in v11.** Durable ids make ChatGPT's unbuilt "Option C" workable on this site: store each chat's turn-id → slot map, and on reload seed `TurnSequence` from it (the newest 10 turns' ids are already in the map, so they get their old slots back). Then the index could keep the chat id without a page-load token. It is not for v11 because:
- it changes the namespace and generation scheme, which is shared code outside `src/sites/`;
- it brings back the two-writers question (two tabs seeding from the same map and writing new slots) that v8's failure #3 and its fix were about;
- it would be a second new idea in the version that adds a site.

**Recommended:** v11 uses the per-page-load namespace exactly as ChatGPT does. A persisted map is its own small version afterwards, with both sites' tests as the guard and a design review aimed at the two-tab question.

### Probe 3 results, write steps (user, live, 2026-12-03, a throwaway chat)

1. **`sent`: the finish has three states, and `.pending` clears first.**
   - Writing: `NOT-complete`, pending yes.
   - Text done but footer not yet marked: `NOT-complete`, pending no.
   - Finished: `complete`, pending no.

   Waiting only for "no `.pending`" would index during the middle state. Also:
   - **A new turn exists briefly with NO id** before it gets its real one.
   - The URL changes from `/app` to `/app/<id>` on the first send.
2. **`stopped`: a stopped answer IS marked `complete`** (`7d0214`: complete, pending no, 1485 characters of a partial story).
   - The footer cannot tell it from a finished answer.
   - The only marks are the visible text "You stopped this response" (no class or attribute; probably translated) and a **missing `message-actions` bar** (only "Copy prompt" and "Edit" remain).
   - **During the stop the footer disappears entirely for a moment**, then comes back.
3. **`regenerated`: the answer's turn gets a NEW id** (`25f260 → 7d0214 → 1ba543` became `25f260 → 7d0214 → bd4158`; `1ba543` removed). Redo exists only on the latest answer, and not on a stopped one.
4. **`edited` (the first message): everything from the edited turn on is removed and replaced by one new turn** (`25f260 → 7d0214 → bd4158` became `bd2fb2`). So clean-up after an edit works here. But the new list overlaps **nothing** known.
5. `recycled` 0 throughout.

**What `TurnSequence` would do with these, unchanged** (read in `src/sites/turnSequence.ts`):
- **Regenerate:** the new id wants a slot held by the removed one, so this is a **conflict**. The frame is reseeded, `generation` goes up (the gate wipes the chat's rows and every mounted turn is re-embedded), and `conflictCount` goes up, which puts the "chat changed" note on every popup for the rest of the page load. ChatGPT's regenerate kept its key and showed no note (B6). Here **every regenerate** would.
- **Edit of the first message:** the window overlaps nothing known, so it is **detached**: retrieval off, "not connected" note, nothing indexed. On this site that is never true (probe 3: drags never produced a detached window).

### Decisions 9–11 (proposed 2026-12-03; all three ACCEPTED 2026-12-04)

**Added by the user on acceptance:**
- **On 9, a test:** a regenerate, then the freed number reused by a different turn, then none of the old turn's text is retrievable: no old chunks, and no old vector ranked under that number. Built in T3a, in `src/rag/indexer.test.ts` ("a number reused by a different turn"). It checks after the pass AND in the moment between the replace and the re-embed, when the old vector still sits under the reused chunk id. That vector is kept out of the ranking only by v8's F4 hash check in `search.ts`. Disabling that check makes the test fail at exactly that moment (mutation-checked 2026-12-04). The adapter half (a regenerated turn on a fixture DOM gets the same message id) is a T3b test.
- **On 11, a general rule (now in CLAUDE.md, Design rules):** a site signal that might misfire may only ever drive a NOTE, never content. A misfire then costs a wrong note, not a wrong prompt.

**9. Gemini-app numbering: `TurnSequence` gets one opt-in option, `keepsEverything`, which ChatGPT does not set.** Both of its effects follow from the one property probe 3 proved: on this site the page holds every turn it has loaded, so a turn missing from the page is gone, not scrolled away.
- **(a) A turn that has left the page frees its slot.** After each non-empty observation, turns no longer in the window are forgotten. A new turn may then take a free slot **quietly**: no reseed, no generation change, no note. This covers regenerate (last turn replaced) and an edit with turns kept above it (the tail replaced). The replaced message's rows are rewritten through the normal hash check (v2). Anything beyond a now-shorter end is deleted by the stale-tail clean-up, which works here because `getLastMessagePosition()` returns the last turn.
- **(b) A non-empty window that overlaps nothing known, while the frame is non-empty, means the chat was replaced** (an edit of the first message). The frame restarts at the base slot with `generation` + 1, so the discarded branch's rows are wiped, which is correct. But `conflictCount` does **not** change, so there is no popup note. Nothing the page shows is lost: the whole new branch is mounted and re-indexed.
- **Unchanged and still loud:** a known turn found at a **different distance** (turns reordered or inserted in the middle). That has never been seen, and is exactly what a Gemini redesign would look like. It stays a conflict: reseed plus the note.
- **An empty window changes nothing** (the switch moment, probe 3's `fewest 0`). It never forgets, restarts or reseeds.
- **Why an option, not a third scheme or a wrapper:**
  - it is additive;
  - ChatGPT constructs `TurnSequence` with no options, so its behaviour is byte-identical and its 20 tests must pass unchanged;
  - doing the same from the Gemini glue would need private access (the frame's maps, `reseed`) or a second generation counter, which is more code that could drift.

  This is the one change to shared code inside `src/sites/` in v11, and it is named here for that reason.

**10. Finished = the footer has `complete` AND nothing inside is `.pending`.** This replaces the earlier rule ("a footer without `complete`, or `.pending`"), which would have read the stop's no-footer moment as finished. The window is cut at the first turn that is not finished or **has no id**, the same as ChatGPT cutting at `in_progress`. Such turns are always the tail, since Gemini writes one answer at a time, and a turn without an id is never numbered.
- **Risk, accepted:** a layout with no footer at all (an old chat, C9, unseen) would read as never finished. Its answers would then be refused as "still being written". That is a visible failure, not a silent one. The indexer's 60 s stuck-streaming fallback still indexes them. If it happens, capture that chat and teach it.

**11. A stopped answer is read and indexed like any other.** It is what the chat shows, and a highlight in it should work. A highlight inside one gets a popup note, "This answer was stopped before it finished", through the existing `OrderStatus.note` channel. Detection: the turn has no `message-actions`, while finished turns always have one (true in all fixtures; to be checked on the stopped capture). Only the note depends on this weaker signal, so if it ever misfires, the worst case is a missing or extra note, never wrong content. **Needed before T2 is finished: a capture of a stopped answer** (`gemini-app-stopped.html`). Where "You stopped this response" lives decides whether it needs an exclusion: if it is inside the markdown panel, it would otherwise be indexed as answer text.

**The stopped capture (user, 2026-12-04, `gemini-app-stopped.html`, 3613 characters of a partial story).**
- **"You stopped this response" is NOT inside `message-content`.** Its path is `span < div.info-content < response-info-line < … < div.response-content < … < model-response`. Reading from `message-content` already leaves it out, so **no exclusion entry is needed**. The accounting test must still classify it, since it walks the whole turn.
- **Stopped signals, most trusted first:**
  1. a `response-info-line` element is present (structural, so it should work in any language);
  2. no `message-actions` bar on the answer;
  3. the visible text "You stopped this response" (probably translated, so least reliable).
- **They drive only the note**, never what is indexed (the rule above).
- **`response-info-line` may carry other status messages besides "stopped".** So its presence alone does not mean a stop. Match on what it contains; an info line we don't recognise gets a generic note instead.

## 5. The two v8 problems, on the Gemini app

**Verified so far (2026-11-17):** chat code is plain `pre > code` with no CodeMirror, so **ChatGPT's partly drawn code does not exist here**; C3 (a 300+ line block) still confirms a long one is complete. Answer renderers: only one layout in six fixtures, all from recent chats. The other candidates below are still untested.

**Partly rendered code (ChatGPT's `.cm-gap`).** ChatGPT's problem came from CodeMirror, an editor that draws only the lines near the viewport. If the Gemini app shows chat code as plain highlighted `<pre><code>` (UNVERIFIED), a long block is fully in the DOM and the problem doesn't exist. C3 settles it: if the two captures have the same line count and that count matches the script's length, nothing is windowed; if they differ, or there are spacer elements with large inline heights, it is the same problem as ChatGPT's and the same answer applies (a constant placeholder plus a popup note). **The likelier place for an editor is Canvas (C12)**, whose code lives in a side panel rather than the chat. I propose Canvas is out of scope for v11: a highlight there gets a one-sentence reason, never silence.

**More than one answer renderer.** Likely, and this is the main reason the capture list is long. Candidates, roughly most likely first:

1. **Thinking models:** a thoughts panel *inside* the answer. This is a new kind of problem. On ChatGPT the widest element (`assistant-message`) contained only the answer. On the Gemini app the widest answer element will probably contain things that are not the answer: the thoughts panel, source chips, buttons, maybe a "double-check" layer. **So "anchor on the widest element" has two halves here:** *identify* a message by the widest element present in every layout, and *read* it with a block reader that keeps content and explicitly drops known non-content (thoughts, buttons, citations chrome). Each excluded thing gets a test.
2. **Search-grounded answers:** citation markers inside sentences.
3. **Older chats:** an older layout (the ChatGPT B5 case).
4. **Gems, Deep Research, Canvas, image answers:** different components altogether.
5. **Drafts / regenerated versions:** more than one answer body in one turn (ChatGPT refuses such a turn with a reason. Same here unless the fixture shows which one is displayed).

The check is the v8 one: for every candidate anchor, read every answer of every fixture through it and compare (as `chatgptOtherRenderer.test.ts` does). The anchor must exist in all of them.

## 6. Does the SiteAdapter interface hold?

**Honest expectation: the interface holds; I see no change it needs.** v8 added exactly the hooks a session-scoped site needs (`getIndexGeneration`, `getOrderStatus`, `isMessageCurrent`, `explainBlockedReason`), and everything Gemini-specific I can foresee fits inside them. Two things could prove that wrong, and both are probe results, not guesses:

1. **Shadow DOM in the answer.** If the Gemini app renders message content inside shadow roots (probe 1's last line lists them), then `window.getSelection()` won't see a highlight there: v10's probe showed Chrome reports a selection inside a shadow root as collapsed at the host's parent. The Explain button would never appear. Fixing that means reading selections with `getComposedRanges` in `src/content/ui/selection.ts`, and probably a way for the adapter to tell the content script which shadow roots to look in: **a real interface change.** Also, `outerHTML` doesn't include shadow content, so the fixtures would miss it (we'd see empty hosts).
2. **Content in iframes.** Unreachable from a content script on the main page, so not readable at all. It becomes a known limitation and an `explainBlockedReason`, not an interface change.

**What will change outside `src/sites/` regardless** (as in v8, worth naming):

| File | Change | Why unavoidable |
|---|---|---|
| `src/entrypoints/content.ts:4` | add `https://gemini.google.com/*` to `matches` (**done**, 2026-11-18, on `v11-gemini-app`, uncommitted; it was the Trusted Types test build) | A content script only runs where it is matched. |
| user-facing strings listed under "Naming" | "Gemini" → "the Gemini API" | Ambiguous on this site (your call, recommended). |
| ~~`src/content/ui/popup.ts`~~ | ~~Trusted Types policy~~ **not needed**: the isolated world is exempt (Phase 0 results, 2026-11-18) | — |
| `src/content/promptDebug.ts:71` | **already a leak:** a ChatGPT-specific hint ("a window you jumped to with the scrollbar…") hard-coded outside `src/sites/`. Leave it unless the Gemini app needs a similar hint; if it does, move the hint behind the adapter instead of adding a second site's text here. | Found while reading for this plan. |

`wxt.config.ts` `host_permissions` should not need gemini.google.com (v8 confirmed a content script only needs `matches`). `registry.ts` and `index.ts` are inside `src/sites/`.

## 7. Tests and the live checklist

### Unit and fixture tests (vitest + linkedom, already set up)

- **Registry:** `gemini.google.com` → `'gemini-app'`; look-alikes (`gemini.google.com.evil.com`, `notgemini.google.com`) → `null`; claude.ai and chatgpt.com unchanged.
- **Conversation id from the URL:** every path shape from your note (`/app/<id>`, `/gem/<gem>/<id>`, `/u/1/…`, new empty chat → `null`).
- **Blocks, per fixture:** prose, headings, nested lists, quotes; code with newlines kept and **no** label or button text; tables as one `list-item` per row; each formula **once**; citation markers not glued into words; **no thinking text**; user text with line breaks; an attachment-only question → empty, with its reason.
- **Anchor cross-read:** every answer of every fixture readable through the chosen anchor (the `chatgptOtherRenderer.test.ts` pattern).
- **Ids:** every id passes `positionFromId`; a user message and its answer get consecutive positions; the question of an answer is its own turn's.
- **Streaming:** the C7 fixture reads as streaming, every finished turn as not.
- **Refusals recover:** every `explainBlockedReason` path, plus a test that it stops refusing when the condition clears (the v8 B4 lesson).
- **A real prompt from a fixture:** the `prepareExplainPrompt` harness run on a Gemini app fixture; sections and message numbers in chat order (an automated stand-in for reading a report, not a replacement).
- **Unchanged:** the Claude golden test, every ChatGPT test, the full suite (493 today), `npm run build` with the noncharacter scan.

### Live checklist (each half of a two-place check is its own line)

**A. Probes on the live page**
- [ ] A1 virtualization shape (probe 1, then probe 3).
- [ ] A2 a turn's id does not change when its answer finishes streaming.
- [ ] A3 a turn's id survives scrolling away and back.
- [ ] A4 no element is recycled for another turn.
- [ ] A5 long code: line count in the DOM matches the real length (C3).
- [ ] A6 the streaming signal seen **during** an answer.
- [ ] A7 the streaming signal clears **at the end** of the answer.
- [ ] A8 Trusted Types: the popup shows formatted markdown (bold, a list, a code block), and the console shows no Trusted Types error. (The isolated-world probe already passed; this confirms it with the real popup.)
- [ ] A9 the Explain button appears for a highlight in prose, in code, in a table, in a formula (one line each when run).

**B. Behaviour**
- [ ] B1 claude.ai: Explain, `__glossSearch`, `__glossHybrid`, `__glossPrompt` as before. **First run FAILED (2026-12-05): claude.ai changed its markup, not v11.** Fixed in v11 (see "claude.ai layout change" below); re-run B1 and B1a–B1e.
  - [ ] B1a with debug on, no "rows with no recognized role/id" line on an ordinary chat; `__glossDumpChunks()` lists chunks for both questions and answers.
  - [ ] B1b the watched root: in the claude.ai console, `document.querySelector('div[role="feed"][data-perf-region="transcript"]')`. Record null or not. Either way, send a new message and check it is indexed without reloading (if the feed is gone, the rows' parent is watched instead).
  - [ ] B1c streaming: while an answer is being written, the row's `article[data-transcript-row]` has `data-perf-row-streaming="true"`, and it turns `"false"` at the end; debug shows "skipping message N — still streaming" during, and the message indexed after.
  - [ ] B1d an answer with **extended thinking**, and one with **web search or a tool call**: does it Explain, or say "more than one text body"? If the latter, capture that row as a fixture (throwaway chat). Check that no thinking text appears in `__glossDumpChunks()`.
  - [ ] B1e a long chat scrolled far: `data-index` still absolute (the island case), and an attachment-only question still counts as a question row (the v5 "empty question" warning, not a skipped row).
- [ ] B2 chatgpt.com: the same four, as before.
- [x] B3 extraction (`__glossDumpChunks`): code indentation (live only, never from fixtures), formulas once, tables as rows, no "Copy code" / "Show thinking" / source-chip text. **Passed 2026-12-05** (indentation 4/8/12/16, header row first, formulas once as `$…$`). Its `__glossPrompt()` output showed three problems, fixed (see "B3 findings" at the end).
  - [ ] B3a re-check: on a 2-message chat the popup footer and the console say "N messages indexed" with no `~10002` total and no "older messages not loaded"; the report's recent-messages warning says "earlier messages may not be loaded", not "gap"; a highlight near the top of a long code block has its line inside `<message_being_explained>`, with the window starting at a line break.
- [ ] B4 a real `__glossPrompt()` report, **message numbers read**: question = same turn, recent messages = the ones just above, excerpts in chat order.
- [x] B5 switching chats in the sidebar without reloading: ids and index follow the new chat; any refusal clears on its own. **Passed 2026-12-05.**
- [ ] B6 scrolling to the top loads older history: it is indexed, with no conflict warning.
- [ ] B7 edit vs regenerate: behaves as C11 predicts.
- [ ] B8 two tabs of one chat: both keep embedding ranks (the v8 F2 check). **First run FAILED (2026-12-05): tab 2 deleted tab 1's index** (see "B8 findings" at the end). Re-run after the fix:
  - [ ] B8a in each tab's console, run `(await navigator.locks.query()).held.map(l => l.name)` twice: once with DevTools' context on **"Highlight Explainer"**, once on **"top"**. Both tabs' `highlight-explainer:page-load:<token>` locks are listed in BOTH contexts (proves our isolated world uses the page's lock manager, the one gemini.google.com's tabs share; the review's probe could show this only for a plain isolated world, not a real extension).
  - [ ] B8b tab 1 with the whole chat loaded and indexed; open tab 2 on the same chat and let it index; back in tab 1 (no in-app switch), Explain: the same excerpts and token count as before tab 2 opened, no "catching up" note.
  - [ ] B8c close tab 1, reload tab 2: tab 1's rows are removed. In tab 2's **"Highlight Explainer"** console, `__glossLoads()` (read-only) lists one row per page load of this chat: before the reload, tab 1's load shows `lock: closed`; after the reload and its first index pass, only tab 2's new load is listed (`this tab: yes`, `lock: open`).
  - [ ] B8d the "behind the page" path: right after a reload of a long chat, Explain at once: the popup says "the chat index is still catching up (N messages … not searchable yet)", the console has the WARNING with the ids, and a second Explain a few seconds later has neither.
  - [ ] B8e the same three checks once on ChatGPT (shared code).
  - [ ] B8f the embedding note (review I1, threshold from the re-test): open a long chat that was never opened before (nothing cached) and Explain within the first few seconds. If more than 30% of the searched chunks have no embedding, the POPUP line says "search is still warming up (N of M chunks not embedded yet), some matches may be missed" (no debug toggle needed). A smaller gap gives only the console WARNING. A second Explain once embedding has finished has neither.
  - [ ] B8h the search line (re-test item 1): with debug on, every Explain's report has a `search:` line. When the query embedding failed it says `by meaning: not run (no query embedding)` and the keyword hits; the popup then says "keyword search only" next to the excerpts, or, with no excerpts, which of "found no matches elsewhere in the chat" / "has no words keyword search can use" / "no keyword matches fit" happened. Never "Retrieval unavailable" while keyword search ran.
  - [ ] B8i a second tab embeds nothing already embedded (re-test item 2b): with tab 1's chat fully embedded, open tab 2 on it; once tab 2 has indexed, `__glossEmbedStats()` in tab 2 says `0 chunk(s) embedded by the model, N reused from the embedding cache` (N = its chunk count), and a reload of tab 2 says the same. Explain in tab 2 right away has no "warming up" note.
  - [ ] B8j a query never waits behind indexing (re-test item 2a): open a long chat never opened before and Explain while it is still embedding. No "query embedding unavailable (timed out after 8 s)". `__glossEmbedStats()`: the `query` row's `wait max (ms)` is about a second or less, while the `index` row shows the backlog.
  - [ ] B2a ChatGPT citation pills (2026-12-05): on the citations fixture's chat, `__glossPrompt()` on a sentence that ends in a source pill: the sentence is there, the pill's text ("Source+1") is not, in the message and in the paragraph. `__glossDumpChunks()` shows no pill text either.
  - [ ] B2b ChatGPT interactive widget (2026-12-08): on the quadratic chat (the `chatgpt-code-math-table.html` chat), `__glossPrompt()` on "Where:": the message has "…using the quadratic formula:", then `$$x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}$$`, then "[an interactive widget is here; its controls and live values were not read]", then "Where:". No "Positive discriminant", no `b^2-4ac=1>0`, no "Give feedback", and the three code blocks are there as code.
  - [ ] B2c the widget's formula and live part: highlight the quadratic formula in the widget: it explains, and the report's paragraph is that formula. Highlight "Positive discriminant: 2 real roots": the popup says it is part of an interactive widget and isn't read.
  - [ ] B2d moving the sliders changes nothing: drag a slider, wait 2 s, `__glossDumpChunks()`: the answer's chunks (and their hashes) are unchanged.
  - [ ] B2e a brand-new ChatGPT chat, no reload (problem 2): start a throwaway chat, ask, and as soon as the answer has finished highlight in it and Explain: it explains (no "try again in a moment"). `__glossLoads()` lists a `local-…` chat for this load. Then ask a follow-up in the same chat WITHOUT reloading, and Explain in the second answer: it explains, or the popup says "Reload the page once to explain it". Report which (it says whether ChatGPT gives later turns the real id).
  - [ ] B2f the switch race: in that new chat (still not reloaded), click an older chat in the sidebar and Explain in it as soon as it shows: the report's message numbers and text are all the older chat's. `__glossLoads()` shows the new chat's rows and the older chat's under separate ids.
  - [ ] B2g reload the new chat: it explains as usual, under its real id. After a while, in a later load that explains in another brand-new chat, `__glossLoads()` no longer lists the first one's `local-…` rows.
  - [ ] B2h a formula highlight (2026-12-12), on ChatGPT and on the Gemini app: drag across one rendered formula (inside it, or exactly from its first glyph to its last), then `__glossPrompt()`: the highlight is its TeX as the message writes it (`$…$` inline, `$$…$$` display), not glyphs like "x= 2a −b±". Then select the formula plus one word after it: the highlight is the selected text, as before.
  - [ ] B2i list numbers, on all three sites: in an answer with a numbered list, `__glossPrompt()` shows "1. …", "2. …" (and an `<ol start>` list starting at its own number), and a bulleted list shows "- …". A table's rows have no marker. On claude.ai the first index pass after reloading the extension re-chunks every message once (the chunker version changed); `__glossDumpChunks()` then shows the numbers.
  - [x] B1f claude.ai formulas: captured 2026-12-12 as `fixtures/claude-math.html`; it showed math broken on claude.ai (see "claude.ai math"). Fixed.
  - [ ] B1g claude.ai math, after the fix: reload the extension AND the claude.ai tab (the chunker version changed, so every message re-chunks once). In a chat with inline and display math, `__glossPrompt()` shows each inline formula once as `$…$`, the display equation as its own `$$…$$` paragraph, and no "aaa", "+++" or doubled formulas. `__glossDumpChunks()` shows the same in the stored chunks.
  - [ ] B1h claude.ai formula highlight: select exactly one rendered formula (inline, then the display equation): the report's highlight is `$…$` / `$$…$$`. A formula plus a word keeps the raw selection.
  - [ ] B8k the IndexedDB upgrade (version 3, the embedding cache): after reloading the extension, reload EVERY open tab of each site. A tab left on the old build blocks the upgrade, and the new tab's console says "IndexedDB upgrade blocked by another open tab".
  - [ ] B8g the changed-message note (review M4), on claude.ai: edit an earlier message of yours and, while the new answer is still being written, Explain in a message below it. The popup says "the chat index is still catching up (1 message on the page is indexed in an older version)", or nothing if the index pass already caught up (it now starts at once). The next Explain after the answer finishes has no note.
- [ ] B9 the Gemini app's own selection UI (if any) doesn't hide or fight the Explain button.
- [x] B10 keys typed in the follow-up box don't trigger the site's shortcuts (v10 T4); Escape behaves as in v10. **Passed 2026-12-05, except:** Escape did not hide the floating Explain button (no popup) on the Gemini app. Fixed (see "B8 findings", item 2).
  - [ ] B10a Escape hides the floating Explain button, with no popup open, on the Gemini app, claude.ai and ChatGPT; the selection stays; the site's own Escape behaviour (closing its "Ask Gemini" chip, cancelling an edit) is unchanged.
- [x] B11 Simpler (all four levels) and follow-ups work on the Gemini app. **Passed 2026-12-05.**
- [ ] B12 blocked reasons: a highlight in thinking, a Canvas card, the composer, the sidebar → one sentence each, never silence.
- [ ] B13 an error message (e.g. a wrong API key) says "Gemini API", not "Gemini".
- [ ] B14 a Gem chat and a `/u/1/` chat work. (A Gem chat is expected to say "no chat yet": Gems are unseen and out of scope. Record what it says.)
- [ ] B15 (T5 review) a chat with an image-generation, Deep Research, Canvas or error answer in the MIDDLE: does that turn get `.response-footer.complete` and lose every `.pending`? If not, highlights in the turns below it are refused ("a message above this one is still being written"). Report which, before anything is changed.
- [ ] B16 (T5 review) the 31-turn chat: the page stays smooth while an answer streams (passes fire on class changes).
- [ ] B17 (T5 review) regenerate an answer, and while the new one is being written, run `__glossPrompt()` on an earlier answer: no text of the replaced answer anywhere, no message number past the last kept turn.
  - [ ] B17a (2026-12-12) the image turn: in a chat with a generated image, `__glossPrompt()` on the answer after it. The image turn reads `[the Gemini app generated an image here]` (in recent messages or an excerpt), never its Edit button or hints, and no `<message>` is empty.
  - [ ] B17b the debug log (debug toggle on) prints its entries as lines, each with a tag and attribute names, never text. In the image chat after the fix, there should be no entry.
  - [ ] B17c the hint slot, if the hints show again right after an image is generated: in the page console, `[...document.querySelectorAll('model-response elicitations')].map(e => e.textContent.trim().length)` gives a non-zero length while they show. That confirms where they sit. If it stays 0 while hints are visible, they are elsewhere: capture the turn while they show.
  - [ ] B17d the finish signal: in the page console, `document.querySelectorAll('.response-footer.complete').length` equals the number of finished turns, and `document.querySelectorAll('response-footer').length` is 0 (there is no such element; the footer is a div with that class).

- [ ] B18 (T5 review, only if B15 finds a turn that never finishes) open a long chat with such a turn ABOVE the first screen and scroll up past it: no "replaced from its first message" or "rebuilt" log, and the messages below it keep their numbers in `__glossPrompt()`.

## Things that will cause problems (flagged)

1. **Google tests layouts per account and changes them often.** A third site means a third thing that can break on its own. Capture from the account you actually use.
2. **The widest answer element will contain non-answer parts** (thoughts, chips, buttons). The block reader must exclude them explicitly, or the index fills with "Show thinking" and source titles. That would be a well-formed prompt with the wrong content, the recurring failure mode.
3. ~~**Trusted Types** could break the popup on this site only (probe 0, A8).~~ **Resolved:** the content script's isolated world is exempt (Phase 0 results). A8 stays as the live confirmation.
4. **Shadow DOM** would hide highlights from our selection code, and is the one thing that would change the interface (probe 1, A9).
5. **Canvas / Deep Research / image answers** probably can't be read sensibly; I propose explicit refusals with a reason.
6. **If positions are per page load (the ChatGPT scheme), every ChatGPT known limitation carries over:** the index resets on reload, and a second tab purges the first tab's rows. Documented as such.
7. **The streaming signal** must be seen live, not inferred from a fixture.
8. **Thinking content is a privacy-neutral but correctness-relevant choice** (see decisions).

## Decisions (2026-10-19): all five accepted

1. **Naming:** `SiteId 'gemini-app'`, files `src/sites/geminiApp*.ts`, fixtures `gemini-app-*.html`.
2. **User-visible "Gemini" error strings say "the Gemini API".** Wording only, outside `src/sites/`, in Task 1.
3. **Thinking text is left out of the index and the prompt**; a highlight inside it gets a one-sentence reason. Why (also in CLAUDE.md): it is the model's scratchpad, not its answer, and indexing it would pollute retrieval with reasoning that was never meant to be read.
4. **Canvas, Deep Research and image answers are out of scope**, each with a clear reason in the popup.
5. **The `TurnSequence` glue is copied, not extracted.** ChatGPT's working adapter is not refactored in the version that adds a third site. If the two copies end up identical, extracting them is its own small version later, with both sites' tests already passing.

## Design requirement: explicit, tested exclusions (from decision 3 and flagged problem 2)

The user named this the risk to watch hardest. The widest answer element will contain non-answer parts, and any of them silently entering the index is the recurring well-formed-but-wrong failure, here at the site level. So the reader's exclusions are **explicit data, not side effects of which selectors happen to match**:

- **One named list** in `src/sites/geminiAppBlocks.ts`: each entry is a selector (from a fixture), a reason ("thinking: the model's scratchpad"), and the fixture it was found in. Nothing is excluded except through this list. Nothing outside it is skipped by accident: the reader walks the answer element and every element is either a known content block, a known container to descend into, or a listed exclusion.
- **Accounting test, over every fixture:** for every answer, every non-whitespace text node is either inside a block the reader produced, or inside a listed exclusion. A text node that is neither is reported as **unclassified** and fails the test, with its path (tags and attribute names). New chrome in a future layout shows up as a test failure, not as index pollution, and also not as content silently dropped.
- **One test per exclusion:** with that fixture, the excluded part's text appears in no block, and the content around it is still read (an exclusion that swallows the answer is the opposite failure).
- **Thinking specifically:** C5 was skipped, so there is no real thinking fixture yet. The test inserts text into a real turn's `thinking-overlay` and checks that none of it reaches a block. When a real C5 exists, it is tested both closed and open (the open one has the most thinking text on the page), and the synthetic test stays as well.
- **At runtime, debug only:** if the reader meets unclassified text on the live page, it logs the count and the structural path (never the text), so a layout change is visible in the console before it is visible in an answer.

## Still needed before the adapter is written (2026-11-17)

**Blocking the whole version**
1. **DONE (2026-11-18): not a blocker.** The isolated world is exempt; see Phase 0 results. The original test, kept for reference: **Trusted Types in the extension's own world.** A throwaway build with only `https://gemini.google.com/*` added to `matches` (the content script does nothing there, because no adapter exists). In DevTools, pick the extension in the console's context menu (top left, where it says "top"), and run:
   ```js
   try { document.createElement('div').innerHTML = '<b>x</b>'; console.log('1. innerHTML: allowed'); } catch (e) { console.log('1. innerHTML BLOCKED:', e.message); }
   try { const p = trustedTypes.createPolicy('gloss-probe', { createHTML: (s) => s }); document.createElement('div').innerHTML = p.createHTML('<b>x</b>'); console.log('2. own policy: allowed'); } catch (e) { console.log('2. own policy BLOCKED:', e.message); }
   try { new DOMParser().parseFromString('<b>x</b>', 'text/html'); console.log('3. DOMParser: allowed'); } catch (e) { console.log('3. DOMParser BLOCKED:', e.message); }
   ```
   - 1 allowed: nothing to change.
   - 1 blocked, 2 allowed: a small fix in `popup.ts` (a named policy, DOMPurify's `RETURN_TRUSTED_TYPE`).
   - 1 and 2 blocked (the page restricts policy names): the popup must build its DOM without HTML strings (markdown tokens to nodes). That is a real change outside `src/sites/`, planned separately before anything else.

**Blocking the adapter's core**

2. **Probe 3** (below): identity, order, finish signal, stale trees after a sidebar switch, where the chat id appears in the DOM, and a chat longer than 20 turns. (The fixtures already show one place the chat id appears: `jslog`, §2. Probe 3 should say whether it is on every turn live and matches the URL.)
3. **C7, a mid-stream capture: DONE (2026-11-19)**, as `gemini-app-streaming.html`. `complete` is absent while writing and present when finished, and `.pending` marks the tail (§2, Streaming). Left for probe 3: the same turn's id before and after finishing (A2), and what a **stopped** answer shows (does it ever get `complete`?).
4. **A real transcript-root capture: DONE (2026-11-19),** `gemini-app-three-turns.html`. It is rooted at the scroller itself, which is enough (§2, Transcript root).
5. **The URL shapes note: DONE (2026-11-19)** (§2, URL shapes). Gem chats are unseen, since Gems are not in use.
6. **DONE (2026-11-19):** seven throwaway recaptures, renamed and with the signed URL replaced (Phase 0 results, second round). Still untracked.
6a. **Decisions 6–8 are made (2026-11-19).** One capture is still needed for decision 8, an answer that both runs code and shows an ordinary code block, saved with "Show code" closed and then open. The capture must show **which block is the ran one by something other than view state**. If nothing does, the fallback is decided then, not now.
   - **First attempt (2026-11-19), `gemini-app-two-code-blocks.html`:** "compute 2^64 in Python, then show JavaScript" ran **nothing**. It gave two ordinary blocks (Python, JavaScript), both `display: block`, no `toggle-code`, no "Code output". It is a useful fixture for two ordinary code blocks in one answer, but the rule for ran code stays open.
   - **DONE (2026-12-04), `gemini-app-ran-code.html`:** the model really ran code. One answer holds both kinds:
     - **block 0, the code that ran:** two `pre`s with `mat-divider.code-result-divider` between them, then `code.code-result-container` holding the output. The divider and the output are inside the `code-block`, and so inside `message-content`.
     - **block 1, an ordinary block the model wrote:** one `pre`, no divider, no output. It repeats much of block 0's code (both define the same function).
     - **What this confirms:** the rule tells them apart by structure, per block. Block 1 is read exactly as its `pre`; every text node of block 0, the output included, is accounted as `excluded code the model ran`. Two tests pin this (reader and adapter), and a mutation that decides per answer fails both.
     - **View state:** in the saved DOM, block 0's inner `div.code-block` (both `pre`s and the output) is `height: 0; display: none`, i.e. "Show code" closed, although the block's header showed on the page. The rule ignores it; a test flips it to `display: block` and the read output does not change.
     - The rule is no longer provisional (two captures: `math`, `ran-code`). Still unseen: the same answer saved with "Show code" open, which the flip test stands in for.
   - **Only known example:** `math` (a question that needed a calculation). A prompt that more reliably makes it run code is something like "Use code execution to compute the 30th Fibonacci number, then separately write a JavaScript function that does the same". If it still won't, the rule falls back on what `math` shows, decided at that point.

**Blocking only the reader's exclusion tests** (the adapter core can start without them, but the reader is not finished until they exist)

7. **C5 thinking, panel closed and open: SKIPPED (2026-11-18).** No "Show thinking" control appears on the user's Gemini app, so there is nothing to capture. The user will capture one if a thinking panel ever shows up in normal use. Until then:
   - **What is tested:** the mechanism. A recaptured real turn gets text inserted into its (real, empty) `thinking-overlay`, and the test checks that none of it reaches a block while the answer around it is still read. The test is labelled as synthetic content in real structure.
   - **What is NOT tested:** that real thoughts render inside `thinking-overlay` at all. They could appear in a sibling element when the panel opens. If so, the exclusion would miss them. The accounting test cannot see this either, since no fixture has thoughts. The runtime unclassified-text log (debug only) is then the only thing that would show it.
   - **Live checklist B12, the "highlight in thinking" line:** cannot be run. It is marked not run, not passed.
8. **C6 search with sources: DONE (`sources`, `attachment`).** Inline chips have text and are tested. `sources-list` and `source-footnote` are still empty in all seven, so they are tested only for not swallowing content.
9. **C4 table plus display formula: DONE** (`table`: 5 rows; `formula`: 2 `math-block`s).

**Before the anchor is called settled**

10. **C9 an old chat, C11 a regenerated answer** (`div.single-draft-response-container` in every header suggests multiple drafts exist), **C10 a Gem chat.**

### Probe 3: identity, order, the finish signal and the chat id (rewritten 2026-11-19)

Rewritten after the second-round fixtures:
- **The finish signal** is `complete` plus `.pending`. `processing-state-visible` is dropped, since it means nothing.
- **The chat id** is taken from `/app/<id>` anywhere in the path, so `/u/N/` and query strings are handled.
- **New:** the report compares each turn's chat id in `jslog` with the URL's.
- **New:** it shows how many chats each `infinite-scroller` holds (the stale-tree question from ChatGPT's B4).
- **New:** the last turn's state is printed (for the stopped answer).

**Read-only steps (1–4, 8, 9)** run on the long chat. **Steps 5–7 and 7b send messages**, so they run in a throwaway chat. After each step, run `__glossProbe3Report("step name")` and keep the output. It prints no message text and never the chat id itself; turn ids are cut to 6 characters.

```js
// Gloss v11 probe 3: turn identity, order, finish signal and chat id on the Gemini app.
// Prints turn ids cut to 6 characters, counts, tag and attribute names. Never message text, never the chat id.
(() => {
  const TURN = '.conversation-container';
  const short = (id) => (id || '(no id)').slice(0, 6);
  const urlChat = () => (location.pathname.match(/\/app\/([0-9a-f]{8,})(?:\/|$)/i) || [])[1] || null;
  const jslogChat = (t) => {
    for (const el of t.querySelectorAll('[jslog]')) {
      const b = (el.getAttribute('jslog').match(/W1sic[A-Za-z0-9_+\/-]+/) || [])[0];
      if (!b) continue;
      try {
        let s = b.replace(/-/g, '+').replace(/_/g, '/');
        while (s.length % 4) s += '=';
        const m = atob(s).match(/"c_([0-9a-f]+)"/);
        if (m) return m[1];
      } catch { /* not base64: ignore */ }
    }
    return null;
  };
  const succ = new Map(), pred = new Map(), conflicts = [], recycled = [], dupes = [];
  const elId = new WeakMap(), seen = new Set(), left = new Set(), stateOf = new Map(), transitions = new Map();
  let last = [], samples = 0, most = 0, fewest = Infinity;
  const state = (t) => {
    const footer = t.querySelector('.response-footer');
    const pending = t.querySelectorAll('.pending').length;
    return `footer:${footer ? (footer.classList.contains('complete') ? 'complete' : 'NOT-complete') : 'none'} pending:${pending ? 'yes' : 'no'}`;
  };
  const sample = () => {
    samples++;
    const turns = [...document.querySelectorAll(TURN)];
    const ids = turns.map((t) => t.id);
    most = Math.max(most, turns.length); fewest = Math.min(fewest, turns.length);
    if (new Set(ids).size !== ids.length) dupes.push(samples);
    turns.forEach((t, i) => {
      const was = elId.get(t);
      if (was !== undefined && was !== t.id) recycled.push(`${short(was)} -> ${short(t.id)}`);
      elId.set(t, t.id); seen.add(t.id);
      const s = state(t), p = stateOf.get(t.id);
      if (p !== undefined && p !== s) { const k = `${p}  =>  ${s}`; transitions.set(k, (transitions.get(k) ?? 0) + 1); }
      stateOf.set(t.id, s);
      if (i === 0) return;
      const a = ids[i - 1], b = ids[i];
      if (succ.has(a) && succ.get(a) !== b) conflicts.push(`after ${short(a)}: ${short(succ.get(a))}, later ${short(b)}`);
      if (pred.has(b) && pred.get(b) !== a) conflicts.push(`before ${short(b)}: ${short(pred.get(b))}, later ${short(a)}`);
      succ.set(a, b); pred.set(b, a);
    });
    for (const id of last) if (!ids.includes(id)) left.add(id);
    last = ids;
  };
  const timer = setInterval(sample, 150);
  window.__glossProbe3Report = (step = '') => {
    sample();
    const chains = [...seen].filter((id) => !pred.has(id)).length;
    const chat = urlChat();
    const holders = new Set();
    if (chat) for (const el of document.querySelectorAll('*')) for (const a of el.attributes) if (a.value.includes(chat)) holders.add(`${el.tagName.toLowerCase()}[${a.name}]`);
    let agree = 0, disagree = 0, noJslogChat = 0;
    for (const t of document.querySelectorAll(TURN)) { const c = jslogChat(t); if (!c) noJslogChat++; else if (chat && c === chat) agree++; else disagree++; }
    const scrollers = [...document.querySelectorAll('infinite-scroller')].map((s) => {
      const ts = [...s.querySelectorAll(TURN)];
      const chats = new Set(ts.map(jslogChat).filter(Boolean));
      return `${ts.length} turns, ${chats.size} chat(s)${chat && chats.has(chat) ? ' incl. the URL chat' : ''}${s.getClientRects().length === 0 ? ', HIDDEN' : ''}`;
    });
    const parents = new Set([...document.querySelectorAll(TURN)].map((t) => `${t.parentElement?.tagName.toLowerCase()}.${[...(t.parentElement?.classList ?? [])].filter((c) => !c.startsWith('ng-')).join('.')}`));
    const lastTurn = last.length ? document.getElementById(last[last.length - 1]) : null;
    console.log(`[probe3] ${step} | path ${location.pathname.replace(/[0-9a-f]{8,}/gi, '<id>')}${location.search ? ' +query' : ''} | URL chat id ${chat ? 'found' : 'NONE'} | samples ${samples} | mounted ${last.length} (fewest ${fewest}, most ${most}), first ${short(last[0])}, last ${short(last[last.length - 1])} | distinct turns ${seen.size} | chains ${chains} | turns that left the page ${left.size} | conflicts ${conflicts.length} | recycled ${recycled.length} | samples with a duplicate id ${dupes.length}`);
    console.log(`[probe3] jslog chat id vs URL: ${chat ? `agree ${agree}, DISAGREE ${disagree}, none ${noJslogChat}` : 'n/a (no chat id in the URL)'} | last turn ${short(lastTurn?.id)}: ${lastTurn ? state(lastTurn) : '-'}`);
    console.log('[probe3] infinite-scrollers:', scrollers, '| turn parents:', [...parents], '| attributes holding the URL chat id in plain text:', [...holders]);
    if (conflicts.length) console.log('[probe3] conflicts:', conflicts.slice(-10));
    if (recycled.length) console.log('[probe3] recycled:', recycled.slice(-10));
    console.table([...transitions].map(([change, times]) => ({ change, times })));
  };
  window.__glossProbe3Stop = () => { clearInterval(timer); window.__glossProbe3Report('final'); };
  console.log('[probe3] recording. After each step run __glossProbe3Report("step name").');
})();
```

| Step | Where | Do | Expect, if the "keeps what it loads" reading is right |
|---|---|---|---|
| 1 `start` | long chat | at the bottom, paste the probe | URL chat id found; jslog agree = mounted, disagree 0 |
| 2 `top` | long chat | scroll slowly to the very top, letting older turns load each time | distinct turns = all of them; chains 1; left 0; conflicts 0; still disagree 0 |
| 3 `bottom` | long chat | scroll slowly back to the bottom | unchanged: left 0 |
| 4 `drag` | long chat | drag the scrollbar fast, top to bottom, a few times | left 0, conflicts 0, recycled 0 |
| 8 `switched` | long chat | switch to another chat in the sidebar, report; then switch back, report as `switched-back` | how many infinite-scrollers; whether one still holds the old chat (and is HIDDEN); jslog **disagree** > 0 means the old chat's turns stay mounted |
| 9 `reload` | long chat | note the `last` id, reload, **paste the probe again**, report | the same `last` id after a reload means the turn id is stable across loads |
| 5 `sent` | throwaway (paste again there) | send "say hi", wait until it finishes | a transition `footer:NOT-complete pending:yes => footer:complete pending:no`; the new turn's id did not change (left 0) |
| 7b `stopped` | throwaway | ask for "a 1500-word story about a lighthouse", press **Stop** after a few lines, wait 10 s | the last turn's state: does a stopped answer ever get `complete`? Does `.pending` stay? |
| 6 `regenerated` | throwaway | regenerate an answer | does the turn keep its id (left 0) or get a new one (left 1, a conflict)? |
| 7 `edited` | throwaway | edit a prompt and send | same question |

Steps 8 and 9 are read-only, so they run on the long chat right after 1–4. Then `__glossProbe3Stop()`.

## Phases after capture

- **Phase 1 (me):** read the fixtures; replace §2–§5 with verified answers and selectors; write probe 3. **Gate:** no stable per-turn identity, or turns mounted as islands without an absolute index → stop and re-plan with you.
- **Phase 2 tasks** (each with failing tests first, one commit each): T1 registry + `matches` + naming strings (no behaviour change on the other two sites); T2 block extraction against the fixtures; T3 the adapter (identity, streaming, conversation id, blocked reasons); T4 the prompt-harness test; T5 an independent fresh-context review of the whole branch; T6 your live checklist and the docs.

### Phase 2, refined after Phase 0 (2026-12-03)

Phase 0 is complete, apart from three non-blocking items (ran code, a thinking panel, `/u/1/app/<id>` seen live), plus the stopped capture, which T2 needs before it is finished. Branch `v11-gemini-app`. The fixtures are committed with T2, the first task that cites them.

| Task | What | Depends on |
|---|---|---|
| **T1** | `SiteId 'gemini-app'` and gemini.google.com in `registry.ts` (exact host; look-alikes rejected); the `matches` line (already on the branch); user-visible "Gemini" (the API) → "the Gemini API". `getAdapter()` still returns `null` for the Gemini app until T3, so the content script stays inert there. | nothing |
| **T2 (DONE 2026-12-04)** | See "T2 as built" below the table. `src/sites/geminiAppBlocks.ts`: the walk-based reader. It reads blocks (`p`, headings, lists, `blockquote`, the `pre` of a code block, table rows), substitutes `data-math` (`$…$` / `$$…$$`) and skips the **named exclusion list**, with no `textContent` on a whole block. Tests: blocks per fixture, the **accounting test** over all fixtures, one test per exclusion (its text reaches no block, its neighbours are still read), the synthetic `thinking-overlay` test, user text with line breaks and without the `h5`, and the code labels. | the stopped capture, to finish |
| **T3a** | `TurnSequence` option `keepsEverything` (decision 9). ChatGPT's 20 tests unchanged; new tests for replacement, restart, the empty window and the still-loud reorder. A quiet restart reports `restarted: true` (an optional field, present only with the option) instead of `reset`, because the glue logs a warning on `reset`. Plus the user's reused-number test in `indexer.test.ts`. **DONE 2026-12-04.** | decision 9 confirmed |
| **T3b** | `src/sites/geminiApp.ts`, with the glue copied from `chatgpt.ts`:<br>• the conversation id from `/app/<hex>` anywhere in the path (`null` on `/app`), plus the page-load token;<br>• the root: the non-empty `infinite-scroller` whose turns' `jslog` chat id is the URL's, judged per scroller and recovering when the condition clears;<br>• the window cut at the first unfinished or id-less turn (decision 10);<br>• `getLastMessagePosition`, `getOrderStatus` (detached path kept, the stopped-answer note), `isMessageCurrent`;<br>• `explainBlockedReason`: thinking, cards, images, ran code, still being written, no chat id, page and URL disagree, unfamiliar layout. It logs structure, never text. | T2, T3a, decisions 9–11 |
| **T3b (DONE 2026-12-04)** | See "T3b as built" below the table. | |
| **T4 (DONE 2026-12-04, `src/context/geminiAppPrompt.test.ts`)** | the `prepareExplainPrompt` harness on a Gemini app fixture: message numbers and sections in chat order. | T3b |
| **T5** | an independent fresh-context review of the whole branch, aimed at the recurring failure mode (order, ids, keys, exclusions). | T1–T4 |
| **T6** | the live checklist (A1–A9, B1–B14, plus regenerate and edit, and a stopped answer's note) and the docs. | T5 |

### T2 as built (2026-12-04)

**The final exclusion list is `EXCLUSIONS` in `src/sites/geminiAppBlocks.ts`**, one entry per excluded part: its name, match rule, why, the fixtures it was seen in, whether it holds text there, and a popup reason where one applies. Tests check every entry against the fixtures: its selector matches a real element in each fixture it names, and its "holds text" flag is true. So the list in this plan is no longer the source of truth.

**How the accounting works.** The reader records, while it reads, what happened to every text node:
- read into a block;
- read as a formula;
- left out by a named exclusion.

`accountAnswer` / `accountUser` report every text node of a turn. Text that is none of these is **unread**. Text read from inside a custom element (a site component, a tag with a hyphen) that is not in `KNOWN_COMPONENTS` is **unfamiliar**. Both fail the accounting test, which runs over every turn of all 11 fixtures. Unfamiliar text is still read, so a new layout loses nothing live; the failure only shows in tests. **Mutation-checked:** disabling the source-chip exclusion fails the accounting in exactly the three fixtures with chips.

**Changes from the second draft, all found in the fixtures:**
- **`.response-footer` holds text** in `stopped` ("You stopped this response", inside `response-info-line`).
- **`model-response-disclaimers` holds text** in `three-turns` and `two-code-blocks` ("…can make mistakes."). It sits in the turn, beside `model-response`, not inside it. The reader never reads outside `model-response`, and a test now requires that any turn text outside the question and answer is inside a named exclusion.
- **Source chips** are also in `three-turns`. The entry matches `sources-carousel-inline` as well as the chip.
- **Code the model ran: PROVISIONAL rule (confirmed 2026-12-04 by capture 6a, `ran-code`; see "Still needed", item 6a).** It is a `code-block` containing `.code-result-divider`. In `math` the ran block has a `mat-divider.code-result-divider` and then the output `pre`; the ordinary blocks in `code` and `two-code-blocks` have neither. The rule is structural, so it does not depend on "Show code" (a test sets the block's `display` and checks nothing changes). **One sighting only.** Capture 6a still has to confirm it: ran code next to ordinary code, "Show code" closed and open. Note: `two-code-blocks` was that request, but the model did not run code there (both blocks are ordinary), so it does not count.
- **Read output checked by eye, every block of every fixture, beyond what the tests assert:** questions once, no "You said" label, no chip titles, follow-ups, code labels, card text, image captions or info line; formulas once; table rows intact; the ran code and its output absent.

**Decided by the user (2026-12-04):** the weather fixture stays as it is (a city in a weather query is not sensitive). The ran-code rule stays PROVISIONAL (one example) unless one more direct 6a attempt makes the model actually run code. **It did (2026-12-04): the rule is confirmed, per code block, and is no longer provisional.**

### T3b as built (2026-12-04)

`src/sites/geminiApp.ts`, registered in `src/sites/index.ts`, so the extension is now active on gemini.google.com. The glue is copied from `chatgpt.ts` (decision 5). The differences:
- **Root:** `infinite-scroller[data-test-id="chat-history-container"]`, judged per scroller. Empty scrollers are never candidates. A scroller is chosen if its turns' `jslog` chat ids (decoded from base64, found by their `c_` label, not by array position) are all the URL's chat. A single non-empty scroller whose turns name no chat yet is also accepted. Nothing is remembered between calls, and a test shows it recovers the moment a disagreeing turn is gone. No turns on the page (the switch moment) means "not ready".
- **Chat id:** `/app/<hex>` anywhere in the path, lowercased, query ignored. `/app` (a new chat) and unseen shapes (Gems) mean `null`, so the adapter does nothing.
- **Window:** turns in DOM order, cut at the first turn that is unfinished or has no id (decision 10). `TurnSequence` gets `keepsEverything` (decision 9). A quiet restart is logged with `console.info`; a conflict with `console.warn` plus the note.
- **`getLastMessagePosition`:** the last placed turn's answer, but only when nothing was cut. So stale-tail clean-up works on this site, unlike ChatGPT. Known risk, accepted: if the page ever drew a chat top-down with its newest turns not yet present, clean-up would delete the later turns' rows. They would be re-indexed on the next pass, since they are on the page. That is extra work, not wrong content.
- **Excluded parts are not explainable:** `getMessageForNode` returns `null` for a node inside any named exclusion, and `explainBlockedReason` gives that exclusion's reason. Thinking, cards, images and ran code have their own sentences; every other exclusion gets a general one.
- **Stopped note (decision 11, wording approved):** "this answer was stopped before it finished" when the answer's `response-info-line` says "stopped" (English only, best effort); "there is a status line under this answer, so it may not be complete" for any other info line. Tests show the content is identical with and without the line.
- **`observedAttributes: ['class']`:** the finish is a class change.
- **`getUnrecognizedRowIds`** (debug log) now includes the live counterpart of the accounting test: per turn, unread text or an unfamiliar component, by tag only.
- **The user's decision-9 test, the adapter half:** in the real three-turn fixture, changing the last turn's id and text (a regenerate) leaves its message ids at 10004/10005 and the generation unchanged. Together with the indexer test, the whole chain is covered.

**Corrections to earlier sections of this plan:**
- Decision 10's "the indexer's 60 s stuck-streaming fallback still indexes them" is **wrong for this site**. Unfinished turns are cut from the window, so they never reach the indexer, exactly as on ChatGPT. A layout with no footer at all would leave its turns unreadable, with the "still being written" reason. That is still visible, not silent.
- **Canvas and Deep Research have no reason sentence yet** (decision 4): nothing has been captured, so there is no selector. Canvas lives in a side panel, outside the turns, so a highlight there gets "not part of a chat message". If Deep Research renders inside `model-response`, its text would be read, and the debug log would report it as unfamiliar. Live checklist item: try both once, and capture them if they are inside a turn.

### T5: independent review (2026-12-04), and what was done

A fresh-context reviewer read `3cca4d4..5bd16a9`, aimed at the three places the user named (picking the right list, the quiet regenerate/edit path, the tail clean-up). It confirmed the strengths below with two probe tests (deleted afterwards), and found three Important issues, two of them verified by probe. All three are fixed, each with a failing test first and a mutation check.

**Confirmed sound:** a reused number can't expose old text (the T3a test, plus F4); the right-chat guard is pure and per scroller, the empty scroller is never a candidate, and a pass that straddles a sidebar switch aborts (the generation string carries the chat id); the reader takes no block's `textContent` except a `pre`, and nothing depends on view state; decision 11 holds (the info line only feeds the note); claude.ai and ChatGPT are untouched apart from strings, `matches`, the registry and an opt-in flag.

**Important 1 (verified by probe), FIXED: the replaced turns were sent while their replacement was being written.** The answer being written is cut from the window, so `whole` was false, `getLastMessagePosition()` was null and the tail clean-up did nothing. The replaced turn's rows stayed and came back as excerpts "after" the highlight (or in whole-chat mode), with no note: the recurring failure. Probe: index `[t1, t2, t3]`, regenerate `t3`, click in `t1`: the old `t3` text was in the prompt as 10004/10005. A mid-chat edit left the whole discarded tail. If the new answer never finished, it would last the page load.
- **Fix:** `readSnapshot` notes, before observing, whether every turn from the cut on is unknown to the sequence (no id, or never placed): `tailIsNew`. Such a tail is new (a message, a regenerate, an edit) and can only follow the last placed turn, so `getLastMessagePosition()` returns that turn even though the window is cut. A known turn below the cut still means "end unknown", so nothing is deleted then.
- **Tests:** the probe kept as an end-to-end test (`geminiAppPrompt.test.ts`: a regenerate without and with an id, an edit of the second message; no replaced text, no number past the last kept turn, no note), and adapter tests. Without the fix, 6 fail.
- **Left:** between the regenerate and the next index pass (debounced, about a second), a click could still see the old rows.

**Important 2 (verified by probe), FIXED: forgetting and restarting were judged on the cut window, not the page.** History loading above an unfinished turn (`[aa01, aa02 pending, aa03…]` with `aa03…` known) restarted the frame: a new generation (the whole index wiped and re-embedded), and the known turns renumbered. Content stayed right; the cost was a full re-index.
- **Fix:** `TurnSequence.observe(window, page)`. `page` is every turn on the page, the window its prefix, `''` for a turn with no id. With `keepsEverything` the anchor, the order check, what is forgotten and whether the chat was replaced are judged on the page; only the window is numbered. A repeated id anywhere on the page is detached; a page the window is not the start of throws (a caller bug). ChatGPT passes no page, so its behaviour is identical. The adapter passes every turn's id.
- **Tests:** 7 in `turnSequence.test.ts`, 1 in the adapter (history loaded above with a pending turn: no generation change, `aa01` at 4998, nothing moves when it finishes). Without the wiring, the adapter test fails.
- **Not fixed, needs live evidence (decision 10 is unchanged):** a turn that NEVER finishes in the middle of a chat (an error answer, or an out-of-scope type such as Deep Research, Canvas or image generation, if those never get `.response-footer.complete` or keep a `.pending`) would leave every turn below it unplaced for good, refused with "a message above this one is still being written". `.pending` is also searched across the whole turn, including excluded parts. Live check below (B15). If it happens, deciding how to handle it is the user's call, not a guess.

**Important 3 (plausible, not seen), FIXED: the guard's scope was wider than what it protects.** `chatIdsIn` decoded every `jslog` anywhere in the scroller, so any component inside an answer naming another chat (a past-chat reference, say) would refuse the chat for good: the B4 lesson again.
- **Fix:** one carrier per turn: its own answer's `response-container[jslog]`, read at `[0][1]` (`"c_<chat>"`). Every turn of all 12 fixtures has exactly one such carrier, in that shape. This also replaces about 20 decodes per turn with one (the reviewer's performance minor).
- **Test:** an answer containing another chat's `jslog` is read normally (failed before the fix). The existing "one turn of another chat is refused, and recovers" test still passes.

**Minor, done:** a one-time `console.warn` when finished turns name no chat (the guard would otherwise switch off silently if Google changed the `jslog` format), with a test; the missing space in the Gemini API error string (`gemini.ts`).

**Minor, recorded, not done:**
- Performance: a pass reads the snapshot several times per message, and passes fire on any `class` change. Now one decode per turn; still worth timing on the 31-turn chat in the live test (B16).
- Gem chats (`/gem/…`) say "this page has no chat yet", which is misleading. Gems are unseen and out of scope (B14).
- A slot taken by a turn with no `user-query` keeps the old turn's question row (only the roles present are rewritten). Rare; not seen.
- If the last turn has two answers, there is never a tail clean-up. Rare; not seen.

**Set aside by the reviewer, with reasons:** the same text hash in a different turn (identical content, harmless); two turns mapped to one slot (distinct within a window, rewritten by hash over time, stale elements skipped by `isMessageCurrent`); a quiet renumber after a forget (heals); the sidebar switch in its variants (nothing leaks, nothing real is deleted); editing the top turn while older history is not loaded (a gated restart, content right); clean-up during a partial top-down render (accepted above); the `range.toString()` paragraph fallback (same on every site); edit mode briefly showing an empty question (transient, unverified).

### claude.ai layout change (2026-12-05), found by live check B1

**Seen live:** on claude.ai every row was unrecognised (`rows with no recognized role/id: ['0','1','2','3']`), `__glossDumpChunks()` was empty, and an Explain click did nothing. Not caused by v11: claude.ai changed its markup. The golden test still passed because it reads the old fixtures. New fixture: `fixtures/claude-conversation-2026-12.html` (a throwaway 8-row chat; privacy scan clean).

**Cause, confirmed from the code and the fixture.** The proposed hypothesis was half right:
- **Roles: not the value.** `roleFromRow` already expected `"human"`. What changed is *where* the attribute sits: `data-perf-row` (and `data-perf-row-streaming`) moved from the `[data-testid="transcript-row"]` row onto the row's own `<article data-transcript-row>`. `row.dataset.perfRow` was `undefined` on every row, so every row, user rows included, failed role detection. That alone explains "all rows unrecognised".
- **Answers: yes.** `[data-perf-reply-text]` is gone, so even with roles fixed, every answer would have read as empty. The text is now in `[data-cds="AssistantMessage"] [data-cds="Prose"]`.
- **Also found:** `isStreaming` read the streaming flag from the row, so in the new layout it always said "finished" and an answer would have been indexed mid-stream. And the watched feed (`div[role="feed"][data-perf-region="transcript"]`) is not in the capture (B1b checks it live).

**What was built (`claude.ts`, tests in `claudeNewLayout.test.ts`):**
- **Both layouts are read.** The old fixtures and the golden test pass unchanged (no snapshot update).
- **The role** comes from the named component (`UserMessage` / `AssistantMessage`) when there is one, otherwise from `data-perf-row` read from the row or its one article. `data-perf-row` stays as a source because it is on every row whatever its content (an attachment-only question may have no text element, and skipping it would hand the question lookup an earlier, wrong question). If the two disagree, the row is not read.
- **The answer text** is the answer's one `Prose`. The "Claude responded: …" screen-reader heading, the code block's language label and the action bar are outside it (tested).
- **An answer with more than one `Prose`** has not been seen. Reading the first would drop the rest; reading all might take in text that is not the answer (thinking, tool output). So it is refused visibly, as an unrecognised row, with a reason in the popup, until it is captured (B1d).
- **The streaming flag** is read from the same element as the role.
- **The watched root** is the feed if present, otherwise the rows' parent (seen in the fixture).
- **`explainBlockedReason`** for claude.ai: no chat yet; not part of a message; a layout that may have changed; more than one text body. It logs structure only (attribute names, component names, the selection's path), never text.
- **A one-time `console.warn` per chat** when rows exist and not one is recognised: "the site's layout may have changed".

**Lesson (also in CLAUDE.md):** the golden test protects against OUR changes, not the site's. Only a live check catches a site redesign, so B1/B2 (and the Gemini app's equivalent) are re-run in every version.

### B3 findings (2026-12-05), from the live `__glossPrompt()` output

1. **A wrong chat total, in the console and in every popup footer.** A 2-message Gemini app chat said "indexed 2 of ~10002 messages" (console) and "2 of ~10002 messages indexed · older messages not loaded" (popup). `getCoverage` computed the total as `getLastMessagePosition() + 1`, which is a count only where positions start at 0 (claude.ai's `data-index`). On the Gemini app they start at 10000 (`TurnSequence`'s base). **Fix:** a new required `SiteAdapter.getChatLength()`, so each site states whether it knows its length: claude.ai gives the last index + 1; ChatGPT and the Gemini app give null (neither marks the top of the chat), and the line says "true chat length unknown". Counting properly once the top is reached would need a "start of chat" signal, which no Gemini app capture has shown. The console's unknown-length wording no longer gives claude.ai's reason ("the last message isn't currently rendered"), since it differs by site. Tests: `src/rag/coverage.test.ts`, plus each adapter.
2. **"The page has a gap before message 10001"** on a chat that starts there. Where the start of the chat can't be told from "older messages not loaded" (the Gemini app, ChatGPT), "gap" claims more than is known. **Fix:** the report says "nothing more is on the page before message N (earlier messages may not be loaded, or the chat starts there)", and the popup "only 1 of 2 nearby messages found, earlier ones may not be loaded". The same wording is used on claude.ai, where it is still true (there a shortfall is always a real gap, because row 0 is recognised as the start).
3. **The message window was not centred on the highlight.** `prepareFocal` windowed the source message around the centre of the highlight's *paragraph*. For code, the paragraph is the whole block, so a highlight near the top of a block longer than the 4000-token message ceiling fell outside the window: it started at `[… trimmed …]\n):`, past the highlighted line. The model still saw the line through `<paragraph>`. **Fix:** the window is centred on the highlight's position inside the original paragraph (so an identical line elsewhere in the message can't take the window), falling back to the paragraph as before. Both cut ends now move inward to a line break if one is within 200 characters, so code is never cut mid-line. The window only shrinks, so the ceiling holds.

### B8 findings (2026-12-05), and the smaller items found with them

**1. B8: tab 2 of a chat deleted tab 1's index.** Chat `/app/9d99…` (31 turns). Tab 1 explained correctly (8 excerpts, ≈77316 est. tokens whole chat). Tab 2 opened on the same chat and explained correctly. Tab 1 then switched chats in-app and back, and its next Explain had 2 excerpts, ≈58209 tokens, 0 chunks for 10017–10019, while the footer said 62 messages indexed. 33 s later (tab 2 closed in between) it was back to normal.

**Cause, in plain words.** Each page load keeps its own index rows, because positions are only valid for one load. When a load first uses the index it also deleted *every other load's* rows of the same chat, on the v8 assumption that they could only be stale. Tab 1 was still open, so tab 2 deleted tab 1's whole index. Tab 1 did not notice until its next index pass, which only runs when the page changes: the in-app switch was that change. Tab 1 then rebuilt its index top-down (9958 first), and the Explain clicked during the rebuild searched an index that did not yet have the newest messages or most embeddings. The footer looked fine because it was read at the *end* of the click, seconds later, after the rebuild had written the records. Closing tab 2 did nothing: the rebuild had simply finished.

**The two candidate causes, separated (by test, not live):**
- *Two tabs, no in-app switch:* the real wipe (`generation.test.ts`) deleted the open tab's rows. Without an in-app switch, tab 1 would have explained from an EMPTY index until the page changed.
- *An in-app switch with one tab:* the real Gemini app adapter keeps the same numbering (same generation, so no wipe) and the same ids, whether all turns come back at once or the newest first with history loading above (`geminiApp.test.ts`, "an in-app chat switch away and back"). Not a cause; only the trigger of the rebuild.

**Fix (prevention):** `src/rag/pageLoadLock.ts`. Each load holds a Web Lock named after its token for as long as its page lives; the browser releases it when the tab closes, reloads, crashes or is discarded. On its first use a load deletes only the rows of loads whose lock is gone. No timer or threshold. If the Web Locks API is missing, nothing of other loads is deleted (rows of closed tabs stay, unused). Tests: open tab kept, closed tab removed, own lock held from first use, no API keeps everything. Mutation-checked.

**Fix (visibility), `gather.ts`:** the Explain path now reads records and chunks in ONE read-only transaction (`getIndexSnapshot`) and counts the footer from it, so the footer describes what was searched. It compares the page with the index: finished messages on the page, not sent in full, with no record → WARNING `the index is behind the page: N of M messages on the page are not indexed yet (ids)`, a popup note `the chat index is still catching up (…)` shown first, and an index pass is requested (`indexRequests.ts`) so the tab catches up without waiting for the page to change. Chunks searched without an embedding → WARNING `N of M searchable chunks have no embedding yet, so they could only be found by keyword`. Reading the page can renumber the chat (ChatGPT, the Gemini app); if it does, the comparison is dropped like any other read across a renumbering (mutation-checked).

**2. B10: Escape did not hide the floating Explain button on the Gemini app.** There was never an Escape handler for the button on any site; where Escape hid it, the site cleared the selection itself. Now `explainButton.ts` listens on `window` in the capture phase (before any page listener, so a site that stops Escape can't hide it from us), hides the button, leaves the selection, does not prevent or stop the event, and skips an IME composition. linkedom has no capture phase, so the test checks the registration and the hide; B10a checks the rest live.

**3. "Excerpts 8 of max 8" but 7 `<excerpt>` blocks.** Chunks next to each other in one message are merged into one `<excerpt>` (`groupExcerpts`); the count was of chunks. The report now says `excerpts 8 of max 8 (sent as 7 <excerpt> blocks: chunks next to each other in one message are merged)`, and the popup counts blocks, which is what the model sees.

**4. Only 10017 sent as recent before 10019.** Not a demotion (that has its own report line). The nearby-message count (2) includes the question, which has its own section; on the Gemini app the question of 10019 is 10018, so one slot was left, for 10017. The report now says `nearby messages: 2 asked for; the question (10018) is one of them and has its own section, so 1 sent as recent (10017)`. **Decided 2026-12-05:** the v5 rule stays (the question counts as one of the nearby messages); no code change. The count joins v6's untuned values (compare 2, 3, maybe 4 on answer highlights: quality against excerpts lost to the budget; 3 = one whole earlier turn). The `nearby messages:` report line stays, since it explains why only one earlier message appears.

**5. For v12 (no change now):** a popup stays open with the old chat's thread after an in-app chat switch. Recorded in CLAUDE.md under v12.

### Independent review of the B8 fix (2026-12-05), and what was done

A fresh reviewer (did not write the fix) checked `4d30350` and `4d2a674`, with a probe in headless Chrome 158 (a localhost page and `Page.createIsolatedWorld`: the same kind of isolated world as a content script, but not a real extension). No Critical issue.

**The six questions:**
1. **Origin.** IndexedDB and Web Locks are both per page origin, so each site's tabs see only that site's rows and locks: a gemini.google.com tab can never delete claude.ai or ChatGPT rows, or the reverse. claude.ai ids have no `~`, so no lock and no purge there. Probe: a lock taken in an isolated world shows in the page's own `query()` and in another tab of the same origin, and not on another origin. Not proven for a real extension: B8a now checks both console contexts.
2. **Back/forward cache, discarded, frozen tabs.** Probe: a page holding our lock goes into the back/forward cache, keeps the lock, and comes back with it, so its rows stay protected. When another tab queries the locks, Chrome evicts the cached page; either way round is safe (a page whose rows were removed never comes back with its old token). Discarded tabs: the lock is released and the tab reloads with a new token (consistent). Frozen tabs keep their lock. Side effect recorded in CLAUDE.md, Known limitations.
3. **Timing.** No load writes before its lock (every reader and writer awaits the gate, which takes the lock first). One narrow race: the purge read the open locks BEFORE the rows (M1, fixed).
4. **No Web Locks.** Rows of closed tabs would pile up, but the API exists in Chromium isolated worlds on HTTPS, so the path is dead in practice. A failed lock query no longer gives up for the whole load (M6, fixed).
5. **The "catching up" note can't loop** (an index pass never triggers an Explain) and **does not fire in a normal chat** (every case that gets no record is never compared; checked case by case). "An index pass was requested" could be untrue while an answer streams (M3, fixed).
6. **An incomplete index with no warning:** missing embeddings were a debug-only WARNING (I1, fixed: popup note); a record holding a changed message's old text was not noticed (M4, existed before, fixed); messages never mounted stay as before (coverage line only).

**Findings and what was done (each fix test-first, the test failing before it):**
- **I1 (Important), fixed:** chunks searched without an embedding now also give a popup note, `N of M chunks in the index are not embedded yet (matched by keyword only)`, through the same note as "catching up". Before, a click in the first seconds of a new tab said "8 excerpts from elsewhere in the chat" with nothing to qualify it unless debug was on: the half of B8 that is harder to see.
- **M1, fixed (`generation.ts`):** the purge reads the rows first, then the locks. A load takes its lock before it writes, so any row found belongs to a lock already taken. It also skips the lock query when no other load of the chat has rows (fewer back/forward-cache evictions).
- **M2, fixed (`pageLoadLock.ts`):** a load still waiting for its lock (`pending`) counts as open; a grant that times out or is refused logs a `console.warn`.
- **M3, fixed (`indexer.ts`):** a requested index pass starts at once (or right after the one running), instead of restarting the 800 ms debounce that a streaming answer keeps resetting. The WARNING now says "an index pass was started".
- **M4, fixed (`gather.ts`):** the page check compares each indexed message's text hash (the indexer's own change key, `getMessageText`) with the record's. A mismatch is a WARNING `N of M messages on the page changed since they were indexed (ids)`, the popup note `… indexed in an older version`, and a pass. Mutation-checked through the real Gemini app adapter and indexer: making every message count as changed fails 4 end-to-end cases, so the hashes really agree on a normal chat and the check is silent there.
- **M5, comments corrected:** the footer and the full-chat prompt come from the snapshot; retrieval's search reads the index again after the query embedding, so it sees at least what the footer counts (the safe direction). Not restructured.
- **M6, fixed:** a chat is marked as purged only after a successful lock query.
- **M7, comment fixed (`namespace.ts`):** it still said other loads' rows "can only be stale".
- **M8, recorded:** Known limitations in CLAUDE.md.
- **Nit (`explainButton.ts`), comment fixed:** capture on `window` runs before every page listener except a window-capture one the page registered first.

New live lines: B8a (both contexts), B8f, B8g.

### Live re-test of B8 (2026-12-05), and what was done

**Passed:** B8a, B8b (the main point: tab 2 no longer deletes tab 1's index), B8d, and B10a on the Gemini app. **Four items raised:**

**1. "The keyword fallback doesn't run": it does; the description was wrong.** Twice the report said "query embedding unavailable (timed out after 8 s) — keyword search only", then "excerpts 0 of max 8", and the popup said "Retrieval unavailable, nearby messages only". Traced through `prepareExplainPrompt` and `hybridSearch`: with no query vector BM25 still runs and its list is fused alone. An end-to-end test (`geminiAppPrompt.test.ts`, real adapter, indexer and assembler, query embedding failing) finds the defining answer by keyword. So 0 excerpts meant 0 keyword matches *outside the messages already sent whole* (most likely; not proven for those two clicks, which were not logged in this detail). The fault was the recurring one in a milder form: the popup claimed retrieval did not run when half of it had. Now `PromptReport.search` records what the search did, read from the ranking itself, and both places describe it:
- console: `search: N chunks searched (E embedded); by meaning: X matches | not run (no query embedding); by keyword (terms): K matches`;
- popup, keyword-only: excerpts get "(keyword search only)"; with none, it says which of: no keyword matches elsewhere, no searchable words in the highlight, or no match that fit.

**2a. Queries jump the queue (`src/rag/embedQueue.ts`, pure, 4 tests).** The offscreen document runs one model call at a time. An indexing request is cut into slices of `EMBED_INDEX_SLICE` = 2 texts, and a waiting query always goes next, so a query waits for at most one slice whatever the backlog, from any number of tabs (the queue is shared, because every tab's embeddings go through the one offscreen document). Every embed call names its priority: Explain's and the console helpers' query is `'query'`, the indexer's is `'index'`.

**2b. Embeddings are reused across page loads and tabs (`vectorCache` store, IndexedDB version 3; `src/rag/vectorCache.ts`).** Key: model id, `EMBEDDING_VERSION` and the full SHA-256 of the exact text sent to the model (for a tiny chunk that includes its neighbours' text, so the same chunk with different neighbours is embedded again; tested). Before embedding a batch the indexer looks every input up in one read, writes the hits as ordinary `done` rows, and sends only the misses to the model; new vectors go into the cache.
- **Fits the per-page-load rows:** the cache only supplies vectors. Each load still writes its own embedding row, under its own chunk id, carrying its own chunk's `textHash`. Nothing is shared between loads' rows, so the B8 purge and the generation wipe are unchanged.
- **Fits F4:** `rankChunks` still compares the row's `chunkTextHash` with the chunk's. A cache hit is keyed by the full text, so the vector belongs to that text; the row's hash is the chunk's own (tested).
- **Why a full SHA-256, not `hashText`'s 16 characters:** a collision here would hand one text another text's vector silently, across every chat of the site.
- Entries unused for 30 days are removed (checked once per page load); a hit refreshes its date at most once a day. A failed cache read or write only logs a warning: embedding goes on as before.
- `__glossEmbedStats()` also prints this tab's counts: chunks embedded by the model vs reused from the cache.

**2c. Throughput, measured.** `__glossEmbedBench(count, batchSizes, words)` in the offscreen console runs the real model on synthetic text (a fixed vocabulary, no chat text). Run here through the built bundle on localhost (branded Chrome 158 can't load an unpacked extension from the command line), on a 16-core machine, model already downloaded:

| setup | 150-word texts (texts/s, batch 1 / 2 / 4 / 8) | 400-word texts (texts/s, batch 1 / 2 / 4 / 8) |
|---|---|---|
| single-threaded WASM (what the extension runs today) | about 10 at every batch size | 2.1 / 2.6 / 1.5 / 1.15 |
| multi-threaded WASM (cross-origin isolated page) | 12.0 / 13.6 / 14.6 / 13.8 | 4.4 / 3.6 / 4.4 / 4.5 |

- **Long chunks dominate.** Cost grows faster than length (attention, and the tokenizer truncates at 512 tokens, not the 256 the model was trained at). The live figure, roughly 1.8 chunks/s, matches the 400-word row: code-heavy chunks run long.
- **Batching barely helps** on one thread: pairs are slightly faster for long texts, and 4 or 8 at once are slower (the cost per text grows with the batch). Hence slices of 2: the best of the measured sizes, and a short wait for a query.
- **What would speed it up, none built (each needs a decision):**
  1. **Truncate model input to 256 tokens**, the length MiniLM was trained at. Likely the biggest single gain for long chunks (roughly half the tokens, and attention cost grows faster than that), but it changes every vector, so it needs an `EMBEDDING_VERSION` bump (a full re-embed), and the tail of a long chunk would no longer count for meaning (BM25 still sees it). A retrieval-quality question for v6.
  2. **Multi-threaded WASM** (above: about 1.4x for short texts, about 2x for long). Needs the offscreen document cross-origin isolated, through the manifest's `cross_origin_embedder_policy` / `cross_origin_opener_policy`. Not tried inside the extension: whether the offscreen document then still loads the model and ORT files is unverified.
  3. **Hidden tabs (hypothesis, unverified):** the indexer yields with `setTimeout(0)` between batches, and Chrome throttles timers in background tabs to about once a second, so a tab indexing in the background may be slower than the model is. `__glossEmbedStats()`' `index` texts/s (model time only) against the chunks embedded per minute of wall time would show it.
- The ~75 s for 132 of 269 chunks in the re-test is consistent with the model alone, without throttling: about 1.8 long chunks a second.

**2d. The popup says when search is still warming up.** Above 30% of the searched chunks with no embedding (`WARMING_UP_SHARE`, a guess), the popup says "search is still warming up (N of M chunks not embedded yet), some matches may be missed". Below it, only the console WARNING: one new answer not embedded yet is normal after every message. This replaces the I1 note, which fired on any gap.

**3. The page-load lock comes before any write: confirmed by reading.** Every write and the purge go through the generation gate, which awaits `holdPageLoadLock` first; the adapters return no messages until they have a generation, so no write can start earlier. The ~2 s seen live was the first index pass (after the chat rendered and the 800 ms debounce), not a gap. The lock is now also requested when the indexer starts (`initIndexer`, through `SiteAdapter.pageLoadToken`), so it is held from page load whether or not a pass has run.

**4. `__glossLoads()` added** for B8c (read-only, never purges): one row per page load of the current chat with its lock state, message, chunk and embedding counts.

**Not done:** truncation, threads and the throttling check above; persisting the index itself across reloads (the Gemini app's durable ids allow it; a later version).

### ChatGPT layout change: web citation pills (2026-12-05), found in the B8 re-test

ChatGPT's answers now sit inside new wrappers (`[data-chatgpt-assistant-response][data-final-response]` > `[data-response-body]`, a `[data-dil-response]` renderer). The adapter's anchors still match (live probe, counts only: 2 turns, 2 questions, 2 answers, the answer inside both new wrappers, "You said:" not read), so questions, nearby messages and excerpts were right. But a web citation's source pill ("… appears. <source>+1") was read as part of the sentence: ChatGPT does not mark it `[data-markdown-copy="exclude"]`.

- **Rule (`chatgptBlocks.ts`, `isCitation`):** a `[data-d-component="popover-trigger"]` that contains a `[data-pill]` is dropped whole, in every reading path (blocks, the paragraph around a highlight, the change-detection text). Both parts are required: a `[data-pill]` alone is answer content in `chatgpt-conversation.html` (the "Step 1 … Digit = 1" cards), and a popover trigger alone could be a hover card on a word of the sentence.
- **Tests:** a DOM copying the live probe's path, tag for tag; the sentence kept on both sides; the old fixture's three pills still read. Mutation-checked: a pill-only rule fails 3 tests, including the existing "loses no prose" accounting.
- **Fixture captured 2026-12-08:** `fixtures/chatgpt-citations.html`, a throwaway chat ("What's the boiling point of water at 2000 m altitude? Cite a source."), saved by download (LF, byte for byte). Privacy scan: no emails, tokens or signed URLs; the only links are the cited page and Google's favicon service for the pill's domain; ids are the throwaway chat's.
- **What it showed:** one pill (a popover trigger with `role=button` holding a `[data-pill]`) and one plain link that is **also** a popover trigger (`role=presentation`, no pill) and part of the sentence ("…this independent source: <title>."). So a rule on the popover trigger alone would have deleted real answer text; the pill is what tells them apart. The "You said:" / "ChatGPT said:" labels sit outside both the question bubble and the answer.
- **Fixture tests (`chatgpt.test.ts`, through the real adapter):** one question and one answer through the existing anchors, the answer inside `[data-chatgpt-assistant-response]` > `[data-response-body]`; the question without its label; the pill gone and the sentence and the plain link kept, in the message content, the change-detection text and the paragraph around a highlight; an accounting check that the only words of the answer left out are the pill's. Mutation-checked against both wrong rules: no exclusion fails 3 tests, "every popover trigger" fails 2.
- **Old fixtures compared with it (anchors and nesting counted per file):**
  - `chatgpt-conversation.html`: the same inside the answer anchor (answer > `[data-dil-message-id]` renderer > `data-d-component` blocks); the new capture only adds wrappers outside it. **Keep:** it is the only full-chat fixture with code, formulas, tables and the "Digit = 1" pills.
  - `chatgpt-other-answer.html` (blocks directly under the answer, no renderer): not in the new capture, but one new chat cannot show that older chats are no longer served this way (B5 found it on an older chat). **Keep.**
  - `chatgpt-message.html`, `chatgpt-code-message.html`, `chatgpt-long-code.html`, `chatgpt-user-message.html`: fragments, used for KaTeX, the code shapes, the `.cm-gap` windowing and user line breaks. The new capture has none of these, so nothing shows them obsolete. **Keep.**
  - **Not verified in the new layout:** code blocks, formulas and tables. A throwaway capture with all three would settle it, and is the only evidence on which an old fixture could be retired.
- **Verified against the new DOM (live probe, then the fixture):** the turn, question, answer, turn-state, conversation-root and chat-id anchors match, and the question has no "You said:" label. **Not verified:** code blocks, formulas, tables and `[data-markdown-copy="exclude"]` parts in the new layout (the probed chat has none of them that were checked).

### ChatGPT: the interactive widget and brand-new chats (2026-12-08), found in the B2 re-test

B2 and B2a passed live: the citation pill is gone, the sentence and the plain link are kept, and code, formulas and tables read correctly in the new layout. New fixture `fixtures/chatgpt-code-math-table.html` (throwaway chat "Write Quadratic Roots Function"; privacy scan clean: only the SVG/MathML namespaces as links, three ids of the throwaway chat, no style tags). It now also covers code, formulas and tables in the new layout, which the citations section listed as not verified.

**1a, reader-wide: text inside `style`, `script`, `noscript` and `template` is never read, on all three sites** (`src/sites/nonText.ts`, a test per site; committed 72a965c).

**1b, the widget.** Probed in the fixture, not guessed:
- The container is `[data-client-defined-widget="learning_block"]`, a direct child of the answer's renderer, between "The roots are calculated using the quadratic formula:" and "Where:". Inside: `[data-learning-block][data-conversation-learning-type=QUADRATIC_FORMULA]`.
- **The anchor is the attribute's VALUE, not the attribute.** In the same answer every code block is wrapped in `[data-client-defined-widget="code_block"]`. A rule on the attribute alone turned all three code blocks into the widget marker; the accounting test caught it.
- **The quadratic formula is not before the widget: it is the widget's first row.** Dropping the whole widget would have dropped it. So it is read, once, as display math. Not read: the caption lines (`[data-learning-block-caption-line]`: "Positive discriminant: 2 real roots", `b^2-4ac=1>0`, `x_1=1, x_2=2`, which are values for the current slider positions and would re-index the message on every drag), the sliders (`[data-input-selector-group]`, labels a, b, c), the chart (a canvas) and the Share and "Give feedback" buttons.
- A highlight in the widget's formula is explained, with the formula as its paragraph. A highlight anywhere else in the widget is refused with a reason ("part of an interactive widget … isn't read").
- Other widget kinds (none seen) are read as ordinary content, as before, rather than dropped unseen. Only one learning type has been captured. Another one whose live parts carry other attributes would have those formulas read: a re-index when they change, never another chat's text.
- **Tests (`chatgpt.test.ts`, through the real adapter):**
  - no live widget text;
  - the code blocks still read;
  - the order "sentence, formula, marker, Where:", with the formulas outside the widget untouched;
  - accounting: no word outside the widget is lost;
  - the formula highlight explains;
  - the live part is refused.
- **Mutation-checked:** the live-part filter removed (1 fails); the widget rule removed (3 fail); the refusal removed (1 fails).

**1c, the marker.** Our convention is mixed. ChatGPT puts a constant paragraph where answer content was not read (`PARTIAL_CODE_PLACEHOLDER`); the Gemini app drops page chrome silently and explains a refusal in the popup. A widget is answer content, so it gets a constant marker, `WIDGET_PLACEHOLDER` = "[an interactive widget is here; its controls and live values were not read]". It is general, not "[interactive graph]": the attribute names a kind of widget, not a graph. It is constant, so the message's hash never depends on the widget's state.

**2, a brand-new chat refused Explain until a reload.** The user's probe, then the fixture `fixtures/chatgpt-new-chat.html` (saved before any reload):
- every id in the conversation tree, the composer and its wrapper is `local-chatgpt:<uuid>`;
- only the sidebar has the real id;
- nothing ties the two together until a reload.

So the guard (every marker in the tree must equal the URL's id) refused, and "try again in a moment" could never succeed.

- **The proposed binding rule (temporary to real, gated on the sidebar) was evaluated and not built.** Its conditions:
  - (a) the temporary id first appeared while the URL had no chat id;
  - (b) the temporary id is unchanged since;
  - (c) the URL then changed directly to `/c/<id>`;
  - (d) a sidebar entry for `<id>` appeared only after (a).

  Cases it cannot rule out:
  1. **A lazily loaded sidebar.** The history list loads in pages as it is scrolled. An older chat Y scrolled into the list after (a) "appears after (a)", so a click on it during the race satisfies (c) and (d), and the new chat would be filed under Y. If this page load already holds rows for Y, those would then be retrieved for the new chat's highlights.
  2. **A sidebar that is not rendered.** When it is collapsed, or on a narrow window (where it becomes a drawer, likely unmounted when closed; not probed), (d) cannot be evaluated at all.
  3. **A sidebar still loading at (a)**, after a fresh page load, so every entry "appears after (a)".
  4. **Entries that appear for other reasons:** a chat created in another tab or device, a rename or move that re-mounts an entry, a project's section expanding.
  5. **Chats inside a project, or opened from search,** whose entries may sit in a different list, or none.
  6. **Timing:** (a) and (d) compare when things were first seen, so they depend on our observer having been running and on the order React mounts things. Neither is under our control.

  The sidebar is not a reliable enough signal for a rule whose failure is one chat's text in another chat's index.
- **Built instead: the tree names itself.** When no tree on the page is the URL's chat, a tree whose markers are all one and the same `local-chatgpt:<uuid>` is read as the chat `local-<uuid>`, whatever the URL says. Its rows (`local-<uuid>~<load>`) and its numbering are its own. No link to the real id is needed, because ChatGPT's index lasts one page load anyway, and a reload shows the real id.
- **Why this cannot put one chat's text into another's prompt:**
  - its rows are filed under its own temporary id, never under the URL's, so the race (a sidebar click to Y while the new chat is still on screen) reads the new chat as itself, and Y's tree as Y once it arrives: two namespaces;
  - a temporary id is made by the page for one new chat and names no other;
  - a tree mixing a temporary id with any other is never read (it is what a tree being replaced looks like), and neither are two trees with temporary ids;
  - a prompt is built from the one chosen tree and the rows filed under that tree's id; the generation string carries that id, so a switch mid-click is caught by the existing `generationIsCurrent` check.
- **Order of choice:**
  1. a tree that is the URL's chat;
  2. else the single tree with no markers, read as the URL's chat (as before);
  3. else the single self-named tree.

  It works before the URL has an id too.
- **When it refuses** (a mixed tree, or two temporary trees), the popup says "This is a brand-new chat that ChatGPT hasn't finished setting up on this page. Reload the page once to explain it.", not "try again in a moment".
- **Clean-up:** no later load ever opens a temporary id again, so the usual purge (earlier loads of the same chat) would never remove its rows. `purgePrefix` (`rag/namespace.ts`) widens the purge scope to every `local-` chat for a load that uses one. Only rows of closed loads are removed (their Web Lock is gone), as before. Rows of a brand-new chat stay until a later load explains in another brand-new chat: unused, only space.
- **Tests:**
  - the fixture is read under its temporary id with the real id in the URL, and with no id in the URL;
  - the race: the URL is another chat, the new chat is never filed under it, and that chat's tree is read as itself once it arrives;
  - two temporary ids keep separate numberings;
  - a mixed tree and two temporary trees are refused with the reload sentence;
  - a temporary id outside every tree names nothing;
  - after a reload the chat is read under its real id;
  - purge scope and token (`namespace.test.ts`);
  - closed loads' brand-new-chat rows are removed, open ones and other chats' are kept (`generation.test.ts`).
- **Mutation-checked:**
  - filing the self-named tree under the URL's id (2 fail);
  - accepting mixed trees (1 fails);
  - no `local-` purge scope (2 fail).
- **Unknown, needs B2e:** whether ChatGPT gives later turns of a new chat the real id before a reload. If it does, the tree mixes ids and is refused with the reload sentence, so a follow-up in a new chat would need one reload. That is safe, but worse than wanted. A capture of that state would show whether a narrower rule is possible.

### B2b–B2g passed (2026-12-12); two small findings, fixed

B2b–B2g passed live:
- the widget's formula is kept, with the marker;
- its live part is refused;
- a slider drag changes nothing;
- a brand-new chat explains at once;
- a follow-up in a new chat keeps the temporary id and explains without a reload;
- the switch race gave only the new chat's content;
- after a reload the chat explains under its real id.

**1. A formula highlight was sent as glyphs.**
- **What happened:** a selection inside a rendered formula sent the browser's selection text, e.g. "x= \n2a\n−b± \nb \n2\n −4ac", while the paragraph had the TeX.
- **The rule:** when all of a selection's non-whitespace text lies in ONE formula (inside it, or covering it exactly with only spaces around it), the highlight is that formula's source, written exactly as the site's reader writes it in the message text. Anything else (a word outside it, two formulas) keeps the selection's own text.
- **Where it lives:**
  - `src/sites/formulaSelection.ts`, pure: it walks the selection's boundaries, given as a browser Range gives them;
  - the optional adapter hook `getFormulaHighlight`;
  - `readRawFocal`, which applies it to clicks and to `__glossPrompt()`.

  Because the highlight is the message's own text, it is now found in the paragraph, so the message window is centred on it.
- **ChatGPT:** both display and inline formulas are wrapped in `[data-d-component=math]` (a `<div>` for display, a `<span>` inline). The first version took every wrapper as display, and the fixture test caught it. The rule now mirrors the reader: `$$` only when the wrapper is read as a block, and for a widget's formula.
- **The Gemini app:** `[data-math]`, `$$` for `.math-block`.
- **claude.ai: not built.** No claude.ai fixture has a formula, so its formula element is unknown, and selectors are never guessed. New live line B1f asks for a capture.
- **Tests:**
  - the pure walk (inside, exact cover by text and by element boundaries, a word outside, two formulas, plain text, a stand-in without boundaries);
  - on the real fixtures through each adapter (ChatGPT: widget formula, display, inline found in its paragraph, formula plus words; the Gemini app: inline found in its paragraph, math block, formula plus words);
  - `readRawFocal` uses the hook.

  Mutation-checked: allowing words outside a formula fails 3 tests; ignoring the hook fails 1.

**2. ChatGPT list numbers were lost**, and so were claude.ai's and the Gemini app's. A browser draws list numbers with CSS, so no reader saw them.
- **The fix:** `src/sites/listMarkers.ts` gives each `<li>` its marker as the browser numbers it: `<ol>` start, an item's own `value`, and `reversed`; `-` for `<ul>`. Nested items (ChatGPT, the Gemini app) are indented two spaces per level. All three readers use it. Table rows, which the readers also emit as list items, never get a marker.
- **On claude.ai a nested list stays inside its parent item's text,** as before (the reader keeps only the outer `<li>`), so only top-level items there carry a marker.
- **`CHUNKER_VERSION` 1 → 2.** The indexer's change key is the flat page text, which the numbers don't change. Without the bump, claude.ai's stored chunks (its index outlives a page load) would keep the old text. Unchanged chunk texts keep their embeddings (status per chunk text hash, and the vector cache).
- **Tests on fixtures:**
  - ChatGPT: `chatgpt-conversation.html`'s 5-item `<ol>`, its `-` and nested `  -` items; the widget fixture's "Where:" list, its table rows unmarked;
  - the Gemini app: `gemini-app-math.html`'s `<ol start="1">` and 6 nested items;
  - claude.ai: `claude-message.html`'s 17-item `<ol>`, in the blocks and the message text;
  - hand-built `start="3"` on each site;
  - the helper (start, value, reversed, stray children, a list-less `<li>`, nesting).
- **Old tests that pinned unmarked list text were updated to the new text**, and the claude.ai golden snapshot was regenerated: the only claude.ai change is the marker call.

### B4, B6, B10a, B15–B17 passed (2026-12-12); three findings on the Gemini app, fixed

Passed live:
- B4 and B6 (31 turns, 62 messages, 278/278 embedded, correct chat-start wording);
- B10a on claude.ai;
- B15–B17 in a throwaway chat. During B17 the index showed 6 messages while the new answer was being written; after it finished, only the new story was sent.

Fixture `fixtures/gemini-app-image-gen.html`: 4 turns, the second one an image the Gemini app generated. Privacy-scanned: no emails, account names or account links. The session-local `blob:` image URL is replaced with a `placeholder.invalid` URL; the public gstatic thumbnails stay, as in the earlier fixtures.

**1. The image turn was read three different ways (18:57 hint text, 18:58 an empty `<message>`, later absent).**
- **What the fixture shows:**
  - the image is a `generated-image` component holding `single-image` (image, Edit button, overflow menu);
  - beside it is an empty `elicitations` element.

  In the saved state the turn read as **zero blocks**, because the existing "inserted image" exclusion covers `single-image`. That is the empty `<message>`, and with no chunks it was also absent from full-chat prompts.
- **The hint text ("You can also: / Create a reusable style…", "Editing is now more precise…") is not in the fixture.** It was on the page for a moment only. Where it sat is therefore inferred, not seen:
  - `elicitations` is the only element beside the image that the reader did not know;
  - the reader reads text inside an unknown element, and such text is exactly what a debug "unfamiliar" entry reports.

  A test fills that slot with hint-like text: before the fix it was read as two paragraphs (the 18:57 prompt reproduced), after it nothing.
- **Fix:**
  - **`generated-image` is one named exclusion with a constant placeholder,** `[the Gemini app generated an image here]` (`GENERATED_IMAGE_PLACEHOLDER`). "Gemini app", not a bare "Gemini": the site made it, not our LLM, and the naming guard requires it. The placeholder stands in wherever the component was, so later turns that refer to the image make sense. It is constant, so nothing inside the component (buttons, hints, alt text) can change the message's text or hash. A highlight in it gets the image reason.
  - **`elicitations`** is a named exclusion (empty in the fixture).
  - **Exclusions can now carry a `placeholder`;** the reader writes it in place of the part.
  - Alt text (the image's generated description) is deliberately not read: it is not on screen, and it would make the turn's text depend on a prompt the user never saw.
- **Never an empty `<message>`:** `finalizeFocal` leaves out a nearby message with no readable text, records it in `emptyRecent`, and the report warns: "nearby message N was not sent: message N has no readable text …". `buildSections` filters empty recent messages too, as a second guard. The question already had this guard (v5).

**2. "rows with no recognized role/id (never indexed): Array(1)".** Chrome folds an array argument, so the entry (most likely `turn …: unfamiliar elicitations`) was never seen.
- **The log now prints one entry per line,** under a truer label: "rows or parts not fully read (structure only, never text)" (`unreadRowsLog`, `src/sites/structure.ts`).
- **Each entry gives the element's tag and attribute names, never values** (`elementShape`), on all three sites. On the Gemini app an odd part also gives its path (tags and first classes) inside the turn.
- **Small fix on the way:** the path's first class came from `classList[0]`, which linkedom does not support. It now comes from the attribute (`firstClass`), with the same result in Chrome.

**3. "No turn has a response-footer element any more."** Nothing changed:
- the finish signal is, and always was, the **`complete` class on `<div class="response-footer …">`**;
- every finished turn in all 13 fixtures has it, the streaming fixture has none, and no fixture has ever had a `<response-footer>` element;
- a check by tag (`querySelector('response-footer')`) finds nothing on any of them.

It is a deliberate rule (decision 10), not a fallback: a turn without that footer is refused as "still being written", and nothing is read on a guess.
- **New tests:**
  - the image-gen fixture has 4 `div.response-footer.complete` and 0 `<response-footer>`, and all 8 messages are placed;
  - a finished-looking turn with no footer element is refused with "still being written" (`isStreaming` true);
  - removing one real footer from the fixture cuts the window there, and putting it back restores it;
  - a streaming turn (pending, footer not complete) is refused while the turns above it are read.

**Tests:** 778 pass. Mutation-checked:

| Mutation | Tests failing |
|---|---|
| no placeholder | 3 |
| `elicitations` not excluded | 2 |
| no render guard | 1 |
| no `finalizeFocal` rule | 1 |
| a footer-less turn counted as finished | 2 |
| no shape in the debug row | 1 |

### claude.ai math (2026-12-12), found by live check B2h/B1f

Also passed live:
- B2h on the Gemini app and ChatGPT;
- B2i on all three sites.

Low-priority finding, **not done**: a mixed selection (a formula plus a word) sends the raw selection text, which includes the formula's MathML as well as its glyphs ("𝑎 , 𝑏 , a,b, and"). The request: replace each fully covered formula with its TeX.

**The bug (failure-mode item 8 in CLAUDE.md).** The live prompt on claude.ai read:
- each inline formula three times ("a2+b2=c2a^2 + b^2 = c^2a2+b2=c2");
- single letters as "aaa", operators as "+++" and "−-−";
- and had **no display equation at all**.

A well-formed prompt with the wrong content: no claude.ai fixture had ever had math.

**Fixture** `fixtures/claude-math.html`: throwaway chat "Formula and list formatting demo", 2 rows. Privacy-scanned: no emails, URLs, names or account data; the path is already `/chat/<id>`.

**What the fixture shows:**
- **The math is KaTeX.** Each formula is a `.katex` holding the MathML (`.katex-mathml`, with the TeX source in `annotation[encoding="application/x-tex"]`) and the rendered glyphs (`.katex-html`): the formula three times over.
- **Display math is a `span.katex-display` placed directly in the answer's block container,** beside the `<p>` and `<ol>`.

**Cause:** the claude.ai reader takes `p, li, h1–h6, blockquote, pre` and each one's whole `textContent`.
- Inline formulas, inside a `<p>` or `<li>`, came out three times.
- The display span is in none of those tags, so no block held it and it was lost without a trace.
- `getMessageContent` only falls back to the flat text when a message has no blocks at all, so nothing noticed.

**Fix (`src/sites/claude.ts`):**
- **Each formula is read once, from its TeX source** (whitespace collapsed): `$…$`, or `$$…$$` inside `.katex-display`, the same form as the ChatGPT and Gemini app readers.
- **`.katex-display` is a block of its own** (a paragraph), in document order.
- **Display math inside a paragraph or list item (not seen) belongs to that block,** and the paragraph around a highlight there is that block.
- **A formula with no TeX annotation (not seen) is read once, as its rendered glyphs,** never with the MathML.
- **The formula highlight (B2h) is now on claude.ai too:** `getFormulaHighlight`, the same `formulaSelected` rule, the source written as the reader writes it.

**`CHUNKER_VERSION` 2 → 3:** claude.ai's stored chunks of messages with math held the wrong text, and the indexer's change key (the flat page text) does not change. The claude.ai golden snapshot was **not** regenerated: its fixtures contain no math, and it did not change.

**Tests:** `src/sites/claudeMath.test.ts`, 15 tests:
- inline once;
- the display block in order;
- single letters and operators;
- the paragraph around a highlight;
- display math nested in a paragraph;
- a formula without its annotation;
- "no words lost" on every claude.ai fixture with transcript rows (short-chat, long-chat-with-code, conversation-2026-12, math): every word inside a block or a display formula, formulas written as TeX, reaches the reader's output;
- the only text outside every block in those fixtures is code-block chrome (language label, Copy), which v5 leaves out on purpose;
- the formula highlight (inline, display, formula plus a word, plain text).

`claude-message.html` is a bare reply with no row, so the adapter cannot read it as a message, and it is not in the "no words lost" list.

793 tests pass. Mutation-checked:

| Mutation | Tests failing |
|---|---|
| display math not a block | 3 |
| formulas not rewritten | 8 |
| always `$` | 5 |
| no highlight hook | 2 |
| no nested-display rule | 1 |
| fallback reading the MathML too | 1 |

### T6 complete; v11 closed (2026-12-12)

The user's live checklist passed: all of Part A and B1–B17, including every added line (B1f–B1h, B2a–B2i, B8a–B8k, B10a, B17a/b/d).

**B7:** an edit of a text prompt (cats → owls) dropped the later turns, and no old text leaked. An edit of an image prompt was reverted by the Gemini app itself, and the extension recovered cleanly.

**Not run or not confirmed:**
- **B14** skipped (no second account): Gem chats and `/u/N/` chats are untested.
- **B18** was not needed, because B15 passed.
- **B17c could not be confirmed:** the editing hints did not appear on a new image, so the `elicitations` exclusion stays an untested but harmless inference (recorded in CLAUDE.md's Known limitations).

**Before the merge:**
- every fixture added in v11 (18) was privacy-scanned again;
- the full suite, typecheck and build were run.

v11 merged into `main`. The v12 backlog is collected in CLAUDE.md ("v12: Popup UI improvements").
