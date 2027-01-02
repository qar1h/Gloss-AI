// Gives ChatGPT's turns positions. Pure — no DOM — so it is unit-tested.
//
// Why it exists: ChatGPT's page has no absolute index for a turn. Its only stable identity is
// `data-turn-key` (a UUID), and the number it labels turns with (`fallback-turn-N`) follows the
// render window, not the chat. What the page DOES guarantee (checked live, over a 27-turn chat:
// one chain, no conflicts) is that the turns mounted at one moment are consecutive in the chat, with one
// exception: a turn held by a selection (heldTurns.ts). The caller cuts such a list into parts.
// So positions are assigned in a session-stable frame from that adjacency, never from a label.
//
// The rules, in short:
//  - the first window seen is the base of the frame;
//  - a later window that contains a turn we already placed is numbered from it, by distance;
//  - a window that contains none is DETACHED: it gets window-local numbers, and nothing is
//    stored, because we cannot say where it sits relative to what is indexed;
//  - if a window disagrees with what we placed (a turn at another distance, or a different turn
//    wanting a slot someone else holds, as after an edit), that is a CONFLICT: the frame is
//    thrown away and the current window, which is the freshest truth, becomes the new base.
//    A conflict is never silent: `generation` and `conflictCount` are what the caller shows;
//  - a list cut into parts (`observeParts`) is numbered part by part, each from its own known turn. The
//    parts are never neighbours: what is missing between them leaves a hole in the numbers.
//
// `keepsEverything` (the Gemini app, v11 decision 9) is for a site whose page keeps every turn it
// has loaded, so a turn missing from a non-empty window is gone, not scrolled away:
//  - turns no longer in the window are forgotten, so a new turn may take a freed slot quietly
//    (a regenerate, or an edit with turns kept above it; the indexer rewrites the message by hash);
//  - a window that overlaps nothing known, on a non-empty frame, means the chat was replaced (an edit
//    of the first message): the frame restarts at the base with a new `generation` (stored rows are
//    wiped, including any below the base) but `conflictCount` is unchanged, so no note is shown;
//  - a known turn at another distance is still a loud conflict; an empty window still changes nothing;
//  - "on the page" means the whole page (`observe`'s `page`), not only the numbered window, which the
//    caller cuts at the first unfinished turn.

export type Role = 'user' | 'assistant';

/** The first slot of the frame. Lower slots are for turns discovered above the first window. */
export const BASE_SLOT = 5000;
/** Slots at or above this belong to detached windows. The frame never reaches it. */
export const LOCAL_BASE = 100_000;

/** A message's position: a user message is even, the assistant message of the same turn is the next odd one. */
export function positionOf(slot: number, role: Role): number {
  return slot * 2 + (role === 'assistant' ? 1 : 0);
}

/** True for a position that came from a detached window (not comparable with the indexed frame). */
export function isLocalPosition(position: number): boolean {
  return position >= LOCAL_BASE * 2;
}

export interface Observation {
  /** One slot per turn of the window passed in, same order. */
  slots: number[];
  /** True when `slots` are window-local: nothing of the window could be placed in the frame. */
  detached: boolean;
  /** True when this call threw the frame away because of a conflict. */
  reset: boolean;
  /** Plain-words description of the conflict, when `reset` is true. */
  conflict: string | null;
  /** Present (true) only with `keepsEverything`, when the frame restarted because the chat was replaced. */
  restarted?: true;
}

export interface TurnSequenceOptions {
  baseSlot?: number;
  /** The page keeps every turn it loads (the Gemini app). See the header. ChatGPT leaves it unset. */
  keepsEverything?: boolean;
}

export class TurnSequence {
  /** Number of times the frame was thrown away. Changes whenever stored positions stop being valid. */
  generation = 0;
  /** Conflicts seen over the life of this object; never reset, so a note can stay visible. */
  conflictCount = 0;

  private readonly baseSlot: number;
  private readonly keepsEverything: boolean;
  private readonly slotByTurn = new Map<string, number>();
  private readonly turnBySlot = new Map<number, string>();

