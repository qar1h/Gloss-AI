# CLAUDE.md — Gloss-AI

## What this project is

A Chrome extension for AI chat websites. The user highlights a word, sentence, or paragraph in an AI's answer. A small "Explain" button appears next to the highlight. Clicking it opens a small popup, right there on the page, with a simple explanation of the highlighted part. The explanation uses the rest of the conversation as context.

**The problem it solves:** asking a follow-up in the main chat buries the original answer. The user then has to scroll back up and loses their train of thought. With this extension, the main chat stays untouched.

**Goals:**
- A tool the user actually uses every day.
- A portfolio/resume project that shows real AI/ML work: RAG-based context selection plus a measured evaluation.

## Hard constraints (do not break these)

- **Zero cost.** Use only the Gemini API free tier, with a key from Google AI Studio and billing never enabled. Run embeddings locally in the browser. No paid services and no backend server.
- **Personal use only.** Load the extension unpacked in Chrome developer mode. No Chrome Web Store publishing, analytics, accounts, or telemetry.
- **The API key never goes in the code or the repo.** The user enters it on the extension's options page, and it is stored in `chrome.storage.local`.
- **Only read the chat page's visible text (the DOM).** Never send messages through the chat site's own session, and never call its private APIs.
- **Never commit real chat content to the repo.** Chunk dumps, IndexedDB exports, and similar debug output contain real conversation text, which can include secrets (API keys, tokens, credentials the user pasted into a chat). None of that may be committed to the public repo. Before v6's evaluation dataset (`eval/dataset.jsonl`) goes anywhere near GitHub, it must be scrubbed by hand of any such content.
  - **Three fixtures from real chats are accepted (reviewed 2026-12-24); do not flag them again.** `fixtures/claude-code-message.html` and `fixtures/long-chat-with-code.html` (a FastAPI app's code, from v1/v2) and `fixtures/chatgpt-other-answer.html` (a college lab write-up, from v8) predate the throwaway-chats rule. The review found no secrets, credentials, names or roll numbers in them, and they were already public on GitHub since `a67abe4` / `d122308` / `054c2f8`. Every fixture captured from now on comes from a throwaway chat.

## Tech stack

- **Extension:** Chrome Manifest V3, TypeScript (strict mode), built with WXT.
- **Popup UI:** rendered inside a Shadow DOM, so the host site's CSS cannot break it. Keep the UI code simple; React is optional.
- **Answer rendering:** markdown via `marked` + `DOMPurify`. Always sanitize model output before inserting it into the page.
- **LLM:** Gemini REST API (`streamGenerateContent` with SSE streaming), called from the background service worker.
  - Keep the model ID in one config constant. Default to a current free-tier Flash model.
  - Verify the free-tier model IDs in Google AI Studio before starting, because they change.
- **Embeddings (from v3):** transformers.js (`@huggingface/transformers`) with a small model, `all-MiniLM-L6-v2` or `bge-small-en-v1.5`.
  - Run it in a `chrome.offscreen` document. The extension's CSP will need `'wasm-unsafe-eval'`.
- **Storage (from v2):** IndexedDB for chunks and embedding vectors.
- **Keyword search (from v4):** our own small BM25 implementation, since it is part of the learning and resume value.
- **Testing (from v2):** `vitest` for pure-logic unit tests (the chunker). Playwright, used interactively against real and hand-built fixtures to verify DOM/selector logic in an actual browser before trusting it — not a checked-in test suite.

## Architecture

```
src/
  sites/          # One adapter per chat site. ALL site-specific DOM selectors live here and nowhere else.
    index.ts      # picks the adapter by hostname (registry.ts); everything outside sites/ goes through it
    claude.ts
    chatgpt.ts    # + chatgptBlocks.ts (message content) and turnSequence.ts (ChatGPT has no absolute message index)
  content/        # Content script: detect selection, show Explain button, render popup (Shadow DOM)
  background/     # Service worker: receives the finished prompt, calls the LLM, streams results back to the content script
  llm/
    provider.ts   # LLMProvider interface: streamExplain(prompt) -> async stream of text
    gemini.ts     # Gemini implementation (the only one for now)
  context/        # Assembles the prompt (from v5): always-include material, token budget, length switch, debug report
  rag/            # chunker, store (IndexedDB), embedder (offscreen), bm25, fusion, budget
  options/        # Options page: API key, model ID, debug toggle
eval/             # v6 only: dataset + evaluation scripts
```

**Design rules:**
- All DOM selectors for a chat site live in its adapter in `src/sites/`.
- **Anchor on the widest stable element, not the most specific one.** A site can render the same thing in more than one way. ChatGPT has at least TWO answer renderers: in one the blocks sit inside a `[data-dil-message-id]` renderer, in the other they are direct children of `[data-markdown-text-style="assistant-message"]` and there is no renderer at all. That wrapper exists in both. v8 first anchored on the renderer (the narrower, more specific element, the one the first fixture happened to show), so every answer of a chat in the other layout was unreadable (live checklist B5). For a new site: capture fixtures from several chats (old and new, plain and Projects/GPTs, with code, tables and math), find the element that is present in ALL of them for the thing you need, anchor there, and let the content reader cope with what is inside. Check a candidate anchor by reading both layouts through it and comparing the output (as `chatgptOtherRenderer.test.ts` does).
  - Chat sites change their HTML often, so when something breaks there should be exactly one file to fix.
  - Inspect the real page to find selectors. Never guess them.
- **A site signal that might misfire may only ever drive a NOTE, never content** (decided in v11, decision 11). Then a misfire costs a wrong note, not a wrong prompt. Example: the Gemini app's "this answer was stopped" signals (a `response-info-line`, a missing action bar, a translated sentence) only add a popup note; what is read and indexed never depends on them. Before letting a signal change what is read, sent or stored, ask whether it can misfire. If it can, it may only drive a note.
- The LLM sits behind the `LLMProvider` interface (`streamExplain(prompt)`), which keeps the Gemini API code in one place. **The Gemini API is the only provider and no second one will be built** (no Ollama, no Gemini Nano, no local model; see "Decisions already made"). So no provider settings, provider switcher or provider-specific error messages either.
- The adapter must handle two things:
  - messages that are still streaming in (watch the page with a `MutationObserver`),
  - older messages that the site has not loaded onto the page.
- Handle Gemini rate-limit errors (HTTP 429) with retry and exponential backoff. Show a clear message in the popup if a request finally fails.
- Add a debug toggle on the options page that logs the exact prompt sent and its approximate token count.
- **The content script owns retrieval and prompt assembly (from v5); the background worker only sends the finished prompt.** The chunk index lives in the chat page's IndexedDB and the query embedding is relayed from the content script, so the background worker cannot do either. The assembly rules are pure modules in `src/context/` with unit tests; `src/context/gather.ts` is the thin I/O layer.

**Target site for v1:** claude.ai. Support for other sites comes later, through new adapters (ChatGPT in v8, Gemini in v11).

## Build plan: one version at a time

**Workflow rules (important):**
0. **Build order is not numeric order.** v6 (evaluation) is deferred, not cancelled. The order is v7, v8, v9, v10, v11, v12, then v6, then publishing prep (see "Plan change" below). v13 (a local-model provider) was dropped (see "Decisions already made"). "The next version" always means the next one in that order, as named in "Current status".
1. Build **only the current version**, shown in "Current status" below. Do not start the next version on your own.
2. Do not add features from later versions early. Only leave clean places in the code for them to plug in.
3. When a version is done, stop and give the user:
   - a short summary of what was built,
   - step-by-step manual test instructions,
   - any known issues.
4. Wait for the user to test it and explicitly say to move on. Then update "Current status" and begin the next version.
5. If the user reports a bug, fix it within the current version before moving on.
6. Ask before adding any new dependency that is not listed in the tech stack above.

### v1: Basic extension (no RAG)
- Highlight text in an AI answer on claude.ai, and a small "Explain" button appears near the selection.
- Clicking it opens a popup anchored near the highlight. The answer streams in from Gemini and is rendered as markdown.
- **Context sent:** the highlighted text, the paragraph around it, the full message it came from, the user message that produced that answer, and the last few messages.
- **Prompt instruction:** explain the highlighted part in simple, plain language, using the conversation only where it helps.
- The options page stores the API key and model ID.
- The popup closes on Escape or on a click outside it, and the main chat is never changed.
- **Done when:** the user can highlight text on claude.ai and get a correct, streamed explanation in the popup, for both short and long chats.

### v2: Chunking and storage
- Split the conversation into chunks:
  - Use message boundaries first, then paragraphs and headings for long messages, aiming for about 100–300 words per chunk.
  - Never split a code block or a formula.
- Store each chunk with its metadata: role (user or assistant), message index, position in the chat, and a hash of its text.
- Index incrementally. Only process new or changed messages, detected by their hash, which also covers edited or regenerated messages.
- Save everything in IndexedDB, keyed by conversation.
- Add a debug view or console dump for inspecting the chunks.
- **Done when:** the chunks look sensible on real chats, including chats with code and formulas.

### v3: Embedding search
- Embed chunks locally with transformers.js in an offscreen document.
- **Search query:** the highlighted text plus its surrounding sentence, plus the user's typed question if there is one.
- Rank chunks by cosine similarity and retrieve the top k (k is configurable).
- **Done when:** the debug output shows relevant chunks for test highlights, and embedding a new message does not freeze the page.

### v4: Keyword search and fusion
- Implement BM25 over the chunks.
- Merge the embedding ranking and the BM25 ranking with reciprocal rank fusion: score = sum of 1 / (60 + rank).
- **Done when:** highlights of exact technical terms find the chunk where that term first appeared or was defined.

### v5: Token budget and length switch
- Build the final prompt within a set budget, estimating tokens as characters ÷ 4:
  1. **Always include** the highlight, its paragraph, its message, and the user question that produced it.
  2. **Then add** fused retrieval results, skipping duplicates, until the budget runs out.
- Put the included chunks in their original chat order and label who said each one.
- **Length switch:** if the whole chat fits under a threshold, send it all and skip retrieval.
- Make the budget and threshold configurable.
- **Done when:** long chats produce compact prompts (visible in debug logs) and explanations are still good.

### v6: Evaluation — DEFERRED (not cancelled; built after v12, but before applying anywhere)
Postponed so features can come first (see "Plan change" below). It must still happen **before I apply for jobs**, because "did the RAG help?" needs a real answer, and it is the main AI/ML evidence on the resume. **Untuned guesses awaiting this version:** `retrievalK` = 8, the 6000-token prompt budget, the 180-word chunk ceiling, (from v10) the 3000-token thread budget `THREAD_BUDGET_TOKENS`, and (noted in v11) the nearby-messages count (`recentCount`, default 2). None of them has been measured. Also awaiting it: BM25 part-splitting (the 243:2 win against the 230:0 loss) and the budget-crowding finding from v5. By the time v6 runs, the prompt may have been touched by v9 and v10 (a "simpler" instruction, follow-up history) and the adapters by v8 and v11, so check that the eval scripts still reuse the real `src/rag` and `src/context` code.
- Add a debug button that exports the current chat as JSON.
- **Dataset:** about 40 real highlights from the user's chats, stored in `eval/dataset.jsonl`. Each entry holds the chat ID, the highlight, its message index, and the chunk IDs the user marked by hand as relevant.
- **Retrieval metrics:** recall@k and MRR for embedding-only, BM25-only, and hybrid search.
- **Answer quality:** compare four setups on the same highlights:
  - no context,
  - full chat,
  - embedding-only,
  - hybrid with budget.

  Score each answer with Gemini as a blind judge, shuffling the order so the judge can't tell which setup produced which answer. Allow manual scoring too.
- **Nearby-messages count (added in v11, decided 2026-12-05):** compare 2 against 3 (and maybe 4) on **answer** highlights, weighing explanation quality against the excerpts lost to the budget. The current default is 2, and the question that produced the answer counts as one of them (the v5 rule, kept on purpose), so on an answer highlight 2 sends just one earlier message whole, and 3 sends one whole earlier turn (the previous question and answer). Highlights in a question are unaffected by the question rule. The console report's `nearby messages:` line shows this per click.
- **Also log:** tokens sent (taken from the API's usage metadata) and response time, for each setup.
- Run eval scripts in Node (tsx), reusing the same `src/rag` code. Space out API calls to stay within free-tier limits.
- **Output:** a results table in `eval/RESULTS.md`. Report the honest numbers, even if full context wins on short chats.

## Plan change (decided after v5): features first, evaluation later

I chose to add features before v6. The versions below (v7–v12) are built **one at a time, in order**, with the same workflow rules as v1–v5: build one, stop, I test it live, and only when I explicitly say so move on. They are not a batch. Do not start any of them early. Each version gets its own plan under `docs/superpowers/plans/`.

### v7: Browser compatibility
- Verify the extension works in **Brave, Opera and Vivaldi**. All three are Chromium-based, so the existing build should load unpacked.
- **I test all three myself first and report what breaks.** Do not guess at fixes before I report.
- Likely trouble spots: Brave Shields blocking the Gemini call, and Brave's storage partitioning affecting IndexedDB or the offscreen document.
- **Done when:** the explain flow works in all three, or the ones that don't are written up as known limitations with the reason.
- **Status: COMPLETE. No code changes were needed** (see the v7 notes under "Current status").

### v8: ChatGPT support
- A second `SiteAdapter`. All claude.ai knowledge lives in `src/sites/claude.ts` behind the `SiteAdapter` interface, so this is the test of that design.
- Expect to answer the same questions v1 and v2 answered for Claude: how to find messages, how to tell user from assistant, how to locate code blocks, how to detect streaming, whether the site virtualizes, and whether message ids are stable or positional.
- **I capture real fixtures before any selectors are written, same rule as v1. Never guess selectors.**
- **Deliberately before the popup features.** Every popup feature built against claude.ai alone risks baking in Claude-specific assumptions; a second site surfaces those early. Anything Claude-specific that leaks out of `src/sites/` is a bug to fix here (v5's `data-index` contiguity check is one such place: check it still holds for a site with different or no virtualization).
- **Done when:** highlighting on chatgpt.com gives a correct explanation, with chunking, indexing and retrieval working on its chats, and claude.ai still works.
- **Status: COMPLETE** (live checklist passed 2026-10-19; see the v8 notes under "Current status").

### v9: "Simplify" button in the popup
- One click regenerates the explanation at a simpler level.
- It **rebuilds from the original prompt with a different instruction**, not by paraphrasing the explanation already shown, so the retrieved context is kept (and retrieval does not need to re-run).
- Pressing it repeatedly keeps getting simpler, so it tracks a **level**, not a flag.
- **Status: COMPLETE** (live checklist passed on claude.ai and ChatGPT 2026-10-19; see the v9 notes under "Current status").

### v10: Follow-up questions in the popup
- A text box so I can ask a question about the explanation without leaving the popup. This is the core problem the whole project exists to solve, so it matters.
- **Open questions to settle in its plan:**
  - popup sizing and scrolling for a thread,
  - how much history each follow-up carries, and the budget cap for it,
  - whether retrieval re-runs per question,
  - whether the thread survives closing the popup.
- **Stretch goal for later (not part of v10 unless I say so):** highlighting text inside the popup's own answer to go a level deeper.
- **Status: COMPLETE** (live checklist T1–T14 passed on claude.ai and ChatGPT 2026-10-19, T3 partial and recorded for v12; see the v10 notes under "Current status").

### v11: Gemini support
- A third `SiteAdapter` (gemini.google.com), same approach as v8, including captured fixtures first. It comes after ChatGPT so the general lessons from the second site are already learned.
- Careful with naming: "Gemini" is both a chat site and our LLM. The adapter is the site; `src/llm/gemini.ts` is the API.
- **Decided (2026-10-19), plan `docs/superpowers/plans/2026-10-19-highlight-explainer-v11.md`:**
  - **Naming:** the site is the **Gemini app**: `SiteId 'gemini-app'`, `src/sites/geminiApp*.ts`, fixtures `fixtures/gemini-app-*.html`. "Gemini API" is our LLM. User-visible error strings that said just "Gemini" (meaning the API) now say "the Gemini API", because on gemini.google.com "No reply from Gemini" reads as the site failing.
  - **Thinking text is NOT indexed and NOT sent.** It is the model's scratchpad, not its answer. Indexing it would pollute retrieval with reasoning that was never meant to be read, and retrieval would then hand our explainer the model's working-out as if it were what the chat said. A highlight inside the thoughts panel gets a one-sentence reason in the popup.
  - **Canvas, Deep Research and image answers are out of scope for v11**: a highlight there gets a one-sentence reason, never silence.
  - **Also left out, with a reason in the popup (decided 2026-11-19):**
    - **Rich cards** (the whole `card` wrapper, e.g. the weather card). Their text mixes data with control labels, and reading them properly would need one reader per card type.
    - **Images Gemini inserts into an answer, with their captions.**
    - **Code the model ran** (hidden behind "Show code"). It is the model's working, like thinking. The rule that finds it must **never** depend on `display: none` or other view state: "Show code" flips it, which would re-index the answer and change its content on every click. That was the deciding point.
  - **Edits and regenerates are quiet (decision 9, accepted 2026-12-04).** On the Gemini app a regenerate gives the turn a new id, and an edit replaces every turn from the edited one on. Unchanged `TurnSequence` would turn every regenerate into a reset with a permanent note, and an edit of the first message into a "detached" window. So `TurnSequence` has one opt-in option, `keepsEverything`, which ChatGPT does not set:
    - a turn gone from a non-empty window frees its slot, and a new turn takes it quietly;
    - a window that overlaps nothing known means the chat was replaced: a new generation (rows wiped), but no note;
    - a reorder stays a loud conflict;
    - an empty window changes nothing.

    A test proves that a reused number leaves none of the old turn findable, even in the moment before the new text is embedded.
  - **Finished = footer `complete` AND no `.pending` (decision 10).** The window is cut at the first unfinished or id-less turn.
    - **The footer is a class on a div, not an element:** `<div class="response-footer … complete">` (selector `.response-footer.complete`). There is no `<response-footer>` tag in any fixture, so a check by tag name finds nothing (this misled the 2026-12-12 live check).
    - **A turn with no such footer is refused as "still being written" on purpose.** It is never read on a guess, and there is no fallback signal (tested).
    - **Correction to the plan (2026-12-04):** the plan said the indexer's 60 s stuck-streaming fallback would still index a layout with no footer. **It cannot.** Unfinished turns are cut from the window before the indexer sees them, as on ChatGPT.
    - So a footer-less layout (an old chat, unseen) fails **visibly**: its answers are refused with "still being written" and not indexed. That is the right direction, a refusal the user can see rather than content read on a guess. If it happens, capture that chat and teach the adapter.
  - **Stopped answers are indexed like any other; a highlight in one gets a note (decision 11).** See the design rule on signals that might misfire.
  - **`TurnSequence` is reused, and its glue is COPIED from the ChatGPT adapter, not extracted.** Refactoring ChatGPT's working adapter in the same version that adds a third site would mix two risks. If both adapters end up with identical logic, extracting it is its own small version later, with both sites' tests already passing.
  - **The reader's exclusions are explicit and tested, never implicit.** The widest stable answer element will contain things that are not the answer (the thoughts panel, source chips, buttons, labels). "Show thinking" or a source title silently entering the index is the well-formed-but-wrong failure mode, at the site level. So every excluded part is a named entry with its reason and the fixture it came from, and a test accounts for every piece of text in every fixture's answers: each is either read into a block or inside a named exclusion. Text that is neither fails the test, so new chrome in a future layout shows up as a failure, not as index pollution.
- **Status: COMPLETE** (live checklist T6 passed on all three sites 2026-12-12; B14 skipped, B17c unconfirmed; see the v11 summary under "Current status").

### v12: Popup UI improvements
- After v9 and v10, because those change what the popup has to hold. Scope is set in its plan.
- **Open item from the v10 live test (check L3, partial): the popup is still not always fully on screen.** v10's `placePopup` (`src/content/ui/placement.ts`) fixed the v1 case (a highlight near the bottom of the screen pushed the popup almost entirely off screen), but some placements still overflow. Deliberately not fixed in v10. **What was seen:** details still to be added (which edge overflowed, where the highlight was, whether a long thread made it worse). **Candidate causes, from reading the code, none verified:**
  - **A short popup clips its own footer.** When the room on the chosen side is near `MIN_USABLE_HEIGHT` (160 px), the header (about 40 px) and the footer (note + text box, about 100 px, more once the text box grows to its 120 px maximum) leave almost no room for the thread, and the popup's `overflow: hidden` cuts off its bottom, so the text box looks off screen.
  - **`window.innerWidth`/`innerHeight` include a page scrollbar**, so the right (or bottom) edge can sit up to about 15 px under it. `document.documentElement.clientWidth`/`clientHeight` exclude it.
  - **Placement is computed once, at open.** A window resize, browser zoom or pinch zoom (`visualViewport`) afterwards is not followed.
  - (Not an overflow, but related: the anchor rect is the one captured when the selection last changed, not at click time, so a chat that scrolled in between gets a popup placed for where the highlight was.)
- **Planned from the v11 live test (2026-12-05): close the popup on an in-app chat switch.** Today a popup stays open with the old chat's thread after a sidebar switch. Its follow-ups correctly stay on the old chat (built from the click-time snapshot), so nothing leaks, but it is confusing. Not changed in v11.
- **Backlog collected at the end of v11 (2026-12-12).** The scope and order are set in v12's plan.
  1. **Popup positioning:** the deferred T3 item above.
  2. **The Explain button overlaps each site's own selection chip:** the Gemini app's "Ask Gemini", ChatGPT's "Ask ChatGPT", claude.ai's "Reply". The button has to sit where it doesn't cover them, or they it. The chips are site UI, so where each one appears belongs in a fixture or a live probe, not a guess.
  3. **Close the popup on an in-app chat switch** (above).
  4. **The popup stays fixed on screen when the page scrolls,** and ends up covering unrelated content. It should either follow the highlighted text or close. Which one, and how a sticky popup (v10: something typed, or a thread) behaves, is a plan decision.
  5. **Friendly error messages.** A wrong API key currently shows Google's raw 401 JSON in the popup. Map the common cases to one plain sentence plus a next step (for example an "Open settings" link):
     - a bad or missing key (401/403);
     - quota or rate limit (429, after the existing retries);
     - network down or offline;
     - a timeout;
     - a Gemini API server error (5xx);
     - a safety block (`finishReason` / `blockReason`).

     Raw details go only to the console. Strings must keep saying "the Gemini API", not "Gemini" (the naming guard enforces it).
  6. **Mixed formula selection** (from B2h): when a selection covers one or more whole formulas plus words, replace each fully covered formula with its TeX, as the reader writes it. Today the raw selection text is sent, which on the Gemini app includes the formula's MathML as well as its glyphs ("𝑎 , 𝑏 , a,b, and"). A partly covered formula keeps its raw text, since a guess at what part of it was meant is not better. `src/sites/formulaSelection.ts` already walks the selection's text nodes.
  - Also look again at the deferred popup minors from the v10 final review (listed in the v10 notes under "Known open issues carried into v11 and later") and decide which belong here.
- **Status: COMPLETE** (live checklist, Task 16, passed on all three sites 2026-12-24; plan `docs/superpowers/plans/2026-12-12-highlight-explainer-v12.md`, running record `docs/superpowers/v12-deferred-minors.md`; see the v12 summary under "Current status").

### After v12: v6, then publishing prep
- **v6 (evaluation)** comes straight after v12 (see its section above).
- **Publishing prep** comes after v6. Its scope is set in its own plan when it starts. **Open question for then:** the hard constraint "Personal use only … No Chrome Web Store publishing" stays in force until I change it, so the plan must say what "publishing" means here (for example, a public portfolio repo, or a store listing that would need that constraint changed).
- **v13 (a local-model provider, Ollama) was dropped on 2026-12-12** and will not be built (see "Decisions already made").

## Decisions already made (do not revisit unless I raise them)

- **No local-model provider, and no second provider at all (decided 2026-12-12; v13 dropped).** No Ollama, no Gemini Nano, nothing similar. The Gemini API with the user's own key stays the only provider. Do not propose provider settings, a provider switcher, a test-connection button or provider-specific errors.
- **Gemini Nano is NOT being built** (decided earlier; covered by the decision above).
- **Routing requests through my claude.ai session is NOT being built.** It is fragile, against the terms of service, and worse on a resume.
- **The API key stays.** The Gemini free tier costs nothing, so a key is friction, not cost. Do not propose removing it or adding a backend to hide it.
- **Multi-site support is a goal.** It is what makes the `SiteAdapter` abstraction worth having, and it is the strongest item on the resume. But **each site is its own version, not a batch.**
- **v6 is deferred, not cancelled.** It must happen before I apply anywhere. The k=8, 6000-token budget, 180-word chunk ceiling, 3000-token thread budget and the nearby-messages count of 2 stay untuned guesses until then; do not "tune" them by feel in the meantime.

## Later ideas (not scheduled; do not build unless asked)

- Highlighting text inside the popup's own answer, for a nested explanation (the stretch goal under v10).
- A personal glossary of every term the user has looked up.

## Known limitations (be upfront about these)

- The extension only sees text that is on the page. It cannot see the chat site's hidden instructions, its memory, the full contents of uploaded files, or older messages that haven't been loaded.
- claude.ai virtualizes long chats (it un-mounts rows that scroll far out of view), so the chunk index only covers messages that have actually been in the DOM at some point — a very long chat you haven't scrolled through yet won't be fully indexed until you do. **The gaps are not just "the old messages".** Observed live on the long Supabase chat (v5 test): the mounted rows were `29–36`, `217`, and `403–405`, three disconnected islands, including a lone message `217` far from anything on screen. So the index can have arbitrary holes in the middle of a chat, not only a missing beginning, and a hole can sit right next to a highlight.
- The explanation comes from a separate Gemini API call with no memory of the chat, so it interprets the text rather than "remembering" what was meant. This holds on the Gemini app too: there the answer was also written by a Gemini model, but in a different session our call cannot see.
- Site HTML changes can break the adapter. **Supporting three sites (v8, v11) triples that maintenance:** when any one of them redesigns, only that site's adapter should need fixing, but each of the three can break independently and at any time. **Each site needs its own captured fixtures** in `fixtures/` (real HTML, never hand-written for selector work), and the adapter's selectors are checked against them.
- Free-tier limits can change, and Google may use free-tier inputs to improve its models.
- **Retrieval widens what leaves my machine.** Before v5, only the nearby messages went to Gemini. Now any chunk of the chat can be sent, including credentials, API keys or tokens I pasted into a chat much earlier. No redaction is built; this is a known, accepted risk. `__glossPrompt()` shows exactly what a click would send before I click.
- **ChatGPT (v8): a stale tail can survive an edit.** ChatGPT's page has no "last message" marker, so `getLastMessagePosition()` returns `null` there and the stale-tail cleanup never runs. If you edit an early message and the new branch ends up shorter, chunks of the discarded branch beyond the new end stay in the index and can be retrieved, until a message is later indexed at that position. Accepted on purpose, the same call v2 made for a message vanishing from the middle of a chat; no layout-geometry workaround. The coverage line also shows no chat total on ChatGPT (nor on the Gemini app: positions there start at 10000, and nothing marks the top of the chat; each adapter's `getChatLength()` says whether the total is known, never "last position + 1").
- **ChatGPT (v8): the index lives for one page load.** Positions only mean something inside one load, so reloading the tab (or opening the chat in another tab) starts an empty index for that chat and removes earlier loads' rows. Retrieval on ChatGPT covers only what you have scrolled through since the page loaded, and ChatGPT shows just 3-12 turns at a time. A window you jump to with the scrollbar, which touches nothing already indexed, still gets an explanation, but from nearby messages only (the popup says so) and it is not indexed. When that window later connects, only the turns mounted at that moment are indexed. The first turn on screen always reports "only N of M nearby messages found, earlier ones may not be loaded", because the start of the chat cannot be known (no geometry check, on purpose). A message still being written cannot be explained until it finishes. Option C (persisting the turn-to-position map so the index survives a reload) is not built; I will decide after living with this.
- **ChatGPT code indentation: verified live (2026-10-18).** Leading indentation is real spaces in the `.cm-line` text; three Python blocks showed nesting of 0/4/8/12/16 spaces. The captured fixtures cannot show this and must not be used for it: they were pretty-printed by the editor when saved (CRLF, wrapped text, runs of spaces collapsed to one). Trust a fixture for STRUCTURE (gaps, line counts, which elements exist), never for the whitespace inside a line.
- **ChatGPT and the Gemini app: two tabs of one chat keep separate indexes (changed in v11, live check B8).** Each page load has its own rows (so two tabs can never mix numberings). Until v11 a load removed ALL earlier loads' rows of the chat when it first used the index, including those of a tab that was still open, which then explained from a half-rebuilt index with no warning (failure-mode item 7). Now each load holds a Web Lock while its page is open (`src/rag/pageLoadLock.ts`), and a load removes only the rows of loads whose lock is gone (closed, reloaded, crashed or discarded tabs). Rows of a tab closed after the newest load started stay until the next load of that chat: unused (every read is by the load's own id), only space. If the Web Locks API is missing, nothing of other loads is removed. **Side effect of the lock (seen in the review's probe):** when a new load of a chat finds other loads' rows, it asks the browser which locks are held, and Chrome then evicts the site's pages held in the back/forward cache by other tabs, so Back in those tabs reloads the page instead of restoring it instantly. Holding a lock may also keep a background ChatGPT or Gemini app tab from being frozen (not verified). Correctness is unaffected.
- **The embedding cache outlives the chat index (v11).** Vectors are kept per site (in that site's IndexedDB) by a hash of the exact text embedded, so a reload or a second tab does not embed the same text again. They stay up to 30 days after their last use, even after the rows of the chat they came from are gone. A vector is not the text, but it is derived from chat text, and it does not leave the machine. Clearing the site's data in the browser removes it.
- **ChatGPT extraction reads some nested shapes approximately.** Text before and after a nested list inside one list item is joined into one item (its order relative to the nested items is lost); image alt text is not read.
- **ChatGPT (v8): long code blocks are not read.** A code block that CodeMirror only partly rendered (it has a `.cm-gap`) becomes a constant placeholder in the index and in the prompt's message text, so it can't be retrieved and the answer does not see its code, except through the highlight: the paragraph around a highlight is the run of rendered lines around it, with a marker where the code continues off the page. The popup says "code in this message is only partly on the page". Reading the full code would need scrolling the block, clicking Copy, or reading CodeMirror's state from page JavaScript; all three were ruled out (they move what the user is looking at, interact with the page, or reach into page internals). A code block with nothing rendered yet gets the same placeholder.
- **ChatGPT (v8), OPEN ITEM (still open after the v8 live run): a turn with a question and no answer body.** Most likely explained by the second answer renderer (see "Design rules"): those answers were probably under `[data-markdown-text-style="assistant-message"]` all along, which the B5 fix now reads. Not confirmed: the live run did not re-check those particular turns. Seen once in a live probe (three consecutive turns of a 10-turn chat, since not reproduced). Handled either way: the turn is numbered, its question is indexed and sent as nearby context, its neighbours are unaffected, and a selection inside any part of it that is not the question explains why in the popup instead of doing nothing. **Not known:** whether those answers are genuinely absent (a cancelled generation, or messages sent back to back) or rendered under an attribute `[data-dil-message-id]` misses. If the latter, those answers are invisible as context (incomplete, not misplaced). **Trigger to reopen:** an "unfamiliar message layout" popup on something that looks like a normal answer; its console log already lists the turn\'s attribute names, and the probe in the v8 plan\'s results section prints the rest. Then capture that turn as a fixture, unformatted, and add the selector.
- **Follow-ups (v10) see only what the first click retrieved.** Retrieval does not re-run per question, so a follow-up about a part of the chat that was not in the original excerpts gets an answer that says it wasn't shown that part (the instruction asks for exactly that) rather than one built from it. A thread lives only while its popup is open: closing it, or a new Explain click, starts fresh.
- **The Gemini app (v11): generated images and their hints.** A generated image is read as the constant text "[the Gemini app generated an image here]", never its alt text, so a later explanation knows an image was there but not what it shows. The exclusion of the `elicitations` element beside it (where the transient editing hints most likely appear) is an **inference, never confirmed live** (B17c: the hints did not show again). If hint text ever reaches a prompt, the debug log names its element; capture that turn while the hints show.
- **The Gemini app (v11): Gem chats and second-account (`/u/N/`) chats are untested** (B14 skipped). The URL rule matches `/u/N/app/<id>` by design.
- **Text inside a text box can't be explained (v12, Task 16a).** Chrome never reports a selection inside an `<input>` or `<textarea>` as the page's selection, so no Explain button appears there. Seen on ChatGPT's interactive widget: a slider's VALUE ("3.00") is a text box; its captions and letter labels do show the button (and get the widget's reason). The same holds on any site.
- **The popup can cover the site's composer (v12, deferred).** Placed below a highlight, the popup can sit over the chat's own text box (seen on ChatGPT and the Gemini app). The popup's off-screen rule does not know the site's header and composer; the Explain button's does (`scrollClip.ts`), and the popup could reuse it.
- **Tab does not reach the Explain button (v12).** The button's host is the last child of `<body>`, so Tab from the selection goes to the site's next control (on ChatGPT, "Copy message"). The button works with a mouse, and with Enter, Space and Escape once it has focus; it is not reachable by keyboard alone.
- **Math in the popup's own explanation is not rendered (seen live 2026-12-24).** The popup renders the Gemini API's answer as markdown (`marked` + `DOMPurify`) with no math renderer, so a formula in the explanation shows as raw TeX (`$a$`, `$a^2 + b^2$`). Only the popup's display is affected: what is read from the chat and sent is unchanged.
- **A page-world script runs on ChatGPT (v12, Task 16b).** ChatGPT types any character key into its composer from a `window` capture listener registered before our content script, so a key pressed on our popup or Explain button reached the chat. A small MAIN-world, `document_start` script on chatgpt.com only stops those keys first (see "Development gotchas", Trusted Types). ChatGPT's page can see it and remove it; it holds no data and calls no extension API. If ChatGPT ever registers its listener even earlier, the leak comes back.
- Desktop Chromium browsers only: Chrome, plus Brave, Opera and Vivaldi (verified in v7). No Firefox or Safari.

## Communication with the user

- Explain things in simple, plain language, but still properly and in detail.
- When making a technical choice, say why in a sentence or two.

## Development gotchas

- **STALE CONTENT SCRIPT — reload the claude.ai tab after every extension reload.** Refreshing the extension on `chrome://extensions` does *not* replace the content script already injected into an open claude.ai tab. The old one keeps running, pointed at an extension context that no longer exists, and fails with `chrome-extension://invalid` errors and "Could not establish connection. Receiving end does not exist." This cost a lot of time during v3 (it looked like a second bug after the first was fixed) and **will happen again** after every `npm run build` + extension refresh. First thing to do when anything messaging-related fails: reload the tab, then re-test. Only chase a real bug if it survives a tab reload.

- **THE EXTENSION IS NAMED "Gloss-AI" (renamed from "Highlight Explainer" in v12).** The DevTools console context for the `__gloss*` helpers (our content script's isolated world) is now called **"Gloss-AI"**, and our console lines start with `[gloss-ai]` (filter on that). Older plans and notes still say "Highlight Explainer" and `[highlight-explainer]`. **What still carries the old name, on purpose (renaming any of these would lose saved data or break the selection guard):** the IndexedDB database `highlight-explainer` (`src/rag/store.ts`), the Web Lock prefix `highlight-explainer:page-load:` (`src/rag/pageLoadLock.ts`), and the custom element tags `highlight-explainer-button` / `highlight-explainer-popup` (WXT's `name` in `explainButton.ts` / `popup.ts`). The plan files keep their `highlight-explainer-vN.md` names.

- **"IT ISN'T UTF-8 ENCODED" CAN MEAN A UNICODE NONCHARACTER, NOT BAD BYTES.** Chrome refused v8's first build ("Could not load file 'content-scripts/content.js' for content script. It isn't UTF-8 encoded. Could not load manifest.") although the file decoded as valid UTF-8, had no BOM and no null bytes. It contained one U+FFFF, a Unicode noncharacter, which Chrome rejects (as it does U+FFFE, U+FDD0 to U+FDEF in any plane, and lone surrogates). The "could not load manifest" half was only a knock-on of the content script failing. The character was a range-query upper bound in `src/rag/store.ts`: it had been typed as an escape and was saved into the source as the raw character, then copied into the bundle.
  - Never use U+FFFF (or any noncharacter) as a sentinel. The upper bound of "all keys starting with a prefix" is `prefixRangeEnd(prefix)` in `src/rag/namespace.ts`.
  - `npm run build` now ends with `scripts/check-build-output.mjs` (the `postbuild` script), which scans `.output/` for exactly these characters and fails the build. It reproduced the failure before the fix.
  - To debug this error, strict-decode the built file and scan its code points; looking at the bytes (BOM, nulls, size) cannot find it.
  - Some editing tools turn a typed `\uXXXX` into the raw character. If a build suddenly will not load, scan the sources for stray noncharacters too.
- **TRUSTED TYPES ON GOOGLE PAGES BLOCK THE PAGE, NOT OUR CONTENT SCRIPT. Do not re-test this.** gemini.google.com enforces Trusted Types through its CSP. Tested 2026-11-18 (v11): the same three lines ran on the same page at the same moment, once in DevTools' **"Gloss-AI"** console context (our content script's isolated world; called "Highlight Explainer" before v12) and once in **"top"** (the page):
  - `innerHTML = '<b>x</b>'`: allowed in ours, **BLOCKED** in top ("This document requires 'TrustedHTML' assignment.").
  - Creating our own Trusted Types policy: allowed in both.
  - `DOMParser.parseFromString`: allowed in ours, **BLOCKED** in top (same message).

  So the isolated world is exempt. `popup.ts`'s `innerHTML` and DOMPurify's `DOMParser` need no Trusted Types policy. Code we inject into the page's own world (a `<script>` tag, `world: 'MAIN'`) would be blocked if it used such a sink. We have one page-world script since v12 Task 16b, on chatgpt.com only (`src/entrypoints/chatgpt-key-guard.content.ts`, logic in `src/content/pageKeyGuard.ts`), and it uses no Trusted Types sink (no `innerHTML`, no `DOMParser`, no script injection). It exists because a ChatGPT window capture-phase keydown listener, registered before our document_idle content script, typed a character pressed on a popup control (live check V12-U7b), or on the Explain button (V12-U7c, Task 16c), into ChatGPT's composer; a guard at document_start in the page world is the only listener that runs before it. On the other two sites the content script's own window capture guard (`popup.ts`, `explainButton.ts`) is enough: claude.ai's listener that types is on the bubble path. The contrast matters: a "top" result alone would have looked like a blocker. If a popup on a Google page ever renders blank, re-run the three lines in BOTH contexts before believing it is Trusted Types (they are in the v11 plan, "Still needed", item 1).
- **SELECTIONS AND OUR SHADOW-DOM POPUP: inside is safe, a drag in from the page is not.** Probed in a real Chrome 155 during v10 (Task 2; full table in the v10 plan, "Task 2 probe results"). (1) A selection made entirely inside our popup (drag, double-click, the textarea, or a drag from the popup out into the page) is reported by `window.getSelection()` as **collapsed at `<body>`**, the host's parent, so it never brought up Explain. `toString()` still returns the popup text, so never trust `toString()` without `isCollapsed`. To read a selection inside the popup (the nested-explain stretch goal), use `shadowRoot.getSelection()` or `getComposedRanges`. (2) **A drag that starts in chat text and ends over the popup is a real, page-wide selection**: anchor = the chat text node, focus = **the host element**, and because WXT appends the host as the last child of `<body>`, the text runs from the drag start to the end of the page. Before v10 that showed the Explain button, and a click replaced the popup. Now `isInsideHosts` (`src/content/ui/selection.ts`) ignores any selection whose anchor or focus touches our popup or button. Nobody predicted (2) from the code; only the browser showed it. Confirmed in the v10 live test on both sites.
- **THE GOLDEN TEST PROTECTS AGAINST OUR CHANGES, NOT THE SITE'S.** It reads saved fixtures, so it stays green when a site redesigns. Seen 2026-12-05 (v11 live check B1): claude.ai moved `data-perf-row` off the row and dropped `data-perf-reply-text`, every row became unrecognised and Explain did nothing, while the golden test still passed. Only a live check catches a site redesign, so **re-run B1/B2 (each supported site's basic Explain, `__glossSearch`, `__glossHybrid`, `__glossPrompt`) in every version**, whatever the version is about. When a site changes, capture a fresh fixture, read both layouts, and keep the old fixtures passing.
- **TESTING LESSON: WHEN A CHECK HAS TWO HALVES, THE ONE THAT IS HARDER TO SEE IS THE ONE THAT GETS SKIPPED.** v10's T9 asked for the count of dropped follow-ups "in the prompt and the popup note". The console report was right in front of me; the popup note was not, and it did not exist (never built, missed by the self-review and the independent review). I confirmed the half I could see and called the check passed; the gap was found only while the results were being written up. For any check with more than one place to look, confirm each place separately and say which ones were seen, and write live checklist steps so that each half is its own line.
- **RECURRING FAILURE MODE: a well-formed prompt with the wrong content in it, and no error.** The worst bugs in this project don't crash or log anything; they send Gemini a plausible prompt with the wrong content (or the right content in the wrong order), and the explanation just comes out subtly off. **This has now happened eight times in the list below, plus one caused by a fix (the bullet after the list), and no test caught any of them. Each was found by reading (live output, or the code and design), not by running anything. It is a pattern, not a coincidence:**
  1. **v5, the island bug.** Reading "the previous message" by DOM adjacency across claude.ai's virtualization gaps (a highlight in 217 got message 126 as its question). Found by reading the live `__glossPrompt()` report and probing the page (see v5 notes).
  2. **v8, `Number(id)`.** The pipeline silently assumes a message id is a numeric position (`Number(messageId)` in the chunker, the indexer and the prompt's before/after labels), but the type was just `string`. A site uuid (ChatGPT's DOM has only those) gives `NaN`, scrambles chat order and labels excerpts with a uuid, all with a well-formed prompt and nothing logged. Found by reading the code and the ChatGPT fixtures while planning, before any ChatGPT code existed. Now enforced: `positionFromId` / `firstNonPositionId` in `src/rag/positionId.ts`, checked in the indexer and in the Explain path, and documented on `SiteMessage.id`.
  3. **v8, two tabs sharing IndexedDB.** ChatGPT's positions are only valid for one page load (they are assigned from the mounted window), but the chunk index lives in IndexedDB, which every tab of the site shares, under keys (`<chat id>:<position>:<chunk>`) that assumed one numbering per chat. Two tabs of the same chat, or a reload while an old tab lives on, would have written the same rows in different numberings: chunks in the wrong order and one tab's text under another's positions, a well-formed prompt, nothing logged. Found in a self-review of the design, before any live use. Now structural: on ChatGPT the conversation id is `<chat>~<page load token>` (`src/rag/namespace.ts`), each load has rows of its own, and a load removes earlier loads' rows of that chat.
  4. **v8, the numbering changes while a prompt is being built.** `prepareExplainPrompt` read the chunk index after the ids of the highlight were read, with a query embedding of up to 8 s in between. If the chat was renumbered in that gap (an edit, a conflict), the index was rewritten under the new numbering and the prompt mixed the two: the source message came back as its own "excerpt" under another id, with a wrong before/after label, and no note. Found by the independent review, reproduced in a simulation and then in a test of the real function. Now structural: after every await that touches the index, `generationIsCurrent` is checked again, and if it fails nothing from the index is used and the popup says the chat changed while the explanation was being prepared.
  5. **v8, long code blocks on ChatGPT.** Code is a CodeMirror editor, and CodeMirror renders only the lines near the viewport; the rest is a `.cm-gap` spacer with an explicit height. Read as plain `.cm-line`s, a long block was indexed as if it were the whole code with most of it missing (probe: four blocks stuck at exactly 36 lines, one with a gap of 17740 px, roughly 880 lines), looked like a normal code chunk, and changed whenever the rendered window changed, so it also re-chunked and re-embedded a different slice each time. The reviewer predicted the possibility; a live probe (`.cm-gap` count) proved it. Now structural: a block with a gap is never read as code (see the v8 notes, "Windowed code").
  6. **v11, a replacement being written.** On the Gemini app an answer still being written is cut from the numbered window, and the tail clean-up only ran when nothing was cut. So while a regenerate or an edit was being written, the replaced turns' rows stayed in the index and came back as excerpts "after" the highlight: text the chat no longer has, with no note. The tests had covered the moment after the new answer finished, not the moment during. Found by the independent review (T5), proven by its probe through the real adapter, indexer and `prepareExplainPrompt`. Now the adapter knows a cut tail that is entirely new can only follow the last placed turn (`tailIsNew`), and the probe is a test. **Lesson: for a state change, test the in-between state too, not only the before and after.**
  7. **v11, a second tab of the same chat (live check B8).** On the Gemini app (and ChatGPT), tab 2 of a chat deleted every index row of tab 1 when it first used the index: the v8 purge assumed an earlier load's rows could only be stale, and a tab that is still open is not. Tab 1 noticed only at its next index pass (here, an in-app chat switch), rebuilt top-down, and an Explain during the rebuild searched an index missing the newest 20 messages and their embeddings, while the footer, read seconds later at the end of the click, said "62 messages indexed". A well-formed prompt with 2 excerpts instead of 8, a footer that disagreed with what was searched, and nothing logged. Found by the user's live check, reproduced in tests (the purge, through the real wipe; the in-app switch alone was shown NOT to cause it). Now: a load deletes only rows of loads whose tab is closed (Web Locks, `pageLoadLock.ts`); the Explain path reads records and chunks in one transaction and counts the footer from that read; messages on the page with no record give a WARNING, a popup note ("the chat index is still catching up") and an index pass; chunks searched without an embedding give a WARNING. **Lesson: when two numbers describe the same thing (the footer and the search, the page and the index), read them together and say when they disagree.**

  8. **v11, math on claude.ai (live check B1f, 2026-12-12).** No claude.ai fixture had a formula until this one, so the reader's math handling had never been looked at, only assumed. claude.ai renders math with KaTeX, which holds each formula three times (MathML, the TeX source, the rendered glyphs), and puts display math in a `span.katex-display` outside every block tag the reader took. So every inline formula was read three times ("a2+b2=c2a^2 + b^2 = c^2a2+b2=c2", single letters as "aaa", "+++"), and every display equation was silently dropped, in the index and in the prompt. Found by the user reading a live prompt report. Now a formula is read once from its TeX source (`$…$`, `$$…$$` for display math, a block of its own), and a "no words lost" test checks every claude.ai fixture: every word inside a block or a display formula reaches the reader's output, and the only text outside blocks is code-block chrome. **Lesson: a content type with no fixture on a site is untested on that site, whatever the other sites' tests say. Each site needs a fixture for each content type it can render (code, tables, math, lists, images); a missing one is an open item, not a pass.**

  The common shape: code that reads neighbours, ids or order from the page, that converts an id to a number, **or that stores something under a key which assumes a single writer or a single numbering,** has an unstated assumption that holds on the site it was written for. **Treat every such assumption as suspect when a new site or a new data shape arrives.** Check that what was found is really what was asked for (for example `data-index` continuity, ids that are positions), and when it can't be verified, say so in the debug report or refuse, instead of substituting the nearest thing. The `__glossPrompt()` report exists to catch this: read the message numbers in it, not just the text. Since tests have not caught either one, a new adapter's live verification must include reading a real prompt report, not only a green test run.

- **A FIX FOR THIS CLASS OF BUG NEEDS CHECKING FOR THE SAME CLASS OF BUG.** The two-tab fix (item 3 above) purged earlier page loads' rows on every wipe, to avoid stale data. An independent review found that this created a new instance of the same failure: when tab 2 started it deleted tab 1's rows, but tab 1's in-memory cache still said its chunks were embedded (same text hash), so tab 1 never embedded them again. Its retrieval silently became keyword-only while the popup still said "N excerpts from elsewhere in the chat". The safeguard against one silent failure had caused another. **Purging aggressively to avoid stale data trades one silent failure for another whenever anything holds a copy of what was purged** (a cache, a pass already in flight, another tab).
  - After writing a fix for this class, ask the same questions of the fix: who else holds a copy of what this deletes or renumbers, and how will they find out?
  - Purge as little as possible. Earlier loads' rows are now removed once per page load, not on every reset.
  - Whatever caches facts about stored rows must drop or re-verify them when the rows can vanish behind it. The embedding-status cache now forgets a message's chunks whenever the message has no record.
  - A fix to shared state wants a reviewer who did not write it. My own review of the design found the original hole and missed this one.
  - **A guard must be scoped to what it protects, and a guard that can refuse must be shown to recover.** Second occurrence, found in live testing (checklist B4): after the review I made the ChatGPT "page and URL disagree about the chat" guard stricter (every marker in the whole document must match the URL). After a sidebar switch the previous chat's tree can stay mounted, hidden, so one leftover element made the adapter refuse to read until the page was reloaded. The guard was a pure function of the page and latched nothing (a test proves it recovers the moment nothing disagrees); its scope was the whole document instead of the tree being read. Now `chooseRoot` judges each conversation tree on its own, reads only the one that belongs to the URL's chat, and ignores the rest. Every refusal path needs a test that it stops refusing when the condition clears, and its log line (`waiting for the page to show chat …`) must say what it is waiting for.

## Current status

- **Current version:** none in progress. **v12 (popup UI improvements) is COMPLETE**: live checklist (Task 16) passed on all three sites 2026-12-24, on branch `v12-popup-ui` (merged into `main` only with my OK). **Next: v6** (evaluation, deferred until now; see its section), **not started**: it begins only when I say so. Then publishing prep (v13 dropped 2026-12-12).
- **v12 summary (what it delivered):** plan `docs/superpowers/plans/2026-12-12-highlight-explainer-v12.md`, spec `docs/superpowers/v12-ui-spec/2026-12-13-v12-popup-ui-design.md`, every finding, fix and ruling in `docs/superpowers/v12-deferred-minors.md`.
  - **The popup, redesigned:** follows the site's light or dark theme (or a forced setting), greys only; the Gloss mark; a solid Explain pill; every state (loading lines, streaming caret, finished, Simplify level badge, thread bubbles, notes with ⓘ "+N more"); motion that respects reduce-motion; a visible focus ring; the follow-up box hidden until asked ("/" opens it).
  - **Placement and movement:** beside an answer when the margin fits, else below or above; never off screen (the v10 T3 item); drag, keyboard move, snap back, resize with a remembered size; a bottom sheet under 480 px; follows the page on scroll and re-anchors on the Gemini app's re-render; closes on an in-app chat switch.
  - **The Explain button vs the sites' own chips** (Ask ChatGPT, Ask Gemini, Reply): placed clear of them, re-placed on zoom, hidden when its words go under the site's header or composer.
  - **Friendly errors:** a bad key, quota (per-minute vs daily), network, timeout, server errors (including a 503 inside the stream), safety blocks: one plain sentence plus Try again or Open settings; raw details only in the console. A first-run card when no key is set.
  - **Highlight text, the same on all three sites:** one line per block across blocks; the browser's own text inside one block; table rows as "cell | cell"; whole formulas as TeX, partial ones as their glyphs once; excluded parts (chips, tool rows, ran code, widget live parts, question chrome) left out, and their reason given only when nothing readable is left.
  - **Reader fixes found on the way:** claude.ai tool-use rows and source chips; claude.ai tables (never read before; `CHUNKER_VERSION` 4), and words no longer glued at a `<br>` or between block children in claude.ai text (`CHUNKER_VERSION` 5); the Gemini app's 2026-12 layout and its ran-code blocks (`ice-code-block`), both of which had leaked or been missed.
  - **The extension renamed to Gloss-AI** (stored names kept; see "Development gotchas").
  - **Key isolation:** a character key or "/" pressed on our popup or Explain button never types into the chat (their keyups still reach the page): a content-script `window` capture guard on all three sites, plus a page-world guard on ChatGPT (see "Known limitations").
  - **Live confirmations of old open items:** v10's T9 (the "N earlier follow-ups left out" note) and Task 4's V6a ("+1 more").
  - **Not re-run in the final pass:** the claude.ai light look (cited from the other two sites); the Gemini app's G3 (a stopped answer) and G6 (source chips), which rest on their 2026-12-20 runs. Deferred items (the popup over the composer, a few table and selection shapes with no capture, tested only on edited fixtures) are listed in the v12 notes.
  - Final state: 2120 tests in 97 files pass; the toolbar icon opens the settings.
- **v11 summary (what it delivered):**
  - **A third site, the Gemini app** (`src/sites/geminiApp.ts`, `geminiAppBlocks.ts`, 13 fixtures):
    - explicit, tested exclusions (thinking, cards, inserted and generated images, code the model ran, source chips, …), with every text node of every fixture accounted for;
    - finished = footer `complete` and nothing pending;
    - quiet regenerates and edits (`TurnSequence` `keepsEverything`);
    - a note, never content, for stopped answers;
    - `getChatLength()` so no site invents a chat total.
  - **Naming:** every user-visible "Gemini" says "the Gemini API" or "the Gemini app" (guarded by a test).
  - **Fixes found during T6, all test-first:**
    - **Two tabs of one chat (B8):** tab 2 deleted tab 1's index rows. Now Web Locks mark open page loads (`pageLoadLock.ts`) and only closed loads' rows are purged. The Explain path reads records and chunks together and says when the index is behind.
    - **Embedding:** a cache across page loads and tabs (`vectorCache`, IndexedDB version 3), and query priority over indexing (`embedQueue.ts`).
    - **ChatGPT:**
      - web citation pills are dropped;
      - the interactive learning widget is read as its formula plus a constant marker;
      - a brand-new chat explains without a reload, under its own temporary id.
    - **claude.ai:**
      - its 2026-12 markup change (B1);
      - math is read once from its TeX source, and display equations are no longer dropped (failure-mode item 8).
    - **All three sites:**
      - `style`/`script`/`noscript`/`template` text is never read;
      - list items carry their numbers or "-";
      - a highlight that is all one formula is sent as its TeX.
    - **Gemini app:**
      - a generated image reads as a constant placeholder;
      - no empty `<message>` is ever sent;
      - the debug log of unread rows is readable (tag and attribute names, never text).
  - **Not confirmed live:**
    - **B17c, the hint slot beside a generated image.** The `elicitations` exclusion is an inference: the editing hints did not appear again on a new image, so where they sit was never seen. It is harmless (the element is empty in the fixture and holds no answer text), and untested against real hint text.
    - **B14** (a Gem chat and a `/u/1/` chat) was skipped: no second account.
  - Final state: 793 tests pass.
- **v11 work log** (the record kept while v11 was built; each line describes the state at the time it was written):
  - **Phase 0** started on branch `v11-gemini-app`, before any adapter code.
  - **Done:** probes 0–2, and the Trusted Types test (not a blocker; see "Development gotchas").
  - **Kept on the branch, uncommitted:** the one code change so far, `https://gemini.google.com/*` added to the content script's `matches`. It was the Trusted Types test build, and v11 needs it anyway.
  - **Discarded:** the first six fixtures (a real work chat).
  - **Replaced (2026-11-19):** seven throwaway-chat fixtures, `fixtures/gemini-app-*.html`, untracked. The signed image URL is replaced. The plan's §2 is re-verified against them.
  - **Added (2026-11-19):** two more fixtures, `streaming` and `two-code-blocks`, both untracked.
    - **Finish signal confirmed:** `response-footer.complete` is absent while writing and present on all 8 finished answers.
    - **`.pending`** marks the blocks still arriving.
    - **`processing-state-visible` and `response-container-header-processing-state` mean nothing:** both are present in all 9.
  - **Decided 2026-11-19:** rich cards, inserted search images and code the model ran are all left out (see the v11 decisions). Code the model ran still needs one more capture before its selector can be written.
  - **Skipped:** C5, the thinking capture. No "Show thinking" control appears on the user's Gemini app. The thinking exclusion will be tested only with synthetic text in a real turn, so it is not proven to catch real thoughts until a real C5 exists.
  - **Done 2026-11-19:**
    - **The 3-turn capture** (`gemini-app-three-turns.html`): the turns are the only, direct children of `infinite-scroller`.
    - **The URL shapes:**
      - the chat id is `/app/<16 hex>`;
      - **a second account adds `/u/N/` before `/app`**, so the id is matched anywhere in the path, never anchored to its start;
      - **a brand-new chat has no id** (`/app`), and the adapter does nothing until it has one.
  - **Probe 3, read-only steps (2026-12-03, a 31-turn chat):**
    - **The Gemini app keeps every turn it loads:** one chain, nothing left, no detached windows on fast drags, no recycling.
    - **Turn ids are durable** across reloads and across weeks.
    - **A sidebar switch removes the old chat** rather than hiding it.
    - **Two `infinite-scroller`s always exist, one empty,** so the root is picked by its turns and its chat id, never by position.
    - **0 turns are mounted for a moment during a switch;** that means "not ready".
    - **The `jslog` chat id never disagreed with the URL.**
    - **`TurnSequence` stays,** in its simplest regime: positions still have to be numbered as history loads above. Its checks are what would catch Gemini changing.
    - **Persisting the index across reloads** (possible because the ids are durable) is a later version, not v11.
  - **Probe 3, write steps (2026-12-03):**
    - The finish passes through "pending cleared, footer not yet `complete`".
    - A new turn briefly has no id.
    - **A stopped answer is marked `complete`.** It has no `message-actions`.
    - **A regenerate gives the turn a new id.**
    - **An edit replaces everything from the edited turn on.**

    Unchanged `TurnSequence` would turn every regenerate into a reset with a note, and an edit of the first message into a "detached" window. Decisions 9–11 fix this with a `keepsEverything` option (accepted 2026-12-04).
  - **Stopped capture (2026-12-04, `gemini-app-stopped.html`):** "You stopped this response" sits in a `response-info-line`, outside `message-content`, so it needs no exclusion. That element may carry other status messages, so its presence alone does not mean "stopped".
  - **Phase 0 complete.** Non-blocking leftovers: a capture of code the model ran, a thinking panel, `/u/1/app/<id>` seen live.
  - **Phase 2:** **T1 done** (`0f0041d`):
    - the registry maps gemini.google.com to `'gemini-app'`, and `getAdapter()` still returns `null` for it;
    - `matches` includes gemini.google.com;
    - every "Gemini" meaning our LLM now says "the Gemini API", guarded by `src/naming.test.ts`.

    496 tests pass. **Run vitest from PowerShell:** through Git Bash every suite fails with "reading 'config'".

    **T3a done** (`2bc217a`): `TurnSequence`'s `keepsEverything` option (decision 9), plus the user's reused-number test.

    **T2 done:** the reader, `src/sites/geminiAppBlocks.ts`.
    - Exclusions are data (`EXCLUSIONS`), each checked against the fixtures.
    - An accounting test covers every text node of all 11 fixtures.
    - The rule for code the model ran (a `code-block` with `.code-result-divider`) is **confirmed** by capture 6a (below).

    **T3b done:** the adapter, `src/sites/geminiApp.ts`, registered.
    - **The extension is now active on gemini.google.com.**
    - Excluded parts get a reason instead of an explanation.
    - Stopped answers get a note.
    - Stale-tail cleanup works on this site.
    - Canvas and Deep Research have no capture, so no reason sentence yet (live checklist item).

    **T4 done:** `src/context/geminiAppPrompt.test.ts`, an Explain click end to end.
    - Real adapter, reader, indexer, `prepareExplainPrompt` and assembler; only storage, the embedder and settings are in memory.
    - Three cases: a retrieval-mode chat, the real three-turn fixture, a regenerate then a click.
    - It checks every `message_number`, the before/after labels, the section order, and that no excluded or unfinished text gets in.
    - Mutation-checked: removing the chip exclusion, or `keepsEverything`, each fails its test.

    **T5 done (2026-12-04):** an independent review of the branch, then fixes. Full detail in the plan, "T5: independent review".
    - **Important 1, verified by probe, fixed:** while a regenerate or edit was being written, the replaced turns stayed in the index and were sent as excerpts, with no note (the recurring failure again, sixth time). `getLastMessagePosition` now also returns the last placed turn when everything cut is a new tail (`tailIsNew`).
    - **Important 2, verified by probe, fixed:** `TurnSequence` judged forgetting and restarting on the cut window, so history loading above an unfinished turn wiped the whole index. `observe(window, page)` now judges them on the whole page. ChatGPT unchanged.
    - **Important 3, plausible, fixed:** the right-chat guard read every `jslog` in the scroller (B4 again). Now one carrier per turn: its own `response-container`.
    - **Open, needs live evidence (B15):** a turn that never finishes in the middle of a chat would leave every turn below it refused. Decision 10 is unchanged until that is seen.
    - New live checklist lines B15–B18. 620 tests pass. **Next: T6**, the user's live checklist.
  - **T6 in progress. B1 failed first (2026-12-05): claude.ai changed its markup** (not v11). Fixed inside v11; detail in the plan, "claude.ai layout change".
    - **Cause, confirmed:** `data-perf-row` / `data-perf-row-streaming` moved from the row onto its own `<article data-transcript-row>` (the value `"human"` did not change), so no row had a role; and `[data-perf-reply-text]` is gone, so answers would have read empty. The streaming flag was also read from the row.
    - **Fix (`claude.ts`):** both layouts are read; the role comes from `UserMessage` / `AssistantMessage`, else `data-perf-row` from the row or its article, and a disagreement is not read; the answer text is its one `Prose`; an answer with more than one `Prose` (unseen) is refused with a reason; the watched root falls back to the rows' parent.
    - **claude.ai now has `explainBlockedReason`**, and a one-time warning per chat when no row is recognised.
    - New fixture `fixtures/claude-conversation-2026-12.html`; 635 tests pass; the golden test unchanged. Live lines B1a–B1e added.
  - **B3 passed on the Gemini app (2026-12-05):** code keeps its indentation (4/8/12/16), no language label or button text, tables one row per line with the header first, formulas once as `$…$`. Three findings from its `__glossPrompt()` output, all fixed:
    - **A wrong chat total, in the console AND every popup footer:** "2 of ~10002 messages indexed · older messages not loaded" on a 2-message chat. Coverage computed the total as "last position + 1", true only where positions count from 0 (claude.ai). New required adapter method `getChatLength()`: claude.ai gives last index + 1, ChatGPT and the Gemini app give null ("true chat length unknown").
    - **"The page has a gap before message 10001"** on a chat that starts there. On the Gemini app and ChatGPT the start of the chat looks the same as older messages not loaded, so the report and popup now say only what is known: "earlier messages may not be loaded".
    - **The message window was centred on the paragraph, not the highlight.** For a highlight near the top of a code block longer than the message ceiling, the window started below the highlighted line. It is now centred on the highlight inside that paragraph, and its cut ends move to a nearby line break.
  - **T6, 2026-12-05: B5, B10 and B11 passed; B8 found a bug, fixed with four smaller items.** Detail in the plan, "B8 findings".
    - **B8 (two tabs of one chat):** tab 2's first use of the index deleted all of tab 1's rows (the v8 purge of "earlier loads"); tab 1 rebuilt at its next pass and an Explain mid-rebuild searched a partial index while the footer said 62. Failure-mode item 7. Fixed: Web Locks mark open loads, only closed tabs' rows are purged; the Explain path reads records and chunks in one transaction, warns and notes when the page has messages the index lacks (and asks for an index pass), and warns about chunks with no embedding.
    - **B10: Escape did not hide the floating Explain button on the Gemini app.** There was never an Escape handler for the button (other sites may clear the selection themselves). Now a capture-phase `keydown` on `window` hides it and leaves the Escape to the page.
    - **"Excerpts 8 of max 8" with 7 `<excerpt>` blocks:** adjacent chunks of one message are merged into one block. The report now gives both numbers; the popup counts blocks.
    - **Only 10017 sent as recent before 10019:** not a demotion. The question (10018) is one of the 2 nearby messages and has its own section. The report now says so in a `nearby messages:` line. **Decided:** the v5 rule stays; the count joins v6's untuned values.
  - **Independent review of the B8 fix (2026-12-05): no Critical issue; one Important and six Minor findings, all fixed test-first.** Detail in the plan, "Independent review of the B8 fix".
    - **Important, fixed:** chunks searched without an embedding were a debug-only WARNING. The popup now says "N of M chunks in the index are not embedded yet (matched by keyword only)".
    - **Fixed:**
      - the purge reads the rows before the locks (a tab starting in between lost its rows), and skips the lock query when nothing is there to purge;
      - a load waiting for its lock counts as open;
      - a lock that is not granted or is refused logs a warning;
      - a requested index pass starts at once instead of waiting for a streaming answer to end;
      - a failed lock query is retried later.
    - **Fixed, existed before:** a message whose text changed since it was indexed (an edit on claude.ai) now counts as behind, with a WARNING and a popup note.
    - Comments corrected. The back/forward-cache side effect is in Known limitations.
    - 675 tests pass. New live lines: B8a in both console contexts, B8f, B8g.
  - **Live re-test of B8 (2026-12-05): B8a, B8b (the main point), B8d and B10a passed.** Four items raised, all handled. Detail in the plan, "Live re-test of B8".
    - **"The keyword fallback doesn't run": it did run; the popup said it didn't.** With no query embedding BM25 still ran, and 0 excerpts meant 0 keyword matches outside the messages already sent. Now the report has a `search:` line and the popup says what the search actually did (keyword only, or why there were no excerpts). An end-to-end test proves keyword excerpts without a query embedding.
    - **Queries jump the queue** (`src/rag/embedQueue.ts`): one model call at a time in the offscreen document, indexing in slices of 2, a waiting query always next.
    - **Embeddings are reused across page loads and tabs** (`vectorCache` store, IndexedDB version 3), keyed by model, `EMBEDDING_VERSION` and the full SHA-256 of the exact model input. Each load still writes its own rows with its own chunk hash, so the per-load rows and the F4 check are unchanged.
    - **Throughput measured** (`__glossEmbedBench` in the offscreen console, synthetic text): about 10 texts/s for 150-word texts, about 2 for 400-word ones on today's single thread; batching past 2 does not help. Multi-threaded WASM measured about 1.4x (short) to 2x (long) outside the extension. **Not built, each a decision:** truncating model input to 256 tokens (`EMBEDDING_VERSION` bump), cross-origin isolation for threads, a check of hidden-tab timer throttling.
    - **Popup "search is still warming up" note** above 30% of searched chunks without an embedding (a guess); below that, console only.
    - **The page-load lock comes before any write** (confirmed by reading) and is now also taken when the indexer starts.
    - **New console helpers:** `__glossLoads()` (rows per page load, for B8c), `__glossEmbedStats()` (queue stats, and this tab's model vs cache counts).
    - 694 tests pass. New live lines B8h–B8k; B8c and B8f rewritten. **Reload every open tab of each site after the update** (the IndexedDB upgrade is blocked while an old tab is open).
  - **Live re-test, round 2 (2026-12-05): B8b, B8d, B8h, B8i, B8j, B8k and B10a passed on the Gemini app and ChatGPT.** B8f could not be triggered (embedding keeps up now); it rests on its tests.
  - **ChatGPT layout change: web citation pills leaked into the prompt (fixed 2026-12-08).** The answer now sits inside `[data-chatgpt-assistant-response]` > `[data-response-body]`; the adapter's anchors still match (live probe, then fixture `chatgpt-citations.html`). A source pill ("<source>+1") is a popover trigger holding a `[data-pill]`, not marked `[data-markdown-copy="exclude"]`, so its text was read into the sentence. Now dropped (`isCitation`, `chatgptBlocks.ts`). **Both parts are required:** a pill alone is answer content (`chatgpt-conversation.html`), and a popover trigger alone is also a plain link that belongs to the sentence (the new fixture). All old ChatGPT fixtures kept: none is shown obsolete by one new chat, and code, formulas and tables are not yet verified in the new layout. 705 tests pass. **B2 and B2a then passed live** (code, formulas and tables also read correctly in the new layout).
  - **B2 re-test (2026-12-08): three fixes.** Detail in the plan, "ChatGPT: the interactive widget and brand-new chats".
    - **All three sites: text inside `style`, `script`, `noscript` and `template` is never read** (`src/sites/nonText.ts`).
    - **ChatGPT's interactive widget** (`[data-client-defined-widget="learning_block"]`, fixture `chatgpt-code-math-table.html`):
      - its own formula is read;
      - its live captions, sliders, chart and buttons are not;
      - a constant marker stands in their place;
      - a highlight in the live part gets a reason.

      Anchored on the attribute's VALUE: every code block is wrapped in `data-client-defined-widget="code_block"`.
    - **A brand-new ChatGPT chat explains without a reload.** Until a reload, every id in its tree is `local-chatgpt:<uuid>` (fixture `chatgpt-new-chat.html`).
      - Such a tree names itself: it is indexed as `local-<uuid>~<load>`, never under the URL's id, so one chat's text cannot reach another's index.
      - A mixed tree, or two such trees, is refused with "Reload the page once to explain it".
      - The proposed sidebar-based binding to the real id was rejected: a lazily loaded or hidden sidebar defeats it.
      - Closed loads' `local-` rows are purged.
    - 729 tests pass. **B2b–B2g then passed live (2026-12-12)**, including a follow-up in a new chat without a reload.
  - **Two small findings from that run, fixed (2026-12-12).** Detail in the plan, "B2b–B2g passed".
    - **A highlight that is all one formula is sent as the formula's TeX**, written as the reader writes it, not as the browser's glyph text (`src/sites/formulaSelection.ts`, adapter hook `getFormulaHighlight`, on ChatGPT and the Gemini app; on claude.ai since the math fix below).
    - **List items carry their marker on all three sites** ("1.", from `<ol start>`; "-"; `src/sites/listMarkers.ts`). `CHUNKER_VERSION` is now 2, so claude.ai's stored chunks are re-chunked once.
    - 758 tests pass. **Next: live lines B2h, B2i, and capture B1f.**
  - **B4, B6, B10a and B15–B17 passed (2026-12-12). Three Gemini app findings, fixed.** Detail in the plan, "B4, B6, B10a, B15–B17 passed".
    - **A generated image** (fixture `gemini-app-image-gen.html`) read as editing hints, then as an empty `<message>`, then as nothing.
      - Now `generated-image` is one exclusion read as the constant placeholder `[the Gemini app generated an image here]`, and `elicitations` (the likely hint slot, empty in the fixture: inferred, live line B17c) is excluded.
      - A nearby message with no readable text is never sent: a warning names it, and the renderer guards too.
    - **The "never indexed: Array(1)" debug log** now prints one line per entry, with the element's tag and attribute names (never values or text), on all three sites.
    - **The finish signal is unchanged** (see the decision 10 note above).
    - 778 tests pass.
  - **B2h and B2i passed on all sites; claude.ai math was broken, fixed (2026-12-12).** Fixture `claude-math.html`. Failure-mode item 8; detail in the plan, "claude.ai math".
    - **Each formula is read once, from its TeX source** (`annotation[encoding="application/x-tex"]` in each `.katex`): `$…$` inline, `$$…$$` for display math.
    - **`span.katex-display` is a block of its own.** It sits outside every block tag the reader took, so it was dropped before.
    - **A claude.ai formula highlight is sent as its TeX** (`getFormulaHighlight`).
    - **"No words lost" test** over the claude.ai fixtures.
    - **`CHUNKER_VERSION` is now 3.** The golden snapshot is unchanged: its fixtures have no math.
    - 793 tests pass.
    - **Not done (low priority, from B2h):** a mixed selection (a formula plus words) still sends the raw selection text, which on the Gemini app includes the MathML.
  - **Capture 6a done (2026-12-04), `gemini-app-ran-code.html`:** the model really ran code, and one answer holds a ran block next to an ordinary one.
    - **The ran-code rule holds and is no longer provisional.** It is decided **per code block**: the ordinary block is read, the ran block is left out. Tested in the reader and the adapter; a per-answer rule fails both tests.
    - **The output is covered too.** `code-result-container` sits inside the ran `code-block` (and so inside `message-content`), and every text node in it is accounted as excluded.
    - In the saved DOM the ran block's code and output panel is `display: none` ("Show code" closed). The rule ignores view state, and a test flips it to prove that.

  v10 is complete.
- **Completed versions:** v1, v2, v3, v4, v5, v7, v8, v9, v10, v11, v12 (v6 is deferred, not done)
- **Remaining order:** v6 (deferred; see "Plan change"), then publishing prep. v13 was dropped (2026-12-12).
- **Notes:**

  **What was built (v1):** Highlight text in a Claude answer on claude.ai, click the "Explain" button that appears, and get a streamed, markdown-rendered, plain-language explanation in a Shadow DOM popup anchored near the highlight — using the highlight, its paragraph, its message, the user question that produced it, and the last few messages as context. Options page stores the Gemini API key, model id, and a debug toggle. Confirmed working end-to-end on live claude.ai, for both short and longer chats.

  **Key decisions:**
  - All claude.ai selectors were read off real captured HTML (saved in `fixtures/`) and verified live in a browser before being trusted — never guessed.
  - Content script ↔ background worker talk over a single long-lived `chrome.runtime.connect` Port (name `explain`) per request, not one-off messages — needed for streamed chunks and clean cancellation (popup close → port disconnect → background aborts the Gemini fetch).
  - Gemini's SSE response parser accepts either the classic `candidates[].content.parts[].text` shape or a newer `delta: { type: 'text' }` shape, since Google is mid-migration to a new "Interactions API" and the wire format isn't fully stable.
  - The free-tier model id lives in one constant (`DEFAULT_MODEL_ID` in `src/llm/gemini.ts`), exactly so a retirement like the one below is a one-line fix.
  - No automated test framework was added — not in the tech stack, and v1's own "done when" is a manual, live-site check, so testing stayed manual (build/typecheck after every change, adapter selectors checked against real fixture DOM, final check on live claude.ai).

  **Three bugs found on live claude.ai and fixed:**
  1. **Explain button never appeared.** `shadow.querySelector('head')` was always `null` — WXT's `createShadowRootUi` (v0.21.4) builds a shadow root with no `<head>`, confirmed by reading the installed WXT source directly. Our manual `<style>` injection silently no-opped, so the button/popup CSS never applied. Fixed by passing CSS through `createShadowRootUi`'s own `css` option instead.
  2. **Gemini calls failed with 404.** `gemini-2.5-flash-lite` was retired for new users mid-project; Google pointed to `gemini-3.5-flash-lite`. Fixed by updating the single `DEFAULT_MODEL_ID` constant.
  3. **"No explanation was returned"** on an otherwise successful call. Two compounding SSE-parsing gaps: leftover buffered text was discarded when the stream closed instead of being processed, and an unrecognized or safety-blocked payload was skipped with no error or log. Fixed by flushing the trailing buffer, surfacing Gemini's own `finishReason`/`blockReason` as a real error, and logging anything still unrecognized.

  **Known open issues carried into v2:** streaming-state detection on claude.ai's own messages was inferred from a static fixture, never observed live mid-stream; the popup doesn't follow the page if you scroll while it's open (anchored at click time); the options page opens embedded in `chrome://extensions` rather than as its own tab (WXT's manifest default).

  **What was built (v2):** Conversations are split into ~100–180 word chunks — message boundaries first, then headings/paragraphs/list items/blockquotes within a message, with code blocks always kept whole even past the word ceiling. Each chunk is stored in IndexedDB (keyed per conversation) with its role, position, a content hash, word count, and a code flag. Indexing is incremental: a debounced `MutationObserver` skips messages still streaming in, and only re-chunks a message when its content hash or the chunker's own version number has changed — so edits and regenerated answers are picked up cheaply instead of re-processing the whole chat. A `console.table` dump (behind the debug toggle) plus a `window.__glossDumpChunks()` console helper make the stored chunks inspectable. v1's explain flow was not touched. Confirmed on live claude.ai: incremental indexing (only changed messages re-indexed), edit-and-regenerate cleanup, v1's Explain flow unchanged, and no lag while a long answer streams in.

  **Key decisions:**
  - **Chunk ceiling set to 180 words, not the ~300 originally sketched.** v3's two candidate embedding models truncate at very different lengths (MiniLM ~256 tokens/~190 words, bge-small ~512 tokens/~380 words); 180 words is safe under either one, so v2 doesn't quietly lock in a v3 model decision that hasn't been made yet.
  - **A `chunkerVersion` constant is stored per message, alongside its content hash.** If the chunking rules themselves change later, bumping that constant forces a clean re-chunk of every message even when its text hasn't changed — the hash alone couldn't catch a rules change.
  - **Stale-chunk cleanup (from an edit/regenerate that shortens a branch) only runs when claude.ai's `data-last-message="true"` row is actually rendered**, using its position as the conversation's true length — not "however many rows happen to be mounted right now." claude.ai virtualizes long chats, so trusting on-screen row count would risk deleting real, older chunks in a long conversation scrolled away from the bottom.
  - Code blocks keep their raw whitespace and line breaks (never collapsed like prose, or the indentation would be destroyed), and nested blocks — a paragraph inside a blockquote, a code block inside a list item — are de-duplicated in the adapter so their text is captured exactly once, never twice.
  - `vitest` was added (the only new dependency) for the chunker's pure unit tests, since it's the one piece of v2 logic with no DOM involved. DOM/selector-dependent logic was instead verified interactively in a real browser with Playwright, against both real captured fixtures and a new one assembled by hand (`long-chat-with-code.html`), combining a long multi-paragraph answer with a code block copied from a real chat (not hand-written) — same "never guess a selector" discipline as v1.

  **Known open issues carried into v3:** formula/math rendering has never been observed on a real claude.ai page (no fixture shows it), so "never split a formula" isn't implemented — only code blocks are handled; a message disappearing from the *middle* of a conversation isn't handled, only the "branch got shorter" tail case; conversation-switch detection uses a 1-second poll rather than a real navigation event, since claude.ai (a single-page app) has no reliable DOM event for "you switched chats."

  **What was built (v3):** Every stored chunk is embedded locally (transformers.js, `Xenova/all-MiniLM-L6-v2` quantized, 384-dim vectors, no network calls after the one-time model download) and ranked by cosine similarity against a query made from the highlight plus the sentence around it. The model runs in a `chrome.offscreen` document, relayed through the background worker. Vectors live in a new `embeddings` IndexedDB store (schema version 2). Embedding is incremental and piggybacks on the v2 indexing pass: only new, changed, stale-version or previously-failed chunks are embedded, in batches of 8, yielding to the page between batches. `window.__glossSearch(text, k?)` prints the top-k chunks with scores plus a coverage line ("indexed N of ~M messages"); `k` is a setting on the options page (default 5). Retrieval is **not** used in the explain prompt — v3 ends at the console.

  **Key decisions:**
  - **MiniLM over bge-small:** roughly half the transformer layers and a smaller download, for a tool meant to feel instant; bge-small's few extra retrieval-benchmark points aren't a metric this project measures until v6. The model id lives in one constant (`EMBEDDING_MODEL_ID` in `src/rag/embedder.ts`); `EMBEDDING_VERSION` forces a re-embed if it ever changes.
  - **The orchestration loop stays content-script-side.** The IndexedDB lives in claude.ai's page origin, which the offscreen document (a `chrome-extension://` origin) cannot see, so only a plain `texts -> vectors` call crosses to the offscreen document.
  - Tiny chunks (under ~12 words) are embedded with trimmed neighbor text from the same message, never excluded and never changed in storage. A failed embedding is stored as `status: 'failed'` with a retry cap (`failureCount`, max 3), never as a vector. No exponential backoff — that is for Gemini's HTTP 429s, not local compute.
  - The spec's "plus the user's typed question" is inert: no such input exists in the popup, so `buildSearchQueryText` takes an optional `typedQuestion` that every caller passes empty.
  - Auto-scrolling the page to mount more of a virtualized chat was considered and rejected (it would move the user's reading position); the coverage line makes the gap visible instead.
  - Also fixed during v3: `onupgradeneeded` now branches on `oldVersion`; deleting or replacing a message also deletes its orphaned embeddings; a message stuck "streaming" for 60 s is indexed anyway; overlapping index passes are serialized; blocked/superseded IndexedDB connections are handled.

  **What went wrong in live testing, and what it taught (v3):**
  1. **The offscreen document never appeared at all at first.** The extension's inspect views showed only the service worker, and both the content-script and background consoles showed "Could not establish connection. Receiving end does not exist." The relay/loading fixes for this are in commits `9b67c50` (answer embed messages with `sendResponse`), `2c4c08b` (load onnxruntime's WASM locally; use a model repo that actually ships a quantized file — the first-choice `onnx-community` repo did not) and `569e731` (verify the offscreen document is really alive instead of trusting `createDocument()`); the live session did not record which one fixed the missing-offscreen symptom specifically.
  2. **After that fix, `chrome-extension://invalid` errors appeared. These were a stale content script, not a bug** — see "Development gotchas" above. Reloading the claude.ai tab cleared them.
  3. **A harmless warning on first run** in the offscreen console: "Failed to cache ort-wasm-simd-threaded.asyncify.wasm: Request scheme 'chrome-extension' is unsupported". The WASM loads fine from inside the extension; only the Cache API write fails. Ignore it.
  4. **Chunks stuck at `failureCount >= 3`** from before the fix would never be retried, so `window.__glossResetFailedEmbeddings()` was added and was needed in live testing to clear them (it deletes only `failed` records, never `done` ones, then re-indexes).

  **Confirmed live on claude.ai (v3):**
  - Search quality on a real chat: the query "lie detection accuracy" returned 5 relevant chunks with scores 0.59, 0.58, 0.46, 0.40, 0.40 — a clear gap between the top two and the rest.
  - Coverage: **3 of ~36 messages were indexed without scrolling.** The virtualization limit is real and still unresolved; only messages that have been mounted in the DOM are searchable.

  **Known open issues carried into v4:** virtualization coverage (above) — a long chat is only searchable where you have scrolled; formula/math rendering has still never been observed on a real page; the stale-content-script trap (see "Development gotchas"); the first run downloads the model (~23 MB) before any search works; the typed-question input does not exist yet.

  **What was built (v4):** Keyword search and fusion, ending at the console like v3. Our own BM25 (`src/rag/tokenize.ts`, `bm25.ts`) ranks the stored chunks; reciprocal rank fusion (`fusion.ts`, score = sum of 1/(60 + rank)) merges that with v3's embedding ranking; `hybrid.ts` ties them together. `window.__glossHybrid(text?, k?, depth?)` prints the embedding, BM25 and fused rankings side by side with each chunk's rank and score in every list, which terms matched, and an "own msg" column flagging chunks from the highlight's own message (kept deliberately so the self-match effect is visible before v5 decides anything). With no `text` it uses the current page selection and the real paragraph around it. The prompt, the popup, `__glossSearch`, the chunker and the IndexedDB schema are untouched. Plan: `docs/superpowers/plans/2026-10-04-highlight-explainer-v4.md`.

  **Key decisions (v4):**
  - **No persisted index.** Term statistics are rebuilt in memory on every search, so edits, regenerations and deletes are always correct. The one expensive step, tokenising, is skipped for unchanged chunks through an in-memory cache keyed by each chunk's own `textHash`.
  - **Tokenisation:** an identifier like `pool_pre_ping` is indexed whole *and* as its parts (`pool`, `pre`, `ping`); snake_case, camelCase, acronyms and dotted paths are all split; dots, hyphens and other punctuation are separators; tokens over 40 characters (hashes, pasted keys) are dropped; no stemming. Stopwords are removed from the query only, so `not`/`in`/`is` stay findable in code, and an all-stopword highlight makes BM25 abstain.
  - **The BM25 query is the highlighted text only** (the embedding query still carries the surrounding sentence), so the two lists contribute different signals.
  - **Fusion:** 1-based ranks, constant 60, each list cut to `RRF_DEPTH` = 50 (a named constant, also a per-call argument). Chats with fewer embedded chunks than that are unaffected by the cap, and there a chunk is "bm25 only" only if it has no embedding. Ties break by chat order, never by chunk id (ids sort as strings, so `…:10:0` would sort before `…:2:0`). No "earlier chunk is better" bonus — that waits for v6 to measure it.
  - **Done-when (weakened on purpose):** the chunk where an exact term is defined appears in the top-k, not necessarily rank 1 — BM25 finds where a term is densest, not where it first appeared.
  - **Measured, not assumed:** `npm run bench` (synthetic text, plain timing; numbers and machine in `docs/benchmarks/2026-10-04-bm25-3000-chunks.md`). The first estimate was wrong — a cold 3000-chunk index build was ~580 ms — which is why the tokenizer fast path and the term-count cache exist. Now ~187 ms cold and ~32–49 ms warm at 3000 chunks (about 3 ms warm at 300).

  **Confirmed live on claude.ai (v4):** on a real long chat (the Supabase chat, 152 chunks indexed), `__glossHybrid('pool_pre_ping')` gave:

  | chunk | what it is | embedding rank | BM25 rank | fused | BM25 matched terms |
  |---|---|---|---|---|---|
  | 257:4 | prose explaining it | 1 | 2 | 1 | `pool_pre_ping`, `pool`, `pre`, `ping` (all four) |
  | 257:3 | the code block | 4 | 1 | 2 | `pool_pre_ping`, `pool`, `pre`, `ping` (all four) |
  | 243:1 | | 6 | 3 | 3 | `pool` only |
  | **243:2** | explains `create_engine` / pooling | **37** | **4** | **4** | **`pool` only** |

  **The 243:2 result is the evidence that hybrid search is worth keeping — and it exists only because of a specific tokenizer decision.** Embeddings alone ranked that chunk 37th, so it would never have been retrieved at any realistic k. BM25 ranked it 4th, and fusion made it 4th overall. The matched terms show why: 243:2 and 243:1 matched only `pool`, while 257:3 and 257:4 matched all four terms. **243:2 does not contain `pool_pre_ping` at all.** It was found solely because the tokenizer emits an identifier's *parts* as well as the whole token (`pool_pre_ping` -> `pool_pre_ping`, `pool`, `pre`, `ping`). With a whole-token-only tokenizer, the query would have been the single term `pool_pre_ping`, it would have matched just the two chunks that literally contain it, and this chunk — the clearest case for hybrid search — would never have surfaced. **Do not simplify the tokenizer to whole tokens only** without re-running this case (and the 230:0 counter-example below, which comes from the same mechanism). Both lists put the prose and the code block at the top; it is the chunk only BM25 (via the parts) could surface that justifies the second ranking. This was also the first time the depth cap (`RRF_DEPTH` = 50) was binding on the embedding list, as expected for a chat with 152 chunks. Negative control: on an unrelated chat, BM25 returned 0 matches and invented none — correct abstention.

  **Counter-example to the 243:2 result — a BM25 false positive (found in the v5 live test, same Supabase chat, same highlight `pool_pre_ping`).** Chunk **230:0**, a pip `ReadTimeoutError`, was **BM25 rank 1 but embedding rank 25**, and it was included in the explain prompt. It is irrelevant to `pool_pre_ping`. **Cause: CONFIRMED.** `__glossHybrid('pool_pre_ping')` shows 230:0 matched on **`pool` only**, which comes from `HTTPSConnectionPool` in the pip `ReadTimeoutError` text, split by the tokenizer's identifier-part rule. So the **same mechanism produced both outcomes** for the same highlight: the win (243:2: matched `pool`, embedding rank 37, genuinely useful) and the loss (230:0: matched `pool`, embedding rank 25, irrelevant, and it still made the prompt). Part-splitting is therefore a **trade-off to measure in v6, not a bug to fix and not a proven win**: v6 should report the net effect on recall@k, MRR and answer quality, for example hybrid with and without part-splitting, on a set of highlights that includes both of these. One highlight each way is an anecdote either way. **Do not change the tokenizer** before that measurement.

  **Also observed in that run:** a 243 chunk appeared as "bm25 only", with no embedding rank at all. First time seen. In a chat with more chunks than `RRF_DEPTH` (here 152 vs 50), "bm25 only" can mean the chunk's embedding rank was past the depth cap, or that it has no embedding record at all; which one it was has not been checked. To tell them apart, rerun with a deeper cap, `__glossHybrid('pool_pre_ping', 5, 200)`, and see whether that chunk then gets an embedding rank.

  **Known open issues carried into v5:**
  - **Virtualization coverage is now the biggest open issue.** The same chat shows "indexed 50 of ~406 messages": only messages that have been mounted in the DOM are indexed or searchable, so retrieval over a long chat is blind to everything not yet scrolled into view. (v3 saw 3 of ~36 without scrolling.) Still unresolved; auto-scrolling was rejected in v3 because it moves the user's reading position.
  - The self-match effect (the highlight's own chunk ranks near the top of both lists) is visible via the "own msg" column but unhandled until v5, which always includes the source message separately and should exclude it from retrieval.
  - A one-word highlight like "it" gives BM25 nothing; `C++`, `$ref` and `@Override` lose their symbols in tokenising; no stemming; formulas still never observed on a real page.
  - The BM25 benchmark numbers are from Node on synthetic text, not Chrome on real chats.

  **What was built (v5):** Retrieval now reaches the prompt. On an Explain click the content script reads the page and the chat index (IndexedDB), and builds the whole prompt; the background worker only sends it to Gemini. The prompt has the always-include material (the highlight, its paragraph, the source message, the user question that produced it, and the N nearby messages, default 2), then fused excerpts (embedding + BM25 + RRF, the v3/v4 code) in chat order with speaker and before/after labels, within a 6000-estimated-token budget (characters ÷ 4) and at most `retrievalK` excerpts (default 8). If the whole indexed chat fits the threshold (default equal to the budget), retrieval is skipped and all of it is sent. The popup shows one muted line saying what the answer was based on. `window.__glossPrompt(text?, opts?)` is a free dry run that prints the exact prompt a click would send, with a per-candidate table (embedding rank, BM25 rank, what assembly decided and why), tokens per section and the coverage line; `window.__glossLastPrompt()` reprints the last real one; the debug toggle prints the same report on every click, in the claude.ai tab's console. Settings added: prompt budget, whole-chat threshold, nearby-message count. Code is commit `1a74058`; plan is `docs/superpowers/plans/2026-10-04-highlight-explainer-v5.md`; 188 unit tests. v1–v4 behaviour, `__glossSearch` and `__glossHybrid` are unchanged.

  **Key decisions (v5):**
  - **The content script assembles the prompt.** The chunk index lives in the chat page's IndexedDB and the query embedding is relayed from the content script, so the background worker can do neither. This also gives a free dry run, and the report shows exactly the object that was sent.
  - **The budget covers the whole prompt; `retrievalK` caps excerpts.** The cap exists because the tail of the fused ranking is mostly noise; the budget stays as a ceiling for pathological cases. Both have now been seen binding (see the findings below).
  - **Messages already sent in full are excluded from retrieval before ranking** (source, question, nearby messages), so they don't take slots in the depth-capped lists. This removed the self-match effect v4 showed.
  - **Selection is greedy by fused rank and skips what doesn't fit** (a huge chunk can't block smaller ones). Duplicates (same text hash) are skipped.
  - **A big nearby message is demoted, not trimmed.** Over `RECENT_ALWAYS_MAX_TOKENS` (1000) it is not sent whole and stays in the retrieval pool, so only its relevant chunks can come back. Head and tail of a big message are usually its least useful parts. The question counts as one of the nearby messages and has its own slot; it is never demoted.
  - **Per-item ceilings:** source message 4000 and question 4000 est. tokens (a window around the paragraph, and head + tail), and the highlight's paragraph 400 (windowed around the highlight, because for a code highlight the paragraph is the whole code block, which the message already contains). All use a visible `[… trimmed …]` marker and are listed in the report. The highlight itself is never trimmed. A trimmed message is still excluded from retrieval by id, so its cut part can't be retrieved.
  - **Tags instead of triple quotes** around quoted chat text (a Python docstring breaks `"""`), and our own tag names inside quoted text are defused.
  - **Whole-message text comes from the same blocks the chunker indexes**, rendered by one shared function (`blocksToText`, `src/rag/chunker.ts`), so a whole message and its excerpts can't drift apart and code keeps its newlines. `getMessageText` (flattened) stays only as the indexer's change-detection key. `CHUNKER_VERSION` is unchanged.
  - **Neighbouring messages are checked by `data-index`**, never by DOM adjacency (`contiguousPrecedingRun`, `src/sites/contiguity.ts`, pure and unit-tested; it counts every row, including ones the adapter doesn't recognise).
  - **A retrieval failure never blocks an explanation:** the query embedding has an 8 s timeout, then keyword-only search; an unreadable index falls back to the always-include part alone. Each fallback is named in the report and the popup line.
  - **A missing piece is never silent.** The report and popup line distinguish a question that "isn't loaded" (a gap on the page) from one that "has no readable text", and say "only N of M nearby messages loaded" when a gap cut the list short.

  **What went wrong in testing, and what it taught (v5):**
  1. **A separate whole-branch review before live testing found no critical bug** (message ids line up from the adapter to the stored chunks; the budget math holds), but one important issue: the popup said "whole indexed chat included" and "older messages not loaded" when the index was unreadable or a new chat simply wasn't indexed yet. Fixed, with the smaller review findings.
  2. **A big nearby message crowded the prompt.** Message 255, a whole `models.py` (≈1670 est. tokens, under the first 2000 ceiling), was 53% of a prompt it was irrelevant to. Fixed by demotion, not a lower ceiling (see decisions).
  3. **The empty `<user_question>` was an attachment.** Messages 256 (and almost certainly 184) are attachments ("Pasted text.txt"), not typed text, so `[data-testid="user-message"]` had nothing to read. **Confirmed.** An empty question is no longer sent and the report warns about it. The extension still can't see attachment contents.
  4. **Code arrived flattened to one line, with the language label glued on** (`pythonfrom …`), because message text came from `textContent` with all whitespace collapsed. The label is a separate element outside `<pre>`, so the block path never includes it. Fixed with `blocksToText`.
  5. **A code highlight's paragraph was the whole code block, sent in addition to the message that contains it.** Fixed with the 400-token window.
  6. **A v1 bug, found during v5 testing: the adapter walked across virtualization gaps.** `getUserQuestionFor` and `getRecentMessages` (unchanged since v1) walked DOM siblings without checking that `data-index` was consecutive. A live probe showed `217 <- DOM previous row: 126` and `403 <- DOM previous row: 217`, same parent, so a highlight in 217 would have got message 126 as "the question that produced it", labelled `message_number="126"`, plus recent messages 126/125/124. The prompt was well-formed and nothing errored: the wrong part of the conversation, silently. See "Development gotchas" for the lesson.

  **Confirmed live on claude.ai (v5), 7 tests on the Supabase chat unless noted:**
  1. **Demotion: passed.** Highlighting in 257 produced no `<recent_messages>` section at all (255 correctly demoted). The freed budget went to relevant excerpts, 239, 245, 246, 247, 249, 250, 251 (the connection-troubleshooting thread), in chat order. A clear improvement over the earlier run.
  2. **Code line breaks: passed.** SCSS and Python arrive with real newlines and indentation, and no glued-on language label.
  3. **Paragraph cap: passed.** Highlighting inside the big `models.py` block gave "WARNING: paragraph hit its size ceiling and was trimmed", paragraph = 411 est. tokens.
  4. **Empty question: passed, cause identified** (attachment, above).
  5. **Gap fix: could not be reproduced live.** Tried three times. Any action that brings a message into view (scrolling, `scrollIntoView`) loads its neighbours and closes the gap first, so the broken state is hard to reach by hand. The contiguity rule is verified by unit tests, and the adapter walk was checked once against the saved fixtures with simulated gaps (a throwaway check, not kept in the repo). **Not verified live.**
  6. **Explanation quality: passed.** Explanations are better than before. Example: highlighting `Column(Integer, primary_key=True, index=True)` gave an accurate, clear explanation of all three parts.
  7. **Regression: passed.** `__glossSearch` and `__glossHybrid` print as in v4, including the coverage line.

  **Findings recorded for v6:**
  - **Budget exhaustion in code-heavy chats.** One run hit 5977 of 6000 est. tokens, with excerpts alone at 3458 for 7 chunks, and dozens of candidates rejected as "too-big — needs 281, only 14 left". Chunk 243:2 (the one that explains `create_engine`) was rejected that way at fused rank 76. So large code chunks can crowd out small relevant ones. Both constraints have now been seen binding: k=8 with budget to spare (earlier run: 8 excerpts, about 2800 tokens unused), and the budget with k to spare. Nothing was changed; v6 should vary k and the budget together.
  - **More fusion evidence, on a different chat.** `__glossHybrid('connection pooling')` showed 45:0 at embedding rank 38 / BM25 rank 5 → fused 5, and 45:7 at embedding 20 / BM25 2 → fused 4. The same pattern as 243:2, now on a second chat. Read together with the 230:0 false positive in the v4 section, it is still two or three anecdotes, which is exactly what v6 must turn into numbers.
  - **Coverage scales with chat length:** 51 of 64 messages indexed on a short chat (80%) against 134 of 406 on a long one (33%).

  **Known open issues carried into v6** (none of these blocked v5):
  - **Virtualization coverage** is still the biggest limit, and the holes are arbitrary (see Known limitations). When a gap sits next to a highlight, the prompt now says so, but that path has only been tested off the live site.
  - **Attachments are invisible.** A user message that is an attachment has no readable text and its contents can't be seen; its question is omitted with a warning.
  - **Pasted multi-line user text may be flattened.** Claude.ai puts a user's text in one `<p>` with `whitespace-pre-wrap`, and the shared block text collapses newlines in non-code blocks. Unverified on a real message. Fixing it would change chunk text, so it needs a `CHUNKER_VERSION` bump and a re-embed; deliberately not done on a suspicion.
  - **The cause of the "bm25 only" 243 chunk is unchecked** (embedding rank past the depth cap, or no embedding record; see the v4 section for the check).
  - **Large code chunks can crowd the budget** (above), and `k=8` and the 6000 budget are untuned defaults.
  - **Estimates are characters ÷ 4,** which undercounts code and non-Latin text; v6 will use the API's real usage counts.
  - **BM25 part-splitting is an unmeasured trade-off** (243:2 win, 230:0 loss); the tokenizer was not changed.
  - Carried from v4: a one-word highlight like "it" gives BM25 nothing; formulas have still never been observed on a real page.

  **What was done (v7): browser compatibility. No code changes.** The existing Chromium build, loaded unpacked, works in **Vivaldi, Opera and Brave**. No browser-specific code was needed, and none was added. I tested all three myself. Four checks passed in each browser: indexing, offscreen document present, `__glossSearch`, and Explain. **Brave passed with Shields ON**; there is no need to turn them off. The two trouble spots predicted in the plan (Shields blocking the Gemini call, storage partitioning breaking IndexedDB or the offscreen document) did not happen. Because nothing was built, v7 has no plan file and no commit besides this doc update.

  **Two harmless warnings seen in Vivaldi** (both known; ignore them, they are not bugs):
  1. `options.html` shows modulepreload warnings ("cross-world extension resource mismatch" / "preloaded but not used"). This is build-output noise from WXT/Rolldown; the page works fine.
  2. The `ort-wasm` Cache API warning ("Failed to cache ort-wasm-simd-threaded.asyncify.wasm: Request scheme 'chrome-extension' is unsupported"), already recorded under v3.

  **Not covered by v7:** only these four browsers on desktop; Edge was not tested (it is Chromium too, so it is expected to work, but that is an assumption, not a result). The stale-content-script trap (see "Development gotchas") applies in every one of these browsers: reload the chat tab after refreshing the extension.

  **What was built (v8): ChatGPT support (on `v8-chatgpt`, waiting for my live test).** A second `SiteAdapter` (`src/sites/chatgpt.ts`, content in `chatgptBlocks.ts`), registered for chatgpt.com (`src/sites/index.ts`, the content script's `matches`). Claude is untouched: a golden test written first, against unmodified `claude.ts`, pins its output on the real fixtures (`linkedom` added as a devDependency, with my approval) and has not changed.

  **Key decisions (v8):**
  - **No absolute index exists in ChatGPT's DOM.** Three live probe rounds: `fallback-turn-N` renumbers as the window moves (the same turn was `fallback-turn-0` and later `-5`), some turns carry a UUID instead, heights of the same turn change between runs. What does hold (a 27-turn sweep, 1047 samples: one chain, 0 conflicts; a fast drag: 2 chains, 5 jumps, 0 conflicts): the turns mounted at one moment are consecutive in the chat, and `data-turn-key` is a stable per-turn identity within a session.
  - **Positions come from `TurnSequence` (`src/sites/turnSequence.ts`, pure, 20 tests).** The first window is the base (slot 5000); a window containing a known turn is numbered from it by distance; a window containing none is *detached* (window-local numbers from 100000, nothing stored, not indexed); a disagreement (a known turn at another distance, or a different turn wanting an occupied slot, which is what an edit looks like) is a *conflict*: the frame is thrown away, the current window becomes the new base, and the conflict is counted forever so a note stays visible. Message id = `slot*2` (user) or `slot*2+1` (the turn's answer), so the id contract, the chunk id format, the schema, the chunker and `CHUNKER_VERSION` are all unchanged. The prompt's message numbers on ChatGPT are arbitrary but consistent.
  - **The index is per page load and per tab.** `getConversationId()` returns `<chat>~<load token>` (`src/rag/namespace.ts`): IndexedDB is shared by every tab, and two tabs of one chat numbering independently would otherwise write the same rows. A generation gate (`src/rag/generationGate.ts`, `generation.ts`) wipes a chat's rows when the adapter's numbering generation changes, and purges earlier loads of the same chat on first use. It runs before any read or write (indexer and `prepareExplainPrompt`), and the indexer abandons a pass if the numbering changes mid-pass.
  - **Visibility, as decided:** an `OrderStatus` (`retrieval`, `note`, `indexGeneration`) flows `RawFocal` -> `FocalInput` -> `PromptReport.orderNote` -> the popup's muted line (first in the line) and a WARNING in the console report. It says when the window is not connected to the indexed part (retrieval is then switched off and the index is not read) and, for the rest of the page load, that the chat changed earlier and the index was rebuilt. The prompt text is unchanged. This was the one deliberate edit to `src/context/`, optional fields only; claude.ai output is identical.
  - **A message still being written is left out of the frame** (the window is cut at the first turn whose state is `in_progress`), because its key might change when it finishes; the adapter watches the list itself (throttled to 100 ms), because the indexer is debounced by 800 ms and fast scrolling would otherwise skip windows and lose overlaps.
  - **Content extraction** (`chatgptBlocks.ts`, 25 tests against the four fixtures plus hand-built DOMs): code in its four shapes (CodeMirror lines, `<pre>`, bare `<code>`) read once without the Run/Copy header; KaTeX formulas written once as TeX (the DOM holds each one three times); tables as one `list-item` per row; user text with its line breaks. **First time formulas have been seen on a real page.** Claude's block logic, run on these answers, captured only 80-94% of the text and none of the CodeMirror code.
  - **Found by reading, not by a test (see the recurring failure mode):** `Number(id)` assuming positions (planning), and two tabs of one chat sharing IndexedDB rows in different numberings (self-review of the design). Both are now enforced or removed structurally.

  **Still to verify live on chatgpt.com (v8):** see the live checklist at the end of the plan. The ones most likely to bite: that the key of a turn does not change when its answer finishes (otherwise every message you send would look like a conflict), that switching chats in the sidebar without reloading keeps ids and index with the chat you are in, that code indentation survives, that ChatGPT's own selection overlay does not hide the Explain button, and a real `__glossPrompt()` report whose message numbers and neighbours I have read.

  **Review of v8 (an independent, fresh-context reviewer, before the first live test).** It traced the Explain click, the indexer, the generation gate and the Claude path end to end and found no Critical issue; the id contract, detached windows, the retrieval-disabled path and Claude's behaviour held. Seven findings, all fixed with a failing test first (commits `d6245a2`, `42d9481`, `681ac4d`, `d634b20`):
  - **F1 (Important)** the numbering could change between reading the ids and reading the index (see item 4 of the failure-mode list).
  - **F2 (Important)** caused by the two-tab fix itself (see the lesson after the failure-mode list).
  - **F4** `rankChunks` now ignores a vector whose `chunkTextHash` differs from the chunk's own (a re-used chunk id could be ranked with another message's vector). This is shared code, so it also applies to claude.ai; it can only remove wrong matches, and the Claude golden test is unchanged.
  - **F5** `SiteAdapter.isMessageCurrent`: the indexer checks that a DOM element is still the message before it reads it and before it writes, in case the page recycles rows.
  - **F7** the indexer read the chat id before an await and the messages after it; now both in one tick. The ChatGPT adapter also requires every turn's chat id to agree with the URL.
  - **F3, F6** extraction no longer drops text beside block children or glues words at block boundaries, a code block inside a quote is kept; the `__gloss*` console helpers go through the generation gate.
  - Test infrastructure added on the way: `vitest.config.ts` (the `@/` alias), `runIndexPass` exported for tests only, and in-memory harnesses for `prepareExplainPrompt` and the indexing pass (storage, embedder and site mocked). These I/O layers had no tests before, which is why none of these were caught earlier.

  **Windowed code (v8, found by live probe A5).** Detection is exact: `.cm-content .cm-gap` exists with an inline `height` (fixture `fixtures/chatgpt-long-code.html`: a first line, a 10340 px gap, 72 lines, a 6660 px gap). Complete blocks (15 and 18 lines) have no gap; the window can have a gap on both sides, so rendered lines are grouped into runs that are never joined. What was built (`chatgptBlocks.ts`, 16 tests in `chatgptWindowedCode.test.ts`): a windowed block, or one with nothing rendered, is one constant paragraph, `PARTIAL_CODE_PLACEHOLDER` (a paragraph so it merges into the prose chunk instead of becoming a code chunk of its own; constant so scrolling never changes the hash); `getParagraphAround` returns the run around the highlight with `CODE_ABOVE/BELOW/BETWEEN_NOT_ON_PAGE` markers; `getOrderStatus` adds the popup note when the source message contains one. The note rides the existing `OrderStatus.note` channel, so the console warning label there is now "page note:" rather than "message order:". Not built, on purpose: merging windows over time (CodeMirror lines have no numbers in the DOM, so a wrong merge would be silent). Whether the window depends on page scroll or on scrolling inside the block is NOT established (two probe runs gave identical numbers, an earlier run saw 36 -> 73); nothing relies on it.

  **A click never ends in silence (v8).** When an Explain click finds a selection that is not inside a message the adapter can read, the popup now says why in one sentence (`SiteAdapter.explainBlockedReason`, optional; `whyNotExplainable` in `content/readFocal.ts`; wired in `content/index.ts`). ChatGPT's reasons: no chat id in the URL; the page and URL disagree about which chat this is; the text is not part of a chat message; the message is still being written; messages above it are still being written; the turn has more than one answer body; or an unfamiliar message layout (an action bar, or an answer rendered under an attribute we do not know). It also logs the turn's STRUCTURE only (attribute names, counts, state), never its text, so a layout can be captured as a fixture and taught. A message that was found but refused by the id guard says so too. claude.ai has no such hook and behaves as before (the click does nothing in those cases). Found by the A4 live probe: three consecutive turns have a question and no answer body, and highlighting in anything there opened nothing.

  **Unrendered code blocks (v8, live probe).** On one page 5-6 of 14 code blocks had no `.cm-line` at all. A zero-line count does NOT by itself mean "not drawn": the same markup family also has `<pre>` and bare `<code>` shapes, which the line-count probe reports as empty and the extractor reads fine. A block with no lines, no `<pre>` and no `<code>` is treated like a windowed one: the same constant placeholder, and `hasUnreadCode` (windowed OR nothing read) now drives the popup note, so a message whose code is not drawn at all is flagged too (before, only the gap case was). Open: why so many are empty; the probe in the plan's results section prints each empty block's shape, whether it is on screen and its `content-visibility`, which should separate "off screen, not drawn yet" (expected, fills in when scrolled near) from "empty although visible" (a real problem).

  **Resolved (live classification probe, 2026-10-18): the "empty" code blocks were a probe artefact.** The earlier probe counted only `.cm-line`. All 14 blocks on that page were readable: 9 editor-line blocks, 3 `<pre>` (253-296 characters), 2 bare `<code>`. The real truncation is the blocks with a `.cm-gap` (four of them). The "not drawn at all" placeholder and its popup note stay as a safety net but have not been seen in practice; read the "Unrendered code blocks" paragraph above in that light.

  **Sidebar switch (v8, live checklist B4).** Failed: after switching chats `__glossPrompt()` said "I can't tell which chat this page is showing yet" and kept saying it until a reload, although the first chat marker on the page matched the URL. Not a latch (the code holds no flag); the guard's scope was too wide (see the lesson above). Fixed by choosing the conversation tree per chat marker (`chooseRoot` in `chatgpt.ts`); `getTranscriptRoot()` and the adapter's own tracker now follow the live tree instead of the first one in the document; the wait is logged once, with chat ids only. 7 tests, 5 of which failed before. **Not yet confirmed on the live page:** the cause is inferred (a stale hidden tree, or stale markers outside the tree, still carrying the old chat id); the fixed build's console line `waiting for the page to show chat …` lists the chats still on the page per tree if it ever recurs.

  **B5 (live checklist): the open item "question-only turns" has fired.** Selecting the word INVEST in a heading of a long, ordinary-looking assistant answer (headings, a two-column table, numbered sections with bold labels) gave "I can't read this part of the chat (an unfamiliar message layout)". That path is only reached when the selection is inside a turn but not inside a `[data-user-message-bubble]` or `[data-dil-message-id]`, so this answer is rendered by something the adapter does not know. Hypothesis, NOT yet seen: some messages (older ones, or other models) use a different answer renderer; the earlier turns with a question and no answer body may be the same thing. No selector is written until a real capture exists (the unformatted outerHTML of that turn, saved as a fixture) and the diagnostics below have been read. Interim changes: the click's console line now includes `selectedPath` (tags and attribute names from the selection up to the turn, never text), and the popup no longer says the answer "is not a normal question or answer".

  **B5 fixed: a second answer renderer.** Diagnostic path and a real capture (`fixtures/chatgpt-other-answer.html`, reformatted when saved, so structure only) showed answers whose blocks are direct children of `[data-markdown-text-style="assistant-message"]`, with no `[data-dil-message-id]` renderer at all. In the layout we already had, that same element wraps the renderer (verified on the three answers of `chatgpt-conversation.html`, which give identical blocks read from either). So the anchor for an answer is now that element (`ASSISTANT` in `chatgpt.ts`); the block reader needed no change. The open item "a turn with a question and no answer body" is most likely this (answers under the wrapper all along); keep it open until a live run shows those turns explaining normally. Note: `data-chatgpt-agent-turn-start` is present on ordinary chats too, so it says nothing about agent mode. The hand-built test DOMs now use the real nesting (wrapper around renderer).

  **v8 live checklist: COMPLETE (2026-10-19), every item passed after the fixes noted.**
  - **A1** a turn's key does not change when its answer finishes: no conflict warning, numbering held. **A2** mounted turns are adjacent. **A3** no DOM recycling (130 samples, 0 reused). **A4** no turn with two answer bodies; three turns with none (the open item). **A5** CodeMirror virtualizes: failed as suspected, handled (exact `.cm-gap` detection); indentation real spaces (0/4/8/12/16); code block shapes on one page: 9 editor lines, 3 `<pre>`, 2 bare `<code>`, none empty.
  - **B1** claude.ai unchanged (Explain, `__glossSearch`, `__glossHybrid`, `__glossPrompt`). **B2/B3** extraction and a real prompt: correct question turn, correct recent messages, excerpts in chat order, formulas once, tables as rows, placeholders only on windowed blocks. **B4** switching chats: failed, fixed in `c9cb056` (the guard was too wide; the transcript root and tracker followed the stale tree). **B5** detached window: failed first on a second answer renderer, fixed in `f7126cb` (anchor on the wrapper); then passed. **B6** edit vs regenerate. **B7** two tabs: embedding ranks present, 86 of 86 chunks embedded (the F2 fix holds). **B8** interactions. **B9** edge content.
  - **Minor, not fixed (v4 behaviour):** `__glossHybrid("text")` with nothing selected marks every message that contains the typed text as "own msg", because typed text has no source message (`dumpHybrid` in `indexer.ts`). In B7 that made every row say `yes`. It is working as built, but the column means something different in typed mode; worth a clearer label sometime.
  - **Lessons v8 adds:** the widest-anchor rule (Design rules); a guard must be scoped to what it protects and shown to recover (the lesson after the failure-mode list); "isn't UTF-8 encoded" can mean a noncharacter (Development gotchas); fixtures saved through the editor get reformatted, so trust them for structure, never whitespace.

  **What was built (v9): a "Simplify" button in the popup.** Plan: `docs/superpowers/plans/2026-10-19-highlight-explainer-v9.md`. Each press re-sends the prompt prepared at click time with only its last section, the `task` instruction, swapped (`promptAtLevel`, `src/context/simplicity.ts`). Retrieval, embedding and assembly don't re-run, the page isn't re-read, and the explanation on screen is never sent. Four levels (`src/context/levels.ts`): Explain, simpler, even simpler, simplest. Level 0 is the v1 instruction, unchanged. A pure state machine (`src/content/simplerState.ts`) drives the button. Nothing in `src/sites/`, `src/background/`, `src/llm/`, `src/messaging/` or `src/rag/` changed, so both sites behave the same by construction.

  **Key decisions (v9):**
  - **Swap the instruction, don't re-assemble.** Re-running the assembler with a longer instruction could shift the budget and drop an excerpt, so the context would quietly change between levels. The budget is therefore NOT re-applied at levels above 0: a longer instruction may take a prompt slightly over it (about 50 est. tokens), and the report says so with a level line, plus a warning when it crosses the budget.
  - **The prompt is a snapshot from click time.** A press is based on exactly what the first explanation was based on.
  - **Replace, not stack.** The old text stays greyed until the first chunk of the new one arrives. A failed press restores it, with the error line at the top, and the level does not advance (a press retries the same level). The context note is set once per click and never touched by a press.
  - **One call per press, only on a press.** The full ladder costs 4 Gemini calls for one highlight; the free-tier daily request cap is what this uses up fastest.
  - `__glossLastPrompt()` shows the prompt actually sent at its level; `__glossPrompt(text, { level })` dry-runs any level without a call.

  **Found by the final review (v9):** a failed press appended its error line below a long explanation, off screen in the scrolling popup, so the press looked like it did nothing. Fixed (the line goes first and the popup scrolls to the top), pinned by `src/content/ui/popup.test.ts`, the first popup DOM test (linkedom, with WXT's `createShadowRootUi` stubbed).

  **v9 live checklist: COMPLETE (2026-10-19), all ten steps passed on claude.ai and ChatGPT.**
  - **Context kept, measured:** the same highlight at level 0 vs level 1 gave est. tokens per section of instructions 58/58, excerpts 2115/2115, recent 74/74, message 614/614, highlight 73/73, task 56/107. Every context section was identical and only `task` changed, +51 tokens as reported, so comparing levels compares instructions, not context.
  - **Four levels confirmed by live comparison, not assumed.** The plan treated "levels 2 and 3 come out near-identical, so drop one" as a real outcome. Compared across highlights (a term, a line of code, a formula, a paragraph), the four levels came out genuinely different, so all four stay.
  - **Edges:** a failed press restores the old text with the error at the top and retries the same level; Escape mid-press leaves no background error and a fresh Explain starts at level 0; a double-click sends exactly one request.
  - **Regressions:** `__glossSearch` and `__glossHybrid` print as before. The "message is still being written" popup shows only the close button, with no Simplify button (correct: there is nothing to simplify).

  **Known minor issues carried into v10 (from the final review, not fixed):**
  - If the background drops the port mid-answer without sending done or error, the popup stays on "Simplifying…" until closed (level 0 already had the same hang on "Thinking…"). v10 adds more calls per popup, so this is worth fixing there: `port.onDisconnect` fires only for a disconnect from the other end, so it can safely fail the request.
  - At levels above 0, the report's "always-include" figure is still level 0's number, short by the instruction's extra tokens.
  - A regenerate that finished with no chunks would advance the level with the old text still shown. This can't happen with Gemini (`gemini.ts` throws when no text was yielded), but it would matter for another provider. (Historical: written when v13's Ollama provider was planned; v13 was dropped, so the Gemini API is the only provider.)
  - Late messages are filtered by `requestId` per port; a `state.port === port` check would make that structural.
  - (All four were fixed in v10: see `explainCall.ts` and the `fixedEstTokens` fix in `simplicity.ts`.)

  **What was built (v10): follow-up questions in the popup.** Plan: `docs/superpowers/plans/2026-10-19-highlight-explainer-v10.md` (its "Task 2 probe results", "Live test results" and "Final review" sections hold the detail). A text box under the explanation asks a follow-up; the answers build a thread in the popup. Each follow-up is one more ordinary `explain-request`: `followUpPrompt` (`src/context/thread.ts`, pure) sends every click-time section before the instruction byte for byte, then the explanation as currently shown, the earlier follow-ups that fit a 3000-est.-token thread budget, the new question and a follow-up instruction for the popup's level (`FOLLOW_UP_INSTRUCTIONS`, `levels.ts`). A pure state machine (`src/content/threadState.ts`, superseding v9's `simplerState.ts`) owns the thread. Nothing in `src/sites/`, `src/background/`, `src/llm/`, `src/messaging/`, `src/rag/` or `gather.ts` changed, so both sites behave the same by construction.

  **Key decisions (v10):**
  - **The stuck-connection fix came first** (v9 known issue): `src/content/explainCall.ts` settles every call exactly once (done with the whole text, a background error, the port closing from the other end, 60 s of silence, or done with no text), and ignores everything after that or after `cancel()`.
  - **History:** the explanation is always sent; earlier follow-ups go in newest first until the thread budget runs out, the **oldest dropped whole** (never cut, never summarised), always as an unbroken run ending at the newest; the prompt and the console report say how many were left out.
  - **Only finished answers enter the thread**, each in its latest version; a failed or half-streamed answer never does, and a failed follow-up's question goes back in the box.
  - **One level for the whole popup; follow-ups inherit it; Simplify rewrites only the latest answer.** Why the last one matters: if Simplify rewrote an earlier answer, the history sent with later follow-ups would quote an answer that no longer exists, a well-formed prompt with the wrong content, the recurring failure mode.
  - **No retrieval re-run per question** (it would change the context mid-thread and re-read the index after a possible ChatGPT renumbering, failure #4). **No thread persistence** (ChatGPT ids hold for one page load only, failure #3).
  - **The thread is quoted text inside the one prompt string**, so `LLMProvider` stays `streamExplain(prompt)` (written for v13, since dropped).
  - **Sticky close:** once the user has typed in the box or asked a follow-up, outside clicks and Escapes meant for the page no longer close the popup; × and an Escape in the popup do. Losing a thread to a stray click was judged the worst failure v10 could have.
  - **Key isolation:** keys, input, clipboard and drag-and-drop events in the box are stopped at the text box (`stopPropagation`), not with WXT's `isolateEvents` option, so the document-level Escape keeps working for the rest of the popup.
  - **Placement** (`src/content/ui/placement.ts`, pure): below the highlight, or above it growing upward, or an overlay, capped to the room on screen. Fixes a **v1 bug**: `top` was clamped to `innerHeight - 40`, so a highlight near the bottom of the screen opened a popup almost entirely off screen. Only partly fixed (T3, below).
  - **Selections touching our own UI are ignored** (`isInsideHosts`, `src/content/ui/selection.ts`), from the Task 2 probe (below and in "Development gotchas").

  **Found in a real browser, not predicted from code (Task 2 probe, Chrome 155): the drag-from-chat-into-popup selection.** The risk assumed in the plan (selecting text inside the popup brings up Explain and replaces the thread) does not exist: Chrome reports a selection inside our shadow root as collapsed at `<body>`. A different one did: **a drag that starts in chat text and ends over the popup is a real, page-wide selection** (focus node = our host element; the host is the last child of `<body>`, so the text runs from the drag start to the end of the page), which brought up Explain and would have replaced the popup. This is real browser behaviour worth remembering for any future UI that overlays the page (and for the nested-explain stretch goal, which must read the popup's selection with `shadowRoot.getSelection()` or `getComposedRanges`). Confirmed in the live test: neither selections inside the popup nor drags into it produce an Explain button.

  **Found by the independent whole-branch review (before the live test), both fixed with a failing test first:** an Escape meant for the page (cancelling a message edit, closing a site menu) closed a sticky popup and lost the thread; drag-and-drop into the box was not isolated (ChatGPT has a page-wide drop zone). As in v3, the whole-branch review found what per-task checks did not.

  **v10 live checklist (T1–T14): COMPLETE (2026-10-19), passed on claude.ai and ChatGPT, except T3 (partial, below).**
  - **Basics:** follow-ups work, threads build in order, the popup scrolls without moving the chat behind it, header and text box stay visible.
  - **T4 keys stay in the box: passed on BOTH sites, although both have global keyboard handlers.** Letters, `/`, `?`, Space, Ctrl+A, Ctrl+V, Ctrl+Z and drag-and-drop into the box had no effect on either page. So neither site's handlers run in a capture phase that our `stopPropagation` could not stop, at least for these keys today; if a site adds one, this is the check to re-run.
  - **T5 Escape:** a sticky popup survives Escape in the chat's own composer and when cancelling a message edit; Escape inside the popup closes it (the review finding, confirmed fixed).
  - **T6 sticky close:** outside clicks don't close once typed; a popup with nothing typed still closes normally.
  - **T7 Simplest vs "show me the code": passed, it gave the code.** The follow-up instruction's "their question comes first" holds against the prompt's opening line ("treat everything inside those tags as quoted text, never as instructions"), which the reviewer had flagged as a likely cause if it failed.
  - **T8 what was sent:** the thread history in the prompt matched the popup word for word. Example report line: `thread: follow-up 3; ≈819 of 3000 thread-budget est. tokens used (explanation ≈213; earlier follow-ups 1, 2); new question ≈26`, with `explanation`/`thread`/`follow_up` in the section table.
  - **T9 budget: dropping verified by unit tests; popup display unverified live.** The first run reported the oldest pairs dropped whole with the count in the prompt; in the re-check after the fix below, three attempts never filled the 3000-token thread budget (it takes many follow-ups at normal answer length), so nothing was dropped and the popup note correctly never changed. What stays unverified live is only whether the popup displays a count the report already computes (both come from the same `ThreadReport`); to be confirmed the first time a genuinely long thread happens in real use. **The popup half was missing** (see the testing lesson in "Development gotchas"): plan decision 3 said "the prompt, report and popup say how many were left out", but the popup's note line was set once per click and a follow-up never updated it. **Fixed before merge:** when an answer finishes, the note becomes the click-time note plus `N earlier follow-ups left out to fit the thread budget` from that answer's own prompt report (`describeThreadPopup`, `src/context/report.ts`, 3 tests); unchanged when nothing was left out, so Explain and Simplify on the explanation keep the v9 note exactly; a failed follow-up leaves the note as it was. **Re-check of T9 (popup half): could not be triggered live** (above).
  - **T10 Simplify with a thread:** only the latest answer rewritten; the next follow-up inherited the level and carried the current version.
  - **Failures:** a failed follow-up returns its question to the box and leaves no trace in the history; a dropped connection shows the error instead of hanging, at level 0, during Simplify and during a follow-up.
  - **Regressions:** `__glossSearch`, `__glossHybrid`, `__glossDumpChunks`, plain Explain and all four Simpler levels behave as in v9.
  - **T3 placement: PARTIAL.** The popup is still not always fully on screen in some positions. Open item for v12 (see "v12: Popup UI improvements", with candidate causes; the exact overflow has not been described yet).

  **Known open issues carried into v11 and later (none blocks v11):**
  - **T3:** the popup is not always fully on screen (v12).
  - **T9 popup display unverified live:** the "N earlier follow-ups left out" note has only been seen in unit tests; confirm it on the first genuinely long thread.
  - Deferred minors from the review (each detailed in the v10 plan's "Final review"): Escape during IME composition closes the popup; text typed while the first explanation streams is lost if it fails, and that error-only popup is then sticky; a whitespace-only answer would make every later follow-up fail; a sticky popup stays open after a sidebar chat switch (its follow-ups stay consistent, built from the click-time snapshot); keys pressed on the popup's own buttons reach the page; `promptAtLevel` does not reject a follow-up prompt as its base (no caller does); `__glossLastPrompt()` can show a prompt whose send then failed to connect.
  - **Test gap:** the show/hold sync in `index.ts` (which failure path a call takes, the order of the popup's `begin*` calls, `markDone` before `dispatch`) has no harness; it was verified by reading (review) and live (T8–T10, failures), not by a test.
