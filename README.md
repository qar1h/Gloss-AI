<div align="center">

<img src="public/icon/gloss.svg" alt="Gloss-AI logo" width="96" height="96">

# Gloss-AI

**Highlight anything in an AI chat. Understand it without losing your place.**

A Chrome extension that explains any part of an AI's answer in plain language, in a small popup right next to the text. It uses your whole conversation as context, and it never touches your chat.

![Works on claude.ai](https://img.shields.io/badge/works%20on-claude.ai-1b1c1e)
![Works on ChatGPT](https://img.shields.io/badge/works%20on-ChatGPT-1b1c1e)
![Works on Gemini](https://img.shields.io/badge/works%20on-Gemini-1b1c1e)
![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4b4f56)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-4b4f56)
![Tests](https://img.shields.io/badge/tests-2120%20passing-4b4f56)
![Cost](https://img.shields.io/badge/cost-%240%20(Gemini%20free%20tier)-4b4f56)

<img src="docs/images/demo.gif" alt="Highlight 'Long Count' in a Gemini answer, click Explain, get a plain-language explanation, simplify it, and ask a follow-up, all in a popup" width="760">

</div>

---

## The problem

AI chats are brilliant at giving long, dense answers. Reading them is where it gets hard.

- **The jargon wall.** One answer can contain five terms you've never seen. You understand the gist, but one word, one formula or one sentence leaves you stuck.
- **Asking buries the answer.** You type "what does X mean?" into the chat. The reply lands at the bottom, the answer you were reading scrolls away, and you lose your train of thought scrolling back up.
- **Side questions pollute the conversation.** Every "quick question" becomes part of the chat history. A long thread fills up with detours, and the AI reads all of them when it writes its next answer.
- **A new tab loses the context.** Copy the term into a fresh chat or a search engine and the explanation comes back generic. It doesn't know which "Long Count", which "lateral erosion" or which "Transport & Environment" your chat was talking about.
- **Still too technical.** Sometimes the explanation needs explaining too.

## How Gloss-AI fixes it

| Without Gloss-AI | With Gloss-AI |
|---|---|
| Copy the term, ask in the chat, scroll back to where you were | Highlight it and click **Explain** |
| The answer you were reading scrolls away | The popup opens right next to the text you highlighted |
| Side questions pile up in the chat history | Your chat is never changed: nothing is typed or sent there |
| A new chat gives a generic definition | The explanation is built from **your conversation** |
| Still too technical? Ask again and wait | Click **Simplify**, as many times as you need |
| More questions mean more scrolling | Ask follow-ups inside the popup |

### What you get

- **Plain-language explanations, streamed in.** Highlight a word, a sentence, a formula or a whole paragraph. The explanation appears as it is written.
- **Context-aware, not a dictionary.** Gloss-AI reads the conversation on the page, finds the parts related to your highlight, and sends them along. Short chats are sent whole.
- **Simplify, then simplify again.** Each click rewrites the explanation one level simpler, with the same context ("simpler", "even simpler", "simplest").
- **Follow-up questions in the popup.** Keep asking about the explanation without leaving the popup or touching your chat.
- **Your chat stays untouched.** Gloss-AI only reads the text on the page. It never types into the chat, never sends messages, and never uses the chat site's account or private APIs.
- **Works where you already are.** claude.ai, ChatGPT and the Gemini app, in light and dark themes.
- **A popup that stays out of the way.** It follows the highlight when you scroll, can be dragged anywhere, resized (it remembers your size), and closed with Escape.
- **Honest about what it saw.** The popup's footer says what context it used ("Whole chat · 4 messages indexed"), and the ⓘ button shows the full details.
- **Friendly errors.** A bad key, a rate limit, no internet or a busy server each get one plain sentence and a way forward, not raw JSON.

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/images/explain-button-light.png" alt="The Explain button next to a highlight on ChatGPT, beside ChatGPT's own Ask ChatGPT chip"><br><b>Highlight, then Explain.</b> The button sits beside the site's own selection chip, not on top of it.</td>
<td width="50%"><img src="docs/images/claude-ai.png" alt="Gloss-AI popup on claude.ai explaining 'Transport & Environment' in a news summary"><br><b>claude.ai.</b> "Transport & Environment" explained using what the chat said about it.</td>
</tr>
<tr>
<td><img src="docs/images/chatgpt-light.png" alt="Gloss-AI popup on ChatGPT in light theme explaining 'lateral erosion'"><br><b>ChatGPT, light theme.</b> The popup follows the site's look automatically.</td>
<td><img src="docs/images/gemini-dark.png" alt="Gloss-AI popup on the Gemini app in dark theme explaining 'five-thousand-year struggle'"><br><b>Gemini app, dark theme.</b> The explanation draws on the rest of the answer.</td>
</tr>
<tr>
<td><img src="docs/images/simplify.png" alt="The popup after two clicks on Simplify, showing an 'even simpler' badge and a cookie analogy"><br><b>Simplify.</b> Two clicks later: "Imagine you are trying to bake cookies, but your measuring cups keep changing size…"</td>
<td><img src="docs/images/follow-up.png" alt="A follow-up question and its answer inside the popup"><br><b>Follow-ups.</b> Ask "why?" without leaving the popup.</td>
</tr>
<tr>
<td><img src="docs/images/friendly-error.png" alt="A friendly error message with a Try again button"><br><b>Friendly errors.</b> One plain sentence and a <i>Try again</i> button.</td>
<td></td>
</tr>
</table>

## How it works

Gloss-AI is a small retrieval-augmented generation (RAG) system that runs in your browser.

```mermaid
flowchart LR
    A["You highlight text<br>and click Explain"] --> B["Site adapter<br>reads the visible chat"]
    B --> C["Chunker<br>(messages → small chunks)"]
    C --> D[("IndexedDB<br>chunks + vectors")]
    D --> E["Hybrid search<br>embeddings + BM25"]
    E --> F["Prompt builder<br>token budget"]
    F --> G["Gemini API<br>(streaming)"]
    G --> H["Popup<br>(Shadow DOM)"]
```

1. **Read the page.** One adapter per site (`src/sites/`) knows how claude.ai, ChatGPT and the Gemini app lay out their messages. It reads only the visible text, and leaves out things that aren't the answer: buttons, source chips, the model's "thinking", and code the model ran.
2. **Split and store.** The chat is split into chunks of up to about 180 words, along messages, paragraphs and headings, never through a code block or a formula. Chunks are stored in IndexedDB and re-indexed only when a message changes.
3. **Search two ways.** Each chunk is embedded locally with [`all-MiniLM-L6-v2`](https://huggingface.co/Xenova/all-MiniLM-L6-v2) through transformers.js, in an offscreen document so the page doesn't freeze. A hand-written BM25 keyword search runs alongside it. The two rankings are merged with reciprocal rank fusion, so both "meaning" matches and exact technical terms are found.
4. **Build the prompt.** The highlight, its paragraph, its message and the question that produced it are always included. Then the best-ranked chunks are added, in chat order and labelled by speaker, until a token budget is reached. If the whole chat fits under the budget, it is sent whole and search is skipped.
5. **Stream the answer.** The background service worker calls the Gemini API and streams the reply back. The popup renders it as sanitized markdown (`marked` + `DOMPurify`) inside a Shadow DOM, so the chat site's styles can't break it and it can't break the site.

## Install

Gloss-AI is loaded as an unpacked extension. It isn't on the Chrome Web Store.

**You need:**
- Desktop Chrome, Brave, Opera or Vivaldi
- [Node.js](https://nodejs.org/) (a current LTS version) and npm
- A free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). Leave billing off; the free tier is enough.

**Steps:**

```bash
git clone https://github.com/qar1h/Gloss-AI.git
cd Gloss-AI
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose the `.output/chrome-mv3` folder.
3. Click the Gloss-AI icon in the toolbar to open its settings, paste your Gemini API key, and save.
4. Open a chat on claude.ai, chatgpt.com or gemini.google.com, highlight some text in an answer, and click **Explain**.

The first explanation on a new browser takes a little longer: the embedding model (about 23 MB) is downloaded once from Hugging Face and then cached.

## Using it

| To… | Do this |
|---|---|
| Explain something | Highlight it, then click **Explain** (or press Enter or Space when the button has focus) |
| Make it simpler | Click **Simplify** (it works up to three levels) |
| Ask a follow-up | Click **Ask a follow-up**, or press `/` while the popup has focus |
| Move the popup | Drag the header, or use the arrow keys on the grip |
| Put it back next to the highlight | Double-click the header |
| Resize it | Drag the bottom-right corner (the size is remembered); double-click the corner to reset it |
| See exactly what context was used | Click the ⓘ in the footer |
| Close it | Press Escape, or click the × |

## Settings

Click the toolbar icon to open the settings page.

| Setting | Default | What it does |
|---|---|---|
| Gemini API key | (empty) | Your key from Google AI Studio. Stored only in your browser. |
| Model id | `gemini-3.5-flash-lite` | Any Gemini model your key can use. |
| Popup theme | Auto | Auto matches the site; or force Light or Dark. |
| Max excerpts per explanation (k) | 8 | How many related chunks of the chat can be added. |
| Prompt budget | 6000 tokens (estimated) | The most context sent with one explanation. |
| Send the whole chat below | 6000 tokens (estimated) | Chats smaller than this are sent whole, with no search. |
| Nearby messages always included | 2 | The messages just before the one you highlighted. |
| Debug mode | Off | Logs the exact prompt sent, and its size, to the chat page's console. |

## Privacy and cost

- **Free to run.** It uses the Gemini API free tier with your own key. There is no server, no account, no analytics and no telemetry.
- **Your key stays with you.** It is stored in `chrome.storage.local` and never appears in the code or the repo.
- **Search happens on your machine.** Embeddings are computed in your browser, and the chat index lives in your browser's storage for each site.
- **What leaves your machine:** when you click Explain, the highlighted text and the chat context chosen for it go to Google's Gemini API, and nothing else. Google may use free-tier inputs to improve its models, so don't use Gloss-AI on chats you wouldn't want to send there.
- **No redaction.** Search can pick any part of the chat, including something sensitive you pasted much earlier, such as a key or a password. Turn on debug mode to see exactly what a click sends.
- **Read-only.** Gloss-AI reads the text on the page. It never writes into your chat or uses the chat site's session.

## Known limitations

- It only sees what's on the page: not the chat site's hidden instructions, its memory, the full contents of uploaded files, or older messages the site hasn't loaded yet. On very long chats, scroll through once so everything gets indexed.
- The explanation comes from a separate Gemini API call. It reads the conversation; it doesn't "remember" what the original model meant.
- Chat sites change their HTML often. Each site has its own adapter, so a redesign breaks only that site until its adapter is updated.
- Text inside a text box (such as a slider's value in ChatGPT's interactive widgets) can't be explained, because Chrome doesn't report it as a selection.
- The popup can sometimes cover the site's own message box when it opens below a highlight. Drag it out of the way.
- The Explain button can't be reached with the Tab key yet. It works with the mouse, and with Enter, Space and Escape once it has focus.
- Formulas inside the popup's own explanation are shown as TeX (for example `$a^2$`) rather than rendered.
- Desktop Chromium browsers only. No Firefox or Safari.

## Development

```bash
npm run dev       # development build with reload
npm test          # unit tests (Vitest)
npm run compile   # type check
npm run build     # production build in .output/chrome-mv3
```

```
src/
  sites/       one adapter per chat site; all site-specific selectors live here
  content/     selection, Explain button, popup UI (Shadow DOM)
  background/  service worker: calls the LLM and streams results back
  llm/         the Gemini API provider
  rag/         chunker, IndexedDB store, embedder, BM25, fusion
  context/     prompt assembly and token budget
  options/     settings page
fixtures/      real, scrubbed page captures used by the adapter tests
```

The site adapters are tested mainly against pages captured from the real sites, in `fixtures/`. The suite has 2120 tests.

## Roadmap

- **Evaluation (next).** Measure whether retrieval actually helps: recall@k and MRR for embedding-only, keyword-only and hybrid search, and a blind, shuffled comparison of answer quality across no context, the full chat, embedding-only and hybrid. The results will be published here, whichever way they come out.
- Keyboard access to the Explain button.
- Highlighting inside the popup's own answer to go one level deeper.
- A personal glossary of every term you've looked up.

## License

MIT. See [LICENSE](LICENSE).

---

<div align="center">

Built by [Parth Singh](https://github.com/qar1h).

</div>