  constructor(options: TurnSequenceOptions = {}) {
    this.baseSlot = options.baseSlot ?? BASE_SLOT;
    this.keepsEverything = options.keepsEverything ?? false;
  }

  slotOf(turnId: string): number | null {
    return this.slotByTurn.get(turnId) ?? null;
  }

  /**
   * Places `window`, the turns to number, in the frame.
   *
   * `page` (keepsEverything only; defaults to `window`) is every turn on the page in order, the
   * window being its start: the window is cut at the first unfinished turn, but the turns after the
   * cut are still the chat. So the anchor, the order check, what is forgotten and whether the chat
   * was replaced are judged on the page, while only the window is numbered. '' is a turn with no id
   * yet: it holds its place in the order and is never known. (v11 review, Important 2: judged on the
   * window alone, history loading above an unfinished turn restarted the frame and wiped the index.)
   */
  observe(window: readonly string[], page: readonly string[] = window): Observation {
    if (page.length < window.length || window.some((id, i) => page[i] !== id)) {
      throw new Error('TurnSequence.observe: the window must be a prefix of the page');
    }
    if (window.length === 0) return { slots: [], detached: false, reset: false, conflict: null };
    if (new Set(window).size !== window.length) return this.detach(window); // the same turn twice: do not trust it
    const named = page.filter((id) => id !== '');
    if (new Set(named).size !== named.length) return this.detach(window);

    const anchorIndex = page.findIndex((id) => id !== '' && this.slotByTurn.has(id));

    if (anchorIndex === -1) {
      if (this.slotByTurn.size === 0) return this.place(window, this.baseSlot) ?? this.detach(window);
      if (this.keepsEverything) return this.restart(window);
      return this.detach(window);
    }

    // With keepsEverything, a slot held by a turn that has left the page is free to take.
    const present = new Set(named);
    const holds = (holder: string): boolean => !this.keepsEverything || present.has(holder);

    const anchorSlot = this.slotByTurn.get(page[anchorIndex]!)!;
    const first = anchorSlot - anchorIndex;

    for (let i = 0; i < page.length; i++) {
      const id = page[i]!;
      const slot = first + i;
      const known = id === '' ? undefined : this.slotByTurn.get(id);
      if (known !== undefined && known !== slot) {
        return this.reseed(window, movedTurn(id, known, slot));
      }
      if (i >= window.length) continue; // below the cut: checked for order, never numbered
      const holder = this.turnBySlot.get(slot);
      if (known === undefined && holder !== undefined && holder !== id && holds(holder)) {
        return this.reseed(window, takenSlot(id, holder, slot));
      }
    }

    const placed = this.place(window, first);
    if (!placed) return this.detach(window);
    if (this.keepsEverything) this.forgetAllBut(present);
    return placed;
  }

  /**
   * Places a list that is cut into parts: each part is consecutive, and turns are missing between them.
   * `main` is the part on screen. With one part this is exactly `observe`.
   *
   *  - A part with a known turn is numbered from it, under the same checks as a window of its own.
   *  - A part with none gets window-local slots and is not stored: how many turns are missing is unknown.
   *  - The parts are in chat order, so their numbers must be too; if not, that is a conflict.
   *  - On an empty frame, and after a conflict, only the main part becomes the base.
   *
   * Not for `keepsEverything`, whose page never drops a turn from the middle.
   */
  observeParts(parts: readonly (readonly string[])[], main: number): Observation {
    const list = parts.flat();
    if (parts.length < 2) return this.observe(list);
    if (new Set(list).size !== list.length) return this.detach(list);
    if (this.slotByTurn.size === 0) return this.placeOnly(parts, main);

    const firsts: (number | null)[] = [];
    let above = -1; // the last slot of the nearest placed part above
    for (const part of parts) {
      const anchorIndex = part.findIndex((id) => this.slotByTurn.has(id));
      if (anchorIndex === -1) {
        firsts.push(null);
        continue;
      }
      const first = this.slotByTurn.get(part[anchorIndex]!)! - anchorIndex;
      const conflict =
        this.conflictIn(part, first) ??
        (first <= above ? `turn ${short(part[0]!)} is below turns that were after it (the turns are in a different order)` : null);
      if (conflict) return this.reseedFrom(conflict, () => this.placeOnly(parts, main));
      if (first < 0 || first + part.length - 1 >= LOCAL_BASE) return this.detach(list);
      firsts.push(first);
      above = first + part.length - 1;
    }
    return this.placeParts(parts, firsts);
  }

