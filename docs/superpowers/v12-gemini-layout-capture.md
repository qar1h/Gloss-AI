# v12 Task G: captures for the Gemini app's new layout (2026-12)

**Why:** since about 2026-12-16 the Gemini app renders chats with a new structure. The old one used custom
elements (`infinite-scroller`, `user-query`, `model-response`). The new one uses
`div[data-chat-scrollport]` > `article` > `section[data-test-id="user-query" | "model-response"]`. Every
Explain is now refused. Selectors are written only from captures, never guessed (CLAUDE.md).

## Rules

- **Throwaway chats only.** Make new chats for this. Never use a real chat.
- **Save with the scripts below, never through an editor.** The scripts write the page's bytes unchanged.
  An editor reformats whitespace, and then the fixture can't be trusted for whitespace.
- **Run the scripts in the DevTools console's `top` context** (the page), not in "Gloss-AI".
- **Fixtures go in `fixtures/` and stay untracked.** Before any commit, scan them for:
  - the account name or email;
  - avatar and profile picture URLs;
  - signed image URLs (`lh3.googleusercontent.com`, `gg-dl`);
  - anything personal.
  Replace each one with a constant.
- **The probes print no chat text,** only tag names, attribute names, counts, short id tails and timings.
  Paste their output back as it is.

## Scripts (paste all four once per page load)

```js
// 1. Save the conversation area (the scrollport holding the turns) byte for byte, without <script>/<style>.
window.__gcSave = (name) => {
  const turn = document.querySelector('section[data-test-id="model-response"], section[data-test-id="user-query"]');
  const port = turn?.closest('[data-chat-scrollport]');
  if (!port) return console.warn('no [data-chat-scrollport] holding a turn');
  const clone = port.cloneNode(true);
  clone.querySelectorAll('script, style').forEach((n) => n.remove());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`<!-- gloss fixture ${name}, ${new Date().toISOString()} -->\n${clone.outerHTML}`], { type: 'text/html' }));
  a.download = `${name}.html`;
  a.click();
};

// 2. Structure probe: where things are, with no text.
window.__gcStructure = () => {
  const idOf = (p) => (p.match(/\/app\/([0-9a-f]{12,})/) || [])[1] ?? null;
  const chat = idOf(location.pathname);
  const names = (e) => `${e.tagName.toLowerCase()}[${e.getAttributeNames().join(',')}]`;
  const chain = (e) => { const out = []; for (let x = e; x && x !== document.body; x = x.parentElement) out.push(names(x)); return out; };
  const count = (s) => document.querySelectorAll(s).length;
  const ports = [...document.querySelectorAll('[data-chat-scrollport]')];
  const sections = [...document.querySelectorAll('section[data-test-id]')];
  const statuses = {};
  for (const s of sections) { const k = `${s.getAttribute('data-test-id')}:${s.getAttribute('data-turn-status')}`; statuses[k] = (statuses[k] ?? 0) + 1; }
  const idHits = [];
  if (chat) for (const e of document.querySelectorAll('*')) for (const n of e.getAttributeNames())
    if ((e.getAttribute(n) ?? '').includes(chat)) idHits.push({ el: e.tagName.toLowerCase(), attr: n, inConversation: !!e.closest('article') });
  console.log(JSON.stringify({
    path: location.pathname.replace(/[0-9a-f]{12,}/g, (m) => `<id ${m.length} hex>`),
    counts: {
      scrollports: ports.length, articles: count('article'), sections: sections.length,
      responseTurnIds: count('[data-model-response-turn-id]'), userBubbles: count('[data-testid="user-prompt-bubble"]'),
      oldLayout: { infiniteScroller: count('infinite-scroller'), modelResponse: count('model-response'), userQuery: count('user-query'), messageContent: count('message-content') },
    },
    statuses,
    ports: ports.map((p) => ({ sections: p.querySelectorAll('section[data-test-id]').length, chain: chain(p) })),
    firstSectionChain: sections[0] ? chain(sections[0]).slice(0, 6) : null,
    chatIdFoundIn: idHits.slice(0, 20), chatIdHits: idHits.length,
  }, null, 1));
};

// 3. Timeline recorder: start, do ONE action, stop. Prints turn and status changes with times, no text.
window.__gcStart = (label) => {
  const t0 = performance.now();
  const tail = (v) => (v ? String(v).slice(-6) : null);
  const ms = () => Math.round(performance.now() - t0);
  const chatTail = () => tail((location.pathname.match(/\/app\/([0-9a-f]{12,})/) || [])[1]);
  const events = [];
  const snap = () => {
    const secs = [...document.querySelectorAll('section[data-test-id]')];
    const r = secs.filter((s) => s.getAttribute('data-test-id') === 'model-response');
    const last = r[r.length - 1];
    return {
      t: ms(), chat: chatTail(), sections: secs.length, ports: document.querySelectorAll('[data-chat-scrollport]').length,
      lastStatus: last?.getAttribute('data-turn-status') ?? null,
      lastTurnId: tail(last?.querySelector('[data-model-response-turn-id]')?.getAttribute('data-model-response-turn-id')),
    };
  };
  let prev = '';
  const sample = () => { const s = snap(); const k = JSON.stringify({ ...s, t: 0 }); if (k !== prev) { events.push({ kind: 'state', ...s }); prev = k; } };
  const mo = new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.type === 'attributes') {
        events.push({ kind: 'attr', t: ms(), el: r.target.tagName.toLowerCase(), attr: r.attributeName, from: tail(r.oldValue), to: tail(r.target.getAttribute(r.attributeName)) });
        continue;
      }
      for (const [kind, list] of [['added', r.addedNodes], ['removed', r.removedNodes]])
        for (const n of list) if (n instanceof Element) for (const s of [n, ...n.querySelectorAll('section[data-test-id]')])
          if (s.matches('section[data-test-id]')) events.push({ kind, t: ms(), testId: s.getAttribute('data-test-id'), status: s.getAttribute('data-turn-status') });
    }
    sample();
  });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true,
    attributeFilter: ['data-turn-status', 'data-model-response-turn-id', 'data-highlight-to-ask-turn-id'] });
  const iv = setInterval(sample, 50);
  // F9: remember every answer body now, to tell afterwards whether the page kept or replaced it.
  const before = [...document.querySelectorAll('[data-model-response-turn-id]')].map((el) => ({ el, id: el.getAttribute('data-model-response-turn-id') }));
  sample();
  window.__gcStop = () => {
    mo.disconnect(); clearInterval(iv);
    const kept = before.map(({ el, id }) => {
      const now = document.querySelector(`[data-model-response-turn-id="${CSS.escape(id)}"]`);
      return { id: tail(id), sameNode: now === el, stillConnected: el.isConnected, idNowOnAnotherNode: !!now && now !== el };
    });
    console.log(JSON.stringify({ label, events, answersBefore: kept }, null, 1));
  };
  console.log(`recording "${label}"; do the action, wait until it settles, then run __gcStop()`);
};
```

