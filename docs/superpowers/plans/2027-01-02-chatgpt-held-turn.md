# ChatGPT held turn: no false conflict when a selection keeps a turn mounted

A bug fix to the released extension, on branch `fix/chatgpt-held-turn` from `main`. Found 2026-12-30.
The branch also carries one unrelated small fix: thinking text (`thought: true`) in the Gemini API's stream.

## The bug

`TurnSequence.observe` (v8) assumes the turns mounted at one moment are consecutive in the chat. That is not
always true: **ChatGPT keeps a turn mounted while a selection or a caret is in it**, also when the user scrolls far
away. The list then holds a far-off turn next to unrelated ones, for example turn 2 followed by turn 6.

What went wrong:

- **A false conflict.** Turn 6 is known at another distance from turn 2, so it was called a reorder: the index was
  wiped and rebuilt from the messages on screen, with the sticky "this chat changed earlier" note.
- **Worse, a wrong neighbour.** The rebuild numbered that list as consecutive, so turns 2 and 6 became neighbours. A
  later highlight in turn 6 could be sent turn 2's answer as the message just before it.
- **A silent case.** If the turns after the held one are all new and their numbers are free, they were numbered as if
  they followed the held turn directly: no conflict, no warning.

The last two are the recurring failure mode in CLAUDE.md: a well-formed prompt with the wrong content, no error.

**Expected:** no false conflict and no index wipe; a real reorder or edit is still detected.

## Probe results (2026-12-30, live, a throwaway 8-turn chat)

`*` = a turn the selection touches, `c` = a turn holding only a caret. Numbers are the turns mounted, in page order.

| What was done | What the page held |
|---|---|
| No selection, 11 big jumps and 70 rapid scroll steps | every list consecutive, 0 breaks |
| Selection in turn 2, scrolling down | `1 2* 3 4 5 6`, then `2* 5 6 7 8`, then `2* 6 7 8` |
| Selection in turn 7, scrolling up | `1 7*` |
| Selection across turns 2 and 3 | both stay: `2* 3* 6 7 8` |
| A real click on text in turn 8 (a collapsed caret), then the mouse wheel | `2 3 4 8c`, with 3 false conflict warnings |
| Keyboard focus on a button in a turn | does NOT keep the turn mounted |

- The 21 rebuilds first blamed on quick jumps were most likely a left-over selection.
- **Nothing on the page marks the gap**: no element, no attribute.
- **Vertical distance between neighbouring turns:** 2 to 12 px when consecutive; 2254, 3310 and 5620 px at breaks.
- **After the selection is cleared the held turn stays mounted for a moment** (gone by the first check, at 54 ms). In
  that moment nothing on the page says it was held.

## Requirements (the user's five changes to the first design, 2026-12-30)

1. **"Held" means every turn the selection range touches,** including a collapsed caret.
2. **A held turn at the edge is NOT enough to split.** The most common use is: a new answer finishes, the user clicks or
   selects in it, and it is the last turn. It really does follow the turn above, so it must be numbered, indexed and
   explained with its normal nearby messages, with no "not connected" note. The same goes for a caret placed while
   the answer is still streaming.
3. **Geometry is allowed for one narrow job:** split only when a turn is held at the edge AND there is a large vertical
   gap next to it. Distance is never used to work out a number. The threshold needs a reason, since the numbers above
   come from one chat.
4. **Cover the moment after the selection clears, or moves to another turn,** while the old turn is still mounted.
5. **The first list ever seen may already be split:** only one part may become the base.

Tests for 1 to 5. A simpler rule that passes all of them may be proposed.

## Design

**1. The adapter cuts the mounted list into parts** (`src/sites/heldTurns.ts`, pure; `chatgpt.ts` supplies the facts).
There is a cut between two neighbouring turns when both hold:

- the vertical gap between them is at least `HELD_GAP_PX`;
- every turn from the cut to one end of the list is held ("held at the edge").

So `2* 3* | 6 7 8` and `2 3 4 | 8c` are cut, and a last turn that merely holds the caret is not. At most one part can
hold a turn that is not held: the part on screen, called the **main part**.

**2. Held** = touched by the selection now, or touched earlier and mounted ever since. That covers requirement 4 with no
timer: a released turn stays "held" until it leaves the page. It is harmless on its own, because a cut also needs the
gap. Touches are recorded on `selectionchange` too, so a selection that clears before the next read is not missed.

**3. `HELD_GAP_PX` = 48.** At a break the gap is the height of the turns that are missing, so it can never be smaller
than the shortest possible turn: a one-line question bubble, a one-line answer, and the spacing between them. The
threshold must sit between the spacing of consecutive turns (12 px at most in the probe) and that height (not
measured; estimated at 70 px or more). 48 is four times the largest spacing seen and well under a one-line turn. A few
thousand pixels, as in the probe, would be the wrong guide: a single short turn can be the only one missing.
Which way it fails: too low cuts a list that is consecutive, which costs a "not connected" part at worst, never a
wrong number; too high brings the false conflict back.

