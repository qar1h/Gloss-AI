# Gemini app 2026-12 layout: capture results

Captured 19–20 December 2026 in throwaway Gemini chats, following docs/superpowers/v12-gemini-layout-capture.md.
All probes print structure, counts, timings and 6-character id tails only — no chat text.
The capture scripts were run through the page's own context (same as the DevTools `top` context),
with `__gcStructure` / `__gcStop` returning their JSON as well as logging it.

## Fixtures (saved to Downloads by the scripts; move them to fixtures/, untracked, scan before commit)

| File | Size (chars) | Notes |
|---|---|---|
| gemini-app-2026-12-content.html | 83,758 | 3 turns: heading + nested bullets + numbered list + bold + table; Python + bash code blocks; display + inline math |
| gemini-app-2026-12-streaming.html | 77,999 | saved ~2 s after send, data-turn-status = streaming, ~3,340 answer chars so far |
| gemini-app-2026-12-stopped.html | 131,628 | Stop pressed mid-answer; ends mid-word; includes the 'You stopped this response' divider |
| gemini-app-2026-12-sources.html | 66,528 | answer with 9 inline citation chips and 5 inline links |
| gemini-app-chip-2026-12.html | 1,507 | Gemini's selection chip (candidate i=0) |

## Headline findings

1. **Status values:** `pending` (turn added, ~0.15 s) → `streaming` (~0.5–0.9 s) → `settled`. user-query sections have no data-turn-status.
2. **A stopped answer also ends `settled`.** The only sign of a stop is a divider `div[data-suppress-highlight-to-ask][role=status]` INSIDE the answer body ([data-model-response-turn-id]). It must not be read as answer text.
3. **The answer id appears only partway through streaming** (2–10 s after send), not when the section is added. `data-highlight-to-ask-turn-id` is set only at `settled`, and its value seems to carry a version number.
4. **Redo and Edit** remove the last user-query AND model-response sections and add new ones (new answer id). Older answers keep their nodes. After Redo the answer shows a '2 / 2' version switcher.
5. **F9 is fixed by the new layout:** sending a new message keeps every older answer element (same nodes). Only two sections are appended.
6. **The chat id is not in the conversation.** It appears only in the sidebar (a[href], a/button[data-conversation-id]).
7. **On a chat switch the address changes first, and the OLD chat's turns stay on the page for ~186 ms under the new address.** Then Gemini replaces the whole `<article>` (the turn list) with a new node; its parent stays. A guard can be "the address changed → wait until the article node is replaced".
8. **Answer ids are stable across a reload.**
9. **Turns are never unmounted, but every section has `content-visibility: auto`.** Off-screen sections have EMPTY innerText (textContent is full). Read text with textContent / a walker; don't rely on layout for off-screen turns.
10. **Gemini's selection chip** is a portal at the end of <body>: `body > div[data-base-ui-portal] > div[role=presentation][data-side=bottom] > div[role=toolbar][aria-label]`. It appears ~0.44 s after mouseup, 8 px under the selection, 132×48. **Gloss-AI's Explain button currently sits on top of it.**
11. **Citation chips** are `span[data-hide-from-message-actions] > button` inside the answer's paragraphs (aria-label 'View source details for citation…', short visible site name). `data-hide-from-message-actions` looks like Gemini's own 'not message text' marker.
12. Typing + Enter while an answer is streaming does not send (text stays in the box).

Not captured (stay open items): the optional thinking panel, generated image, ran code and attachment; the chip in other sizes/positions/light theme/560 px.

## Raw probe outputs

### 01-structure-content.json

