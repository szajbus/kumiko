import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { locate } from "./find";
import { searchDom, showMatches, type FrameFindReply } from "./findDom";

interface Props {
  /** The pane to find in: its element in the window. */
  pane: HTMLElement;
  /** Changes each time Cmd+F is pressed for this pane, which takes the user back to the box, its text selected. */
  focus: number;
  onClose(): void;
}

type Webview = HTMLElement & {
  findInPage(text: string, opts?: { forward?: boolean; findNext?: boolean }): number;
  stopFindInPage(action: "clearSelection" | "keepSelection" | "activateSelection"): void;
};

/** What a pane shows, as finding goes: a page in a <webview>, an HTML artifact's frame, or the app's own elements. */
type Target = { kind: "webview"; el: Webview } | { kind: "frame"; el: HTMLIFrameElement } | { kind: "dom"; root: Element };

function targetOf(pane: HTMLElement): Target {
  const webview = pane.querySelector("webview[data-preview]") as Webview | null;
  if (webview?.findInPage) return { kind: "webview", el: webview };
  const frame = pane.querySelector<HTMLIFrameElement>("iframe.artifact-frame");
  if (frame) return { kind: "frame", el: frame };
  return { kind: "dom", root: pane.querySelector("[data-find-root]") ?? pane };
}

/** The last query, which the bar opens with, in any pane, as a browser's does. */
let remembered = "";

/** The pane's header, which the bar sits below. */
const HEAD = ".artifact-head, .rv-head, .tasks-head";

/**
 * The find bar of a pane (Cmd+F): finds as the user types, Enter and Shift+Enter (or Cmd+G and Cmd+Shift+G) go to the
 * next and previous match, and Escape closes it. The app's own elements are searched here, and followed as they change
 * (the chat as Claude writes); a page in a <webview> with Electron's find, and an HTML artifact's frame by its script.
 */