**4. `TurnSequence.observeParts(parts, main)` numbers each part on its own known turns.**

- One part: exactly `observe`, unchanged.
- A part with a known turn is numbered from it, by the same rules and with the same conflicts as today.
- A part with no known turn is detached: local numbers, nothing stored.
- Parts must come in chat order. If a later part's numbers are not all above an earlier part's, that is a conflict.
- On the first list ever, and after a conflict, only the main part becomes the base. The others are detached, so a held
  turn is never made a neighbour.

**5. Detached is per turn, not per window.** `getAllMessages` leaves out the turns with local numbers and keeps the rest.

**6. Nearby messages never cross a cut.** Turns missing between two parts always leave a hole in the slot numbers
(local numbers get one on purpose), so `getRecentMessages` walks up only while the next lower slot is on the page.

**Not changed:** the first design also accepted a gap between two known turns with no held turn there. That is dropped:
it contradicts requirement 3 ("split only when …"), and it would hide a turn that vanished from the middle. Without a cut
the list is still taken as consecutive, and a disagreement is still a loud conflict. The Gemini app is not touched.

## Tests

- **Cutting** (`heldTurns.test.ts`): every list of the probe; the last turn held with normal spacing is not cut; a gap with
  nothing held is not cut; a held turn in the middle is not cut off; a selection over every mounted turn; missing or
  useless geometry means no cut; just under and at the threshold.
- **Numbering** (`turnSequence.test.ts`): both parts known; the other part unknown; parts in the wrong order are a conflict; an
  edit inside a part is one conflict; the first list ever; a conflict while cut; no wipe over a whole scroll.
- **Adapter** (`chatgptHeldTurn.test.ts`, a page with the real nesting and given positions): requirements 1 to 5 end to end,
  which messages are indexed, the notes, and that nearby messages do not cross a cut.
- **Live:** the two reproductions on a throwaway chat, a new answer clicked in while it is written and after, a real edit, and
  the smallest gap around a one-line turn.

## Results (2027-01-02)

- Built as designed: `heldTurns.ts`, `TurnSequence.observeParts`, and the wiring in `chatgpt.ts`.
- Twelve rules were broken on purpose, one at a time (no gap needed, no held turn needed, no memory of earlier
  selections, every part a base, ...); each made at least one test fail.
- The real adapter was run in Chrome on a hand-built virtualized page with real selections: no false warning in any
  case, including one 70 px turn as the only one missing; a real edit gave exactly one.
- The live check on ChatGPT: see below.
- Seen in Chrome, unchanged from before: scrolling very fast can skip a window, so the turns below are "not
  connected" until a later scroll joins them. That is a missing connection, never a wrong number.

### Live check on ChatGPT (2027-01-02, Chrome, throwaway chat)

| Step | Result |
|---|---|
| 1. Spacing and heights of `[data-turn-key]` | every gap 12 px; heights 168 to 518 px, the shortest being the "ok" turn (each element holds a question and its answer) |
| 2. Selection in turn 2, scroll down | passed |
| 3. Selection, then a plain click, in turn 7, scroll up | passed |
| 4. Selection across turns 2 and 3 | passed |
| 5. The right neighbours in the prompt | passed: the question and the recent message came from just above the highlight, none from turn 2. The chat was small, so it was sent whole, and turn 2 was among the excerpts, as expected in full-chat mode |
| 6. Selection cleared, and moved | passed |
| 7. A selection in the newest answer | passed |
| 8. A click while the answer is being written | passed (the click was almost certainly during streaming) |
| 9. A real edit | **not tested**: ChatGPT now says an edit starts a new chat and leaves this one unchanged. Cancelled without sending |

In steps 2, 3, 4, 6 and 7 the selected turn was seen to stay mounted beside distant turns, with no `[gloss-ai]` console line at all.

`HELD_GAP_PX` = 48 fits: four times the 12 px spacing, and well under the shortest turn measured (168 px; the design had
estimated 70 px or more).

### An edit that opens a new chat (simulated, NOT confirmed live)

The real adapter was run on small hand-built pages (a throwaway test, not kept), in the different orders the page might switch
over. Which order ChatGPT really uses is not known, since no such edit has been sent.

| What the page shows | What Gloss does |
|---|---|
| New address, old chat still on screen | waits, reads nothing |
| Old and new chat ids mixed on the page | waits, reads nothing |
| New chat, the edited answer still being written | files it under the new chat, leaves out the unfinished turn |
| New chat, answer finished | reads it all; no warning, no "changed earlier" note |
| New chat with only a temporary id | files it under that temporary id, never the old chat |
| Copied turns keep the old chat's id | reads nothing until a reload |
| Back in the old chat | the same numbering, not rebuilt |
| An old-style edit inside the same chat | one warning, and the "changed earlier" note |

No case mixed the two chats, so no code was changed. The "this chat changed earlier" path stays: it catches any change to the
turns inside one chat, not only edits.