```json
{
 "path": "/app/<id 16 hex>",
 "counts": {
  "scrollports": 1,
  "articles": 1,
  "sections": 6,
  "responseTurnIds": 3,
  "userBubbles": 3,
  "oldLayout": {
   "infiniteScroller": 0,
   "modelResponse": 0,
   "userQuery": 0,
   "messageContent": 0
  }
 },
 "statuses": {
  "user-query:null": 3,
  "model-response:settled": 3
 },
 "ports": [
  {
   "sections": 6,
   "chain": [
    "div[data-id,tabindex,class,data-chat-scrollport,style,data-has-overflow-y,data-overflow-y-start]",
    "div[role,class,data-ve-uid,jslog,style,data-hveid,data-has-overflow-y,data-overflow-y-start]",
    "div[class,style]",
    "div[data-chat-container,class,style]",
    "div[class]",
    "div[data-testid,class,style]",
    "div[data-full-screen,data-panel-open,data-presentation,data-ratio,data-testid,class]",
    "div[class,style]",
    "div[data-header-mode,data-test-id,class,data-ve-uid,jslog,data-hveid,decode-data-ved,data-ved]",
    "div[class,style]",
    "div[class]",
    "div[data-root-style,class]",
    "div[_ngcontent-ng-c2005572236,lcpregion,class,_nghost-ng-c575973714,data-lcp-region,data-chat-island-root]",
    "declared-route-island-page[_nghost-ng-c2005572236]",
    "div[_ngcontent-ng-c3865595409,data-lcp-region,class]",
    "div[_ngcontent-ng-c3865595409,class,id]",
    "div[_ngcontent-ng-c2805688136,class]",
    "bard-sidenav-content[_ngcontent-ng-c2805688136,_nghost-ng-c1490766265,aria-hidden]",
    "bard-sidenav-container[_ngcontent-ng-c2805688136,_nghost-ng-c2203819265]",
    "side-navigation-v2[_ngcontent-ng-c3865595409,class,_nghost-ng-c2805688136]",
    "main[_ngcontent-ng-c3865595409,class]",
    "chat-app[_ngcontent-ng-c3066404768,_nghost-ng-c3865595409,class,style]",
    "chat-app-orchestrator[id,ng-version,_nghost-ng-c3066404768]"
   ]
  }
 ],
 "firstSectionChain": [
  "section[aria-label,data-test-id,class,style]",
  "div[class]",
  "div[id,class]",
  "div[class,style]",
  "article[aria-label,class]",
  "div[role,class,style,data-has-overflow-y,data-overflow-y-start]"
 ],
 "chatIdFoundIn": [
  {
   "el": "a",
   "attr": "href",
   "inConversation": false
  },
  {
   "el": "a",
   "attr": "data-conversation-id",
   "inConversation": false
  },
  {
   "el": "button",
   "attr": "data-conversation-id",
   "inConversation": false
  }
 ],
 "chatIdHits": 3
}
```

### 02-timeline-send.json

```json
{
 "label": "send",
 "note": "tails are the last 6 characters, as the script prints them",
 "states (t chat sections ports lastStatus lastTurnId)": [
  "0  0 1  ",
  "161  2 1 pending ",
  "691 7d6a41 2 1 streaming ",
  "3763 7d6a41 2 1 streaming 16e06e",
  "9732 7d6a41 2 1 settled 16e06e"
 ],
 "events": [
  {
   "kind": "added",
   "t": 161,
   "testId": "user-query",
   "status": null
  },
  {
   "kind": "added",
   "t": 161,
   "testId": "model-response",
   "status": "pending"
  },
  {
   "kind": "attr",
   "t": 690,
   "el": "section",
   "attr": "data-turn-status",
   "from": "ending",
   "to": "eaming"
  },
  {
   "kind": "attr",
   "t": 9732,
   "el": "div",
   "attr": "data-highlight-to-ask-turn-id",
   "from": null,
   "to": "\",\"1\"]"
  },
  {
   "kind": "attr",
   "t": 9732,
   "el": "section",
   "attr": "data-turn-status",
   "from": "eaming",
   "to": "ettled"
  }
 ],
 "answersBefore": []
}
```

### 03-timeline-stop.json