export function FindBar({ pane, focus, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(remembered);
  const [found, setFound] = useState<{ count: number; current: number }>({ count: 0, current: -1 });
  const [top, setTop] = useState(8);
  // The DOM's matches, and which is current; kept out of state, as Ranges aren't for rendering.
  const ranges = useRef<Range[]>([]);
  const current = useRef(-1);
  const target = useRef<Target>(undefined);
  const queryRef = useRef("");
  queryRef.current = query;

  /** Finds again (`step` 0: from the start) or goes `step` matches on; `scroll` brings the current match into view. */
  const run = (step: number, scroll = true) => {
    const q = queryRef.current;
    const t = targetOf(pane);
    const before = target.current;
    // Moved from one kind of content to another (the source of a page shown instead of it): the old one is cleared.
    if (before && (before.kind !== t.kind || ("el" in before && "el" in t && before.el !== t.el))) clear(before);
    target.current = t;
    if (t.kind === "webview") {
      if (!q) {
        clear(t);
        setFound({ count: 0, current: -1 });
      } else {
        try {
          t.el.findInPage(q, { forward: step >= 0, findNext: step === 0 });
        } catch {
          // A <webview> that hasn't attached yet can't find.
        }
      }
      return;
    }
    if (t.kind === "frame") {
      t.el.contentWindow?.postMessage({ kumikoFind: { query: q, step } }, "*");
      if (!q) setFound({ count: 0, current: -1 });
      return;
    }
    if (step === 0 || !ranges.current.length) {
      ranges.current = q ? searchDom(t.root, q, locate) : [];
      current.current = ranges.current.length ? 0 : -1;
    } else {
      const n = ranges.current.length;
      current.current = (current.current + step + n) % n;
    }
    showMatches(document, ranges.current, current.current, scroll);
    setFound({ count: ranges.current.length, current: current.current });
  };
  const runRef = useRef(run);
  runRef.current = run;

  // Opened with the last query: its matches show at once.
  useEffect(() => {
    if (queryRef.current) run(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Opened, or asked for again: to the box, its text selected to type over.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focus]);

  // Below the pane's header, if it has one.
  useLayoutEffect(() => {
    const head = pane.querySelector(HEAD);
    setTop(head ? Math.round(head.getBoundingClientRect().bottom - pane.getBoundingClientRect().top) + 8 : 8);
  });

  // The answers of a <webview>'s find and of a frame's.
  useEffect(() => {
    const onFound = (e: Event) => {
      const r = (e as Event & { result: { matches?: number; activeMatchOrdinal?: number } }).result;
      if (r.matches === undefined) return;
      setFound({ count: r.matches, current: (r.activeMatchOrdinal ?? 0) - 1 });
    };
    const onMessage = (e: MessageEvent) => {
      const t = target.current;
      if (t?.kind !== "frame" || e.source !== t.el.contentWindow) return;
      const reply = (e.data as { kumikoFind?: FrameFindReply } | null)?.kumikoFind;
      if (reply && "count" in reply && typeof reply.count === "number" && typeof reply.current === "number") setFound({ count: reply.count, current: reply.current });
    };
    // A frame loaded again (the artifact changed) has lost its matches: they're found again.
    const onLoad = (e: Event) => {
      if (e.target instanceof HTMLIFrameElement && queryRef.current) runRef.current(0, false);
    };
    const webviews = [...pane.querySelectorAll("webview[data-preview]")];
    for (const w of webviews) w.addEventListener("found-in-page", onFound);
    pane.addEventListener("load", onLoad, true);
    addEventListener("message", onMessage);
    return () => {
      for (const w of webviews) w.removeEventListener("found-in-page", onFound);
      pane.removeEventListener("load", onLoad, true);
      removeEventListener("message", onMessage);
    };
  });

  // The pane's content changes (Claude writes, a card comes, the source shows instead): the matches are found again,
  // staying on the one the user was at as far as there are as many, without scrolling away from where they read.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = new MutationObserver((records) => {
      if (records.every((r) => (r.target instanceof Element ? r.target : r.target.parentElement)?.closest("[data-find-skip]"))) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const t = targetOf(pane);
        if (!queryRef.current) return;
        if (t.kind !== "dom") {
          // Only a change of what the pane shows matters here: a page finds in itself.
          if (target.current?.kind === t.kind && "el" in target.current && target.current.el === t.el) return;
          return runRef.current(0, false);
        }
        const at = current.current;
        ranges.current = searchDom(t.root, queryRef.current, locate);
        current.current = ranges.current.length ? Math.min(Math.max(at, 0), ranges.current.length - 1) : -1;
        if (target.current?.kind !== "dom") clear(target.current);
        target.current = t;
        showMatches(document, ranges.current, current.current, false);
        setFound({ count: ranges.current.length, current: current.current });
      }, 300);
    });
    watch.observe(pane, { childList: true, subtree: true, characterData: true });
    return () => {
      clearTimeout(timer);
      watch.disconnect();
    };
  }, [pane]);

  // Cmd+G and Cmd+Shift+G, wherever the focus is in the app's page.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.code !== "KeyG") return;
      e.preventDefault();
      runRef.current(e.shiftKey ? -1 : 1);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // Closed: no highlights left behind.
  useEffect(() => () => clear(target.current), []);

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      run(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  const label = !query ? "" : found.count ? `${found.current + 1} of ${found.count}` : "No matches";
  return (
    <div className="find-bar" data-find-skip="" role="search" style={{ top }}>
      <input
        ref={input}
        className="find-input"
        value={query}
        placeholder="Find"
        aria-label="Find in this pane"
        spellCheck={false}
        onChange={(e) => {
          queryRef.current = remembered = e.target.value;
          setQuery(e.target.value);
          run(0);
        }}
        onKeyDown={onKey}
      />
      <span className={`find-count${query && !found.count ? " is-none" : ""}`} aria-live="polite">
        {label}
      </span>
      <button type="button" className="find-btn" aria-label="Previous match" title="Previous (Shift+Enter)" disabled={!found.count} onClick={() => run(-1)}>
        <svg width="10" height="10" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3 9l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <button type="button" className="find-btn" aria-label="Next match" title="Next (Enter)" disabled={!found.count} onClick={() => run(1)}>
        <svg width="10" height="10" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <button type="button" className="find-btn" aria-label="Close find" title="Close (Esc)" onClick={onClose}>
        <svg width="10" height="10" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}

/** Takes the matches off what was searched. */
function clear(t: Target | undefined) {
  if (!t) return;
  if (t.kind === "dom") showMatches(document, [], -1, false);
  else if (t.kind === "frame") t.el.contentWindow?.postMessage({ kumikoFind: { query: "", step: 0 } }, "*");
  else {
    try {
      t.el.stopFindInPage("clearSelection");
    } catch {
      // Gone already.
    }
  }
}