Script 4 is the existing chip probe from the v12 plan, section "P2: each site's selection chip"
(`__glossChipProbe` and `__glossChipSave`). Paste it as it is.

## What to capture, in order

### 1. One content chat (three turns), then `__gcSave('gemini-app-2026-12-content')`

Ask these three things in a new throwaway chat, and wait for each answer to finish:

1. "Explain how a bicycle gear works. Use a heading, a bulleted list where one bullet has a nested
   bullet, a numbered list, a short bold phrase, and a 3-column table comparing three gears."
2. "Write a Python function with a nested for loop (indented at least three levels), and separately a
   one-line bash command. Put them in two code blocks."
3. "Show the quadratic formula as a display equation, and mention the variables a, b and c inline as math."

Then run `__gcStructure()` and paste the output.

### 2. Mid-answer: `gemini-app-2026-12-streaming`

Ask for something long ("Write 800 words on the history of maps").
- Run `__gcStart('send')` first.
- About 2 seconds after sending, while the text is still arriving, run `__gcSave('gemini-app-2026-12-streaming')`.
- When the answer is finished, run `__gcStop()` and paste the output. It shows every status the turn goes through.

### 3. A stopped answer: `gemini-app-2026-12-stopped`

- Run `__gcStart('stop')`.
- Ask for something long and press the app's Stop button mid-answer.
- Wait 3 seconds, then run `__gcStop()` and `__gcSave('gemini-app-2026-12-stopped')`.

### 4. An answer with web sources: `gemini-app-2026-12-sources`

Ask about something recent ("What happened in the news this week about electric cars? Cite sources").
Save it once the answer has its source chips.

### 5. Gemini's own selection chip

- Run `__glossChipProbe()` and select a few words of an answer in the content chat.
- Paste the table.
- Save the chip with `__glossChipSave(i, 'gemini-app-chip-2026-12')`.
- Say whether it sits inside the conversation area or at the end of `<body>`.

### 6. Five timelines, no fixtures (paste each output)

Use the content chat for each:

- **a. Regenerate:** `__gcStart('regenerate')`, regenerate the last answer, wait until it is done, `__gcStop()`.
- **b. Edit:** `__gcStart('edit')`, edit the last question and send it, wait until it is done, `__gcStop()`.
- **c. Re-render (F9):** `__gcStart('rerender')`, send "thanks", wait until it is done, `__gcStop()`.
  Its `answersBefore` says whether the older answers' elements were kept or replaced.
- **d. Chat switch:** `__gcStart('switch')`, click another throwaway chat in the sidebar, wait 3 seconds,
  `__gcStop()`. Then do the same switching back. This shows whether the old chat's turns stay on the page
  after the address changes. That matters because the page itself names no chat id.
- **e. Reload:** reload the page, paste the scripts again, run `__gcStructure()`.
  Then `__gcStart('reload-ids')`, wait 2 seconds, `__gcStop()`.
  Compare the answers' `id` tails with those in timeline c: are the answer ids the same after a reload?

### 7. A longer chat (if there's time)

In a throwaway chat with 12 or more turns:
- run `__gcStructure()` at the bottom;
- scroll to the top and run it again;
- scroll back to the bottom and run it a third time.

The section counts show whether the new layout unmounts turns that are out of view.

### 8. Optional, only if they come up naturally

Save each one if it appears:
- a "Show thinking" panel, open: `gemini-app-2026-12-thinking`;
- a generated image: `gemini-app-2026-12-image`;
- code the model ran: `gemini-app-2026-12-ran-code`;
- a question with an attached file: `gemini-app-2026-12-attachment`.

Any of these not captured stays an open item. Its old exclusion is kept, but it is unverified in the new layout.