```json
{
 "label": "stop",
 "note": "tails are the last 6 characters",
 "states (t chat sections ports lastStatus lastTurnId)": [
  "0  0 1  ",
  "127  2 1 pending ",
  "519 990a5e 2 1 streaming ",
  "2136 990a5e 2 1 streaming ac7542",
  "7826 990a5e 2 1 settled ac7542"
 ],
 "events": [
  {
   "kind": "added",
   "t": 127,
   "testId": "user-query",
   "status": null
  },
  {
   "kind": "added",
   "t": 127,
   "testId": "model-response",
   "status": "pending"
  },
  {
   "kind": "attr",
   "t": 519,
   "el": "section",
   "attr": "data-turn-status",
   "from": "ending",
   "to": "eaming"
  },
  {
   "kind": "attr",
   "t": 7826,
   "el": "div",
   "attr": "data-highlight-to-ask-turn-id",
   "from": null,
   "to": "\",\"1\"]"
  },
  {
   "kind": "attr",
   "t": 7826,
   "el": "section",
   "attr": "data-turn-status",
   "from": "eaming",
   "to": "ettled"
  }
 ],
 "answersBefore": [],
 "after stop (Claude's own checks, no chat text)": {
  "answer ends mid-word; Gemini shows a 'You stopped this response' divider": true,
  "final data-turn-status of the stopped turn": "settled (same as a finished answer)",
  "divider element": "div[data-suppress-highlight-to-ask][role=status] > span, INSIDE [data-model-response-turn-id] (the answer body), inside section[data-test-id=model-response]",
  "data-suppress-highlight-to-ask elements on the page": 1,
  "wrapper around the newest exchange": "div[data-testid=latest-turn-exchange] (1 on the page)",
  "data-stream-chunk elements in the stopped answer": 792
 }
}
```

### 04-sources.json

```json
{
 "fixture": "gemini-app-2026-12-sources.html (66,528 chars), saved after the answer settled",
 "source chips (Claude's own checks, no chat text)": {
  "inline citation chips": "9 per answer here; span[data-hide-from-message-actions] > button[aria-expanded,type,data-base-ui-click-trigger,...] with aria-label 'View source details for citation…' and short visible text (a site name, e.g. 8 chars). They sit INSIDE the answer paragraphs: p[dir] > span[data-stream-block] > span[data-hide-from-message-actions] > button, inside [data-model-response-turn-id].",
  "plain links in the answer": "5 a[data-test-id=inline-prose-link][rel][target] inside p > span > span",
  "data-hide-from-message-actions": "looks like Gemini's own marker for 'not part of the message text' (likely what Copy skips)"
 }
}
```

### 05-chip.json

```json
{
 "fixture": "gemini-app-chip-2026-12.html (1,507 chars), candidate i=0",
 "probe table (one-line selection, 26 chars, normal window, Gemini dark theme)": [
  {
   "i": 0,
   "el": "div[data-open,data-side,data-align,id,role,tabindex,data-base-ui-focusable,aria-label,class,style]",
   "labels": "Selected text actions / Ask Gemini about highlighted text",
   "position": "static",
   "appearedMsAfterMouseup": 442,
   "fromSelLeft": 26,
   "fromSelTop": 29,
   "fromSelBottom": 8,
   "fromEndRight": -158,
   "w": 132,
   "h": 48,
   "selLines": 1
  },
  {
   "i": 1,
   "el": "div[data-open,data-side,data-align,role,class,style]",
   "labels": "Selected text actions / Ask Gemini about highlighted text",
   "position": "absolute",
   "appearedMsAfterMouseup": 442,
   "fromSelLeft": 26,
   "fromSelTop": 29,
   "fromSelBottom": 8,
   "fromEndRight": -158,
   "w": 132,
   "h": 48,
   "selLines": 1
  }
 ],
 "where it lives": "OUTSIDE the conversation: body > div[id][data-base-ui-portal] > div[role=presentation][data-side=bottom][data-align=center][data-open] > div[role=toolbar][aria-label][data-base-ui-focusable][data-side=bottom][data-align=center][data-open] (a portal, a direct child of <body>; not inside [data-highlight-to-ask-host])",
 "values": {
  "role": "toolbar",
  "data-side": "bottom",
  "data-align": "center"
 },
 "seen live": "Gloss-AI's Explain button was drawn ON TOP of this chip (same spot, 8 px under the selection); the old highlight-to-ask-menu avoidance no longer matches it",
 "not done": "only one selection size/theme was probed (one line, dark theme, wide window); top/bottom-of-window, multi-line, 560 px and light theme were not repeated"
}
```