  /** What in `part`, numbered from `first`, disagrees with the frame; null when nothing does. */
  private conflictIn(part: readonly string[], first: number): string | null {
    for (let i = 0; i < part.length; i++) {
      const slot = first + i;
      const known = this.slotByTurn.get(part[i]!);
      if (known !== undefined && known !== slot) return movedTurn(part[i]!, known, slot);
      const holder = this.turnBySlot.get(slot);
      if (known === undefined && holder !== undefined) return takenSlot(part[i]!, holder, slot);
    }
    return null;
  }

  /** Places the main part at the base of an empty frame, and nothing else. */
  private placeOnly(parts: readonly (readonly string[])[], main: number): Observation {
    return this.placeParts(parts, parts.map((_, p) => (p === main ? this.baseSlot : null)));
  }

  /** Stores each part at its first slot; a null one gets local slots, with a hole between the parts. */
  private placeParts(parts: readonly (readonly string[])[], firsts: readonly (number | null)[]): Observation {
    let local = LOCAL_BASE;
    const slots = parts.flatMap((part, p) => {
      const placed = firsts[p] == null ? null : this.place(part, firsts[p]!);
      if (placed) return placed.slots;
      const own = part.map((_, i) => local + i);
      local += part.length + 1;
      return own;
    });
    return { slots, detached: slots.every((s) => s >= LOCAL_BASE), reset: false, conflict: null };
  }

  /** Forgets every turn not in `present`; a slot already re-taken by a present turn keeps it. */
  private forgetAllBut(present: ReadonlySet<string>): void {
    for (const [id, slot] of [...this.slotByTurn]) {
      if (present.has(id)) continue;
      this.slotByTurn.delete(id);
      if (this.turnBySlot.get(slot) === id) this.turnBySlot.delete(slot);
    }
  }

  /** keepsEverything only: the chat was replaced. New generation (rows wiped), no conflict, no note. */
  private restart(window: readonly string[]): Observation {
    this.slotByTurn.clear();
    this.turnBySlot.clear();
    this.generation++;
    const placed = this.place(window, this.baseSlot);
    return placed ? { ...placed, restarted: true } : { ...this.detach(window), restarted: true };
  }

  /** Stores `window` starting at `first`, or returns null if that would leave the frame's range. */
  private place(window: readonly string[], first: number): Observation | null {
    if (first < 0 || first + window.length - 1 >= LOCAL_BASE) return null;
    window.forEach((id, i) => {
      this.slotByTurn.set(id, first + i);
      this.turnBySlot.set(first + i, id);
    });
    return { slots: window.map((_, i) => first + i), detached: false, reset: false, conflict: null };
  }

  private detach(window: readonly string[]): Observation {
    return { slots: window.map((_, i) => LOCAL_BASE + i), detached: true, reset: false, conflict: null };
  }

  private reseed(window: readonly string[], conflict: string): Observation {
    // If the window cannot even fit the frame: still report the reset, and leave the frame empty.
    return this.reseedFrom(conflict, () => this.place(window, this.baseSlot) ?? this.detach(window));
  }

  /** Throws the frame away because of a conflict, and starts the new one with `placeBase`. */
  private reseedFrom(conflict: string, placeBase: () => Observation): Observation {
    this.slotByTurn.clear();
    this.turnBySlot.clear();
    this.generation++;
    this.conflictCount++;
    return { ...placeBase(), reset: true, conflict };
  }
}

function movedTurn(id: string, known: number, slot: number): string {
  return `turn ${short(id)} was at slot ${known} but this window puts it at slot ${slot} (the turns are in a different order)`;
}

function takenSlot(id: string, holder: string, slot: number): string {
  return `turn ${short(id)} sits where turn ${short(holder)} was at slot ${slot} (the chat changed here, for example an edit)`;
}

function short(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}
