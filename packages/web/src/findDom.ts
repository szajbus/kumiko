/**
 * Finding text in a pane's elements (Cmd+F), with the matches highlighted by the CSS Custom Highlight API, which marks
 * text without changing the page. `searchDom` and `showMatches` are self-contained on purpose, as is `locate`: an HTML
 * artifact's frame runs them too, from their source (`FRAME_FIND`), since the app can't reach into the frame's page.
 */
import { locate } from "./find";

/**
 * The ranges of `root`'s visible text that match `query`. Text in hidden or transparent elements (a turn's folded
 * work), in a closed <details> and in anything marked `data-find-skip` (the find bar itself) is left out; text the browser only skips painting, below
 * `content-visibility: auto`, counts. Between blocks (paragraphs, list items, cells) the texts don't run together.
 */
export function searchDom(root: Node, query: string, locateFn: typeof locate): Range[] {
  const doc = root.ownerDocument ?? (root as Document);
  // Elements whose text isn't the page's own: scripts, styles, and the find bar.
  const kept = new Map<Element, boolean>();
  const keeps = (el: Element | null): boolean => {
    if (!el || el === root) return true;
    let k = kept.get(el);
    if (k === undefined) {
      const tag = el.tagName;
      k = tag !== "SCRIPT" && tag !== "STYLE" && tag !== "NOSCRIPT" && tag !== "TEMPLATE" && !(el as HTMLElement).dataset?.findSkip && keeps(el.parentElement);
      kept.set(el, k);
    }
    return k;
  };
  // Asked of the text's own element only: it takes its ancestors into account, and an ancestor can be
  // `visibility: hidden` with this element visible in it.
  const visible = new Map<Element, boolean>();
  const shows = (el: Element | null): boolean => {
    if (!el) return true;
    let v = visible.get(el);
    if (v === undefined) {
      v = keeps(el) && (typeof el.checkVisibility !== "function" || el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      visible.set(el, v);
    }
    return v;
  };
  // In a closed <details>, out of its summary: the browser hides it without a style to tell by.
  const folded = (n: Node): boolean => {
    for (let c: Node = n, p = n.parentElement; p && c !== root; c = p, p = p.parentElement) {
      if (p.tagName === "DETAILS" && !(p as HTMLDetailsElement).open && (c as Element).tagName !== "SUMMARY") return true;
    }
    return false;
  };
  // The block a text is in: a match doesn't run from one into another.
  const blocks = new Map<Element, Element | null>();
  const blockOf = (el: Element | null): Element | null => {
    if (!el || el === root) return null;
    let b = blocks.get(el);
    if (b === undefined) {
      const d = doc.defaultView?.getComputedStyle(el).display ?? "block";
      b = !d.startsWith("inline") && d !== "contents" ? el : blockOf(el.parentElement);
      blocks.set(el, b);
    }
    return b;
  };
  const nodes: Text[] = [];
  const texts: string[] = [];
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let block: Element | null | undefined;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data || !shows(t.parentElement) || folded(t)) continue;
    const b = blockOf(t.parentElement);
    if (block !== undefined && b !== block) {
      // A break no query has (it's a control character) between blocks.
      nodes.push(doc.createTextNode(""));
      texts.push("\u0000");
    }
    block = b;
    nodes.push(t);
    texts.push(t.data);
  }
  return locateFn(texts, query).map((m) => {
    const r = doc.createRange();
    r.setStart(nodes[m.start[0]], m.start[1]);
    r.setEnd(nodes[m.end[0]], m.end[1]);
    return r;
  });
}

/**
 * Highlights `ranges` in their document, `current` more strongly, and scrolls it to the middle of its scroller if it
 * isn't in view. No ranges clears the highlights.
 */
