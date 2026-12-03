/**
 * Finding text in a pane (Cmd+F): where a query matches in a pane's text. A plain module, without the DOM; findDom.ts
 * finds in the page with it.
 */

/** A match: from character `start[1]` of text `start[0]` to character `end[1]` of text `end[0]`, exclusive. */
export interface Match {
  start: [number, number];
  end: [number, number];
}

/**
 * Where `query` occurs in `texts` read one after another, ignoring case; a match can run from one text into the next,
 * as a word split by formatting is split into several text nodes. Matches don't overlap.
 */
export function locate(texts: readonly string[], query: string): Match[] {
  // Lowered per text; a text whose length lowering changes (a few characters do) is compared as it is, so offsets hold.
  const fold = (s: string) => {
    const l = s.toLowerCase();
    return l.length === s.length ? l : s;
  };
  const q = fold(query);
  if (!q) return [];
  const all = texts.map(fold).join("");
  // Where each text starts in `all`.
  const starts: number[] = [];
  let at = 0;
  for (const t of texts) {
    starts.push(at);
    at += t.length;
  }
  // The text a position falls in, and the offset in it; an end at a text's end stays in that text.
  const place = (pos: number, end: boolean): [number, number] => {
    let lo = 0;
    let hi = texts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] < pos || (!end && starts[mid] === pos)) lo = mid;
      else hi = mid - 1;
    }
    // Empty texts share a start with the next; a match starts in the one with characters.
    while (!end && lo < texts.length - 1 && texts[lo].length === pos - starts[lo]) lo++;
    return [lo, pos - starts[lo]];
  };
  const out: Match[] = [];
  for (let i = all.indexOf(q); i !== -1; i = all.indexOf(q, i + q.length)) {
    out.push({ start: place(i, false), end: place(i + q.length, true) });
  }
  return out;
}

/** Whether a key press asks to find (Cmd+F, Ctrl+F elsewhere). */
export const isFindKey = (e: { metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; code: string }) =>
  (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === "KeyF";