### 06a-timeline-regenerate.json

```json
{
 "label": "regenerate",
 "note": "tails are the last 6 characters",
 "states (t chat sections ports lastStatus lastTurnId)": [
  "0 6722b5 6 1 settled 724a8f",
  "208 6722b5 6 1 pending ",
  "901 6722b5 6 1 streaming ",
  "9965 6722b5 6 1 streaming 6e2503",
  "11107 6722b5 6 1 settled 6e2503"
 ],
 "events": [
  {
   "kind": "removed",
   "t": 208,
   "testId": "user-query",
   "status": null
  },
  {
   "kind": "removed",
   "t": 208,
   "testId": "model-response",
   "status": "settled"
  },
  {
   "kind": "added",
   "t": 208,
   "testId": "user-query",
   "status": null
  },
  {
   "kind": "added",
   "t": 208,
   "testId": "model-response",
   "status": "pending"
  },
  {
   "kind": "attr",
   "t": 901,
   "el": "section",
   "attr": "data-turn-status",
   "from": "ending",
   "to": "eaming"
  },
  {
   "kind": "attr",
   "t": 11107,
   "el": "div",
   "attr": "data-highlight-to-ask-turn-id",
   "from": null,
   "to": "\",\"1\"]"
  },
  {
   "kind": "attr",
   "t": 11107,
   "el": "section",
   "attr": "data-turn-status",
   "from": "eaming",
   "to": "ettled"
  }
 ],
 "answersBefore": [
  {
   "id": "d1d55c",
   "sameNode": true,
   "stillConnected": true,
   "idNowOnAnotherNode": false
  },
  {
   "id": "b9f5dc",
   "sameNode": true,
   "stillConnected": true,
   "idNowOnAnotherNode": false
  },
  {
   "id": "724a8f",
   "sameNode": false,
   "stillConnected": false,
   "idNowOnAnotherNode": false
  }
 ],
 "note2": "Redo button: [data-testid=response-regenerate-button], aria-label 'Redo'; only the latest answer has an action bar on screen (1 such button on the page). Redo REMOVES the last user-query AND model-response sections and adds new ones; the new answer gets a new id (724a8f -> 6e2503). Older answers keep the same nodes."
}
```

### 06b-timeline-edit.json

```json
{
 "label": "edit",
 "note": "tails are the last 6 characters",
 "states (t chat sections ports lastStatus lastTurnId)": [
  "0 6722b5 6 1 settled 6e2503",
  "186 6722b5 6 1 pending ",
  "1037 6722b5 6 1 streaming ",
  "3776 6722b5 6 1 streaming 31d485",
  "4546 6722b5 6 1 settled 31d485"
 ],
 "events (kind t what status/to)": [
  "removed 186 user-query ",
  "removed 186 model-response settled",
  "added 186 user-query ",
  "added 186 model-response pending",
  "attr 1037 data-turn-status eaming",
  "attr 4546 data-highlight-to-ask-turn-id \",\"2\"]",
  "attr 4546 data-turn-status ettled"
 ],
 "answersBefore (id sameNode stillConnected idNowOnAnotherNode)": [
  "d1d55c true true false",
  "b9f5dc true true false",
  "6e2503 false false false"
 ],
 "note2": "Edit prompt: [data-testid=user-turn-edit-button] (aria-label 'Edit prompt'), next to [data-testid=user-turn-copy-button] inside [data-testid=user-turn-actions]. Same pattern as Redo: the last question and answer sections are removed and new ones added; new answer id. data-highlight-to-ask-turn-id's tail ends in \"2\"] this time (it ended in \"1\"] for first answers) — it seems to carry the version number. After Redo Gemini shows a '2 / 2' version switcher on the answer."
}
```