export function showMatches(doc: Document, ranges: readonly Range[], current: number, scroll: boolean): void {
  const view = doc.defaultView as (Window & { CSS?: { highlights?: Map<string, object> }; Highlight?: new (...r: Range[]) => object }) | null;
  const registry = view?.CSS?.highlights;
  const H = view?.Highlight;
  if (registry && H) {
    if (ranges.length) {
      registry.set("kumiko-find", new H(...ranges));
      const cur = ranges[current];
      if (cur) registry.set("kumiko-find-current", new H(cur));
      else registry.delete("kumiko-find-current");
    } else {
      registry.delete("kumiko-find");
      registry.delete("kumiko-find-current");
    }
  }
  const cur = ranges[current];
  if (!scroll || !cur) return;
  const el = cur.startContainer.parentElement;
  if (!el) return;
  let scroller: Element | null = null;
  for (let p = el.parentElement; p && !scroller; p = p.parentElement) {
    const st = view?.getComputedStyle(p);
    if (st && /(auto|scroll)/.test(st.overflowY + st.overflowX) && (p.scrollHeight > p.clientHeight || p.scrollWidth > p.clientWidth)) scroller = p;
  }
  // In view, clear of the find bar over the scroller's top: left where it is.
  const BAR = 48;
  const box = scroller ? scroller.getBoundingClientRect() : { top: 0, left: 0, bottom: view?.innerHeight ?? 0, right: view?.innerWidth ?? 0, width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 };
  const seen = (r: DOMRect) => r.height > 0 && r.top >= box.top + BAR && r.bottom <= box.bottom && r.left >= box.left && r.right <= box.right;
  if (seen(cur.getBoundingClientRect())) return;
  // To the middle by its element first, which lays out what `content-visibility` skipped; then by the match itself,
  // as the element may be taller than its scroller (a long code block).
  el.scrollIntoView({ block: "center", inline: "nearest" });
  const r = cur.getBoundingClientRect();
  if (!scroller || seen(r)) return;
  const b = scroller.getBoundingClientRect();
  if (r.top < b.top + BAR || r.bottom > b.bottom) scroller.scrollTop += r.top - b.top - (b.height - r.height) / 2;
  if (r.left < b.left || r.right > b.right) scroller.scrollLeft += r.left - b.left - (b.width - r.width) / 2;
}

/** How matches look, in the app and in an HTML artifact's frame. */
export const FIND_STYLE =
  "::highlight(kumiko-find){background-color:rgba(240,200,80,.35);color:inherit}::highlight(kumiko-find-current){background-color:#f0a030;color:#111}";

/** What the app sends an HTML artifact's frame: find `query` and go `step` matches on (0: the first, again). */
export interface FrameFindRequest {
  query: string;
  step: number;
}

/** And what the frame answers: how many matches, and which is current (-1 for none); or that Cmd+F was pressed in it. */
export type FrameFindReply = { count: number; current: number } | { open: true };

/**
 * The script an HTML artifact's frame runs for finding, put in its page with the page's policy. It takes requests from
 * the app only (its parent), and tells it when Cmd+F is pressed in the page, which the app wouldn't otherwise hear of.
 */
export const FRAME_FIND = `<script>(${frameFinder.toString()})(${searchDom.toString()},${showMatches.toString()},${locate.toString()},${JSON.stringify(FIND_STYLE)})</script>`;

function frameFinder(search: typeof searchDom, show: typeof showMatches, loc: typeof locate, style: string) {
  let ranges: Range[] = [];
  let query = "";
  let current = -1;
  const reply = (m: unknown) => parent.postMessage({ kumikoFind: m }, "*");
  addEventListener("message", (e) => {
    if (e.source !== parent) return;
    const req = (e.data as { kumikoFind?: { query?: unknown; step?: unknown } } | null)?.kumikoFind;
    if (!req || typeof req.query !== "string" || typeof req.step !== "number") return;
    if (!document.getElementById("kumiko-find-style")) {
      const s = document.createElement("style");
      s.id = "kumiko-find-style";
      s.textContent = style;
      document.head.appendChild(s);
    }
    if (req.query !== query || req.step === 0) {
      query = req.query;
      ranges = query && document.body ? search(document.body, query, loc) : [];
      current = ranges.length ? 0 : -1;
    } else if (ranges.length) {
      current = (current + req.step + ranges.length) % ranges.length;
    }
    show(document, ranges, current, Boolean(query));
    reply({ count: ranges.length, current });
  });
  addEventListener(
    "keydown",
    (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === "KeyF") {
        e.preventDefault();
        reply({ open: true });
      }
    },
    true,
  );
}