### 06c-timeline-rerender.json

```json
{
 "label": "rerender (sent 'thanks' in the content chat)",
 "note": "tails are the last 6 characters",
 "states (t chat sections ports lastStatus lastTurnId)": [
  "1 6722b5 6 1 settled 31d485",
  "236 6722b5 8 1 pending ",
  "676 6722b5 8 1 streaming ",
  "7626 6722b5 8 1 streaming 896aaf",
  "7997 6722b5 8 1 settled 896aaf"
 ],
 "events (kind t what status/to)": [
  "added 236 user-query ",
  "added 236 model-response pending",
  "attr 675 data-turn-status eaming",
  "attr 7997 data-highlight-to-ask-turn-id \",\"1\"]",
  "attr 7997 data-turn-status ettled"
 ],
 "answersBefore (id sameNode stillConnected idNowOnAnotherNode)": [
  "d1d55c true true false",
  "b9f5dc true true false",
  "31d485 true true false"
 ],
 "result": "F9: sending a new message KEEPS every older answer element (same nodes, still connected). Nothing old is removed or redrawn; two sections are appended."
}
```

### 06d-timeline-switch.json

```json
{
 "switch (content chat 6722b5 -> maps chat 7d6a41)": {
  "states (t chat sections ports lastStatus lastTurnId)": [
   "0 6722b5 8 1 settled 896aaf",
   "429 7d6a41 0 1  ",
   "901 7d6a41 2 1 settled 16e06e"
  ],
  "events": [
   "removed 429 user-query ",
   "removed 429 model-response settled",
   "removed 429 user-query ",
   "removed 429 model-response settled",
   "removed 429 user-query ",
   "removed 429 model-response settled",
   "removed 429 user-query ",
   "removed 429 model-response settled",
   "added 901 user-query ",
   "added 901 model-response settled"
  ],
  "answersBefore (id sameNode stillConnected idNowOnAnotherNode)": [
   "d1d55c false false false",
   "b9f5dc false false false",
   "31d485 false false false",
   "896aaf false false false"
  ],
  "note": "the 50 ms sampler saw the new address and 0 sections in the same sample; the order inside that window is not resolved by this recording"
 },
 "switch back (maps chat 7d6a41 -> content chat 6722b5), with an extra history hook": {
  "states (t chat sections ports lastStatus lastTurnId)": [
   "0 7d6a41 2 1 settled 16e06e",
   "402 6722b5 8 1 settled 896aaf"
  ],
  "answersBefore (id sameNode stillConnected)": [
   "16e06e false false"
  ],
  "nav (history.pushState wrapped; MutationObserver on body; t in ms)": [
   {
    "ev": "pushState before",
    "t": 247,
    "chat": "7d6a41",
    "sections": 2
   },
   {
    "ev": "pushState after",
    "t": 247.5,
    "chat": "6722b5",
    "sections": 2
   },
   {
    "ev": "mutation",
    "t": 433.4,
    "chat": "6722b5",
    "sectionsNow": 8,
    "removedNodesWithTurns": 1,
    "addedNodesWithTurns": 1
   }
  ],
  "result": "YES: the address changes first (pushState at 247 ms) and the OLD chat's turns stay on the page for ~186 ms under the NEW address, until one mutation swaps the whole turn list (old container removed, new one added, 433 ms). The second switch (to an already-visited chat) also showed the old turns removed in the same batch as the new ones were added; the first switch had an empty gap (0 sections) from 429 to 901 ms while the new chat loaded."
 },
 "third switch (content chat -> maps chat), which node is swapped": {
  "log": [
   {
    "kind": "removed",
    "t": 368,
    "node": "article[aria-label]",
    "turnsInside": 8,
    "parent": "div[role,data-has-overflow-y,data-overflow-y-start]"
   },
   {
    "kind": "added",
    "t": 369,
    "node": "article[aria-label]",
    "turnsInside": 2,
    "parent": "div[role,data-has-overflow-y,data-overflow-y-start]"
   }
  ],
  "result": "the whole <article> (the turn list) is replaced by a NEW article node on a switch; its parent div[role][data-has-overflow-y] (inside [data-chat-scrollport]) stays. A guard can treat 'the article node changed since the address changed' as 'the page now shows the new chat'."
 }
}
```

### 06e-reload.json

```json
{
 "label": "reload (a fresh page load of the content chat the next morning; my tab had been closed overnight)",
 "answer id tails before (end of 6b)": [
  "d1d55c",
  "b9f5dc",
  "31d485"
 ],
 "answer id tails after the fresh load": [
  "d1d55c",
  "b9f5dc",
  "31d485"
 ],
 "result": "answer ids are the SAME after a reload",
 "__gcStructure after load": {
  "counts": {
   "scrollports": 1,
   "articles": 1,
   "sections": 6,
   "responseTurnIds": 3,
   "userBubbles": 3,
   "oldLayout": {
    "infiniteScroller": 0,
    "modelResponse": 0,
    "userQuery": 0,
    "messageContent": 0
   }
  },
  "statuses": {
   "user-query:null": 3,
   "model-response:settled": 3
  },
  "portSections": [
   6
  ],
  "chatIdFoundIn": [
   {
    "el": "a",
    "attr": "href",
    "inConversation": false
   },
   {
    "el": "a",
    "attr": "data-conversation-id",
    "inConversation": false
   },
   {
    "el": "a",
    "attr": "href",
    "inConversation": false
   },
   {
    "el": "button",
    "attr": "data-conversation-id",
    "inConversation": false
   }
  ],
  "chatIdHits": 4
 },
 "note": "the separate 2-second __gcStart('reload-ids') recording was not needed: the ids were read directly right after the load"
}
```

### 07-long-chat.json

```json
{
 "chat": "a throwaway 12-turn chat (twelve 'Write a 120-word paragraph about <landform>' prompts)",
 "structure probe": [
  {
   "where": "bottom",
   "scrollTop": 4920,
   "scrollHeight": 5559,
   "sections": 24,
   "responseTurnIds": 12,
   "userBubbles": 12,
   "statuses": {
    "user-query:null": 12,
    "model-response:settled": 12
   },
   "sectionsWithEmptyInnerText": 17,
   "chatIdHits": 3,
   "oldLayout": "all 0"
  },
  {
   "where": "top",
   "scrollTop": 0,
   "scrollHeight": 5559,
   "sections": 24,
   "responseTurnIds": 12,
   "userBubbles": 12,
   "statuses": {
    "user-query:null": 12,
    "model-response:settled": 12
   },
   "sectionsWithEmptyInnerText": 14,
   "chatIdHits": 3
  },
  {
   "where": "bottom again",
   "scrollTop": 4920,
   "scrollHeight": 5559,
   "sections": 24,
   "responseTurnIds": 12,
   "userBubbles": 12,
   "statuses": {
    "user-query:null": 12,
    "model-response:settled": 12
   },
   "sectionsWithEmptyInnerText": 17,
   "chatIdHits": 3
  }
 ],
 "result 1": "turns are NOT unmounted: all 24 sections stay in the DOM wherever you scroll.",
 "result 2 (important)": "every section[data-test-id] has computed content-visibility: auto. Sections out of view are not rendered, so their innerText is EMPTY while textContent still holds the full text. Per-section sample at the bottom (index, u/m, innerText length, textContent length, top, height): '0 u 0 59 -4864 116', '1 m 0 840 -4740 292', ... '16 u 0 58 -1328 116', '17 m 971 966 -1204 316', '18 u 58 55 -880 116'. Anything read with innerText, getClientRects or other layout-based APIs gets nothing for off-screen turns. Read text with textContent / a text walker, and treat layout reads of off-screen turns as unavailable.",
 "sending while an answer streams": "typing then Enter while Gemini is still answering does NOT send; the text stays in the box (seen twice while setting this chat up)."
}
```
