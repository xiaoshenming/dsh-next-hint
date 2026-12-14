// Browser half of dsh-next-hint: a zero-height dock anchor owns the engine, while the
// ghost itself rides the official composer placeholder chain slot (DSH >= 0.3.0-rc.1).
window.__ModuleLoader__.load({
  id: "dsh-next-hint",
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    const React = require("react");
    /** Must equal src/contracts/hint.mjs ROUTE_PATH; a bundle cannot import it. */
    const ROUTE_PATH = "/api/next-hint";
    const SETTLE_DELAY_MS = 350; // grace period so the host samples a complete transcript
    const NS = "next-hint";
    const SLOT_ID = "next-hint";
    const zh = { "ghost.accept": "Tab 采纳" };
    const en = { "ghost.accept": "Tab to accept" };
    const KEY_STYLE = { marginLeft: "8px", padding: "0 6px", borderRadius: "6px", border: "1px solid var(--dsw-alias-border-l2)", fontSize: "11px", opacity: "0.8" };
    exports.inject = ["slots", "sessions", "locale"];
    /** sessionId -> hint text currently on screen; read by the placeholder slot's select. */
    const visible = new Map();
    /** Last suggestion per session: a cleared draft or a return visit costs no model call. */
    const remembered = new Map();
    const watchers = new Set(); // mounted placeholder re-renders when streamed text grows
    let reelect = null; // re-registers the placeholder entry so its slot re-runs select
    function publish() {
      try { reelect?.(); } catch { /* the slot is gone; nothing left to show */ }
    }
    function subscribe(fn) { watchers.add(fn); return () => watchers.delete(fn); }
    function notify() { for (const fn of [...watchers]) fn(); }
    /** Did the session just finish a turn? */
    function settled(previous, next) {
      return previous === true && next === false;
    }
    /** Empty and editable draft, i.e. worth a suggestion. */
    function requestable(state) {
      const phase = state?.phase;
      return typeof state?.draft === "string" && state.draft.trim() === "" && state.composing !== true && (phase === "plain" || phase === "claimed");
    }
    /** A painted hint survives only while the draft is still the one it was made for. */
    function stillValid(state, hint) {
      return hint !== null && requestable(state);
    }
    /** Locate the composer that owns one slot occurrence. */
    function composerOf(anchor) {
      const root = anchor?.closest?.("[data-composer-dock]")?.parentElement ?? null;
      if (root === null) return null;
      return { root, composing: root.querySelector("[data-composer-composing]") !== null };
    }
    /** A visible candidate menu owns Tab; the ghost must never steal it. */
    function menuOpen(root) {
      const overlay = root.querySelector("[data-composer-overlay]");
      if (overlay === null) return false;
      for (const child of overlay.children) if (child.getBoundingClientRect().height > 0) return true;
      return false;
    }
    /** Rendered by the official chain slot while a hint is elected. */
    function PlaceholderHint(props) {
      const text = React.useSyncExternalStore(subscribe, () => visible.get(props.sessionId) ?? "");
      if (text === "") return null;
      return React.createElement(
        "span",
        { "data-next-hint": "ghost", "data-composer-ghost": "" },
        text,
        React.createElement("span", { "data-next-hint": "hint-key", style: KEY_STYLE }, props.t("ghost.accept")),
      );
    }
    /** One engine per mounted composer: request, publish, accept, clean up. */
    function createEngine(deps) {
      const { sessionId, input, anchor, list, readRunning } = deps;
      let hint = null, abort = null;
      let running = readRunning(sessionId);
      let epoch = 0; // one request per turn; a missed running edge must not strand it
      let requestedEpoch = -1;
      let dismissed = false; // Esc hides this turn's suggestion until the next turn starts
      let attempts = 0, aborted = false, stopped = false; // one retry after an aborted attempt; never after stop
      const snapshot = () => {
        try { return { ...input.state.getSnapshot(), composing: composerOf(anchor())?.composing === true }; }
        catch { return { draft: "", draftRev: -1, phase: "inert" }; }
      };
      function mark(state, detail) {
        const label = detail === undefined ? state : state + ":" + detail;
        const element = anchor();
        if (element?.dataset !== undefined) element.dataset.nextHintState = label;
        console.debug("[next-hint] " + label);
      }
      function hide() {
        hint = null;
        if (visible.delete(sessionId)) publish();
      }
      function show(text) {
        hint = { text };
        if (visible.get(sessionId) === text) return;
        const first = !visible.has(sessionId);
        visible.set(sessionId, text);
        if (first) { mark("shown", String(text.length)); publish(); }
        else notify();
      }
      function accept() {
        if (hint === null) return false;
        if (!requestable(snapshot())) { hide(); return false; }
        const span = input.actions?.captureInsertion?.();
        if (span == null || input.actions?.insertText?.(hint.text, span) !== true) { hide(); return false; }
        hide(); input.focus?.();
        return true;
      }
      /** Read the chunked NDJSON body: one {"hint": "..."} line per update. */
      async function consume(reader, controller) {
        const decoder = new TextDecoder();
        let buffer = "";
        const feed = (line) => {
          let data = null;
          try { data = JSON.parse(line); } catch { return; }
          if (data?.hint === "") { hide(); return; }
          if (typeof data?.hint !== "string") return;
          if (dismissed || !requestable(snapshot())) { controller.abort(); return; }
          show(data.hint);
        };
        for (;;) {
          const { value, done } = await reader.read();
          if (controller.signal.aborted) return;
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let at;
          while ((at = buffer.indexOf("\n")) >= 0) {
            feed(buffer.slice(0, at).trim());
            buffer = buffer.slice(at + 1);
          }
        }
        if (buffer.trim() !== "") feed(buffer.trim());
      }
      async function request() {
        const controller = new AbortController(); abort?.abort(); abort = controller;
        mark("request", sessionId);
        try {
          // Let the host finish persisting the settled turn before it samples.
          await new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY_MS));
          if (controller.signal.aborted) return;
          if (!requestable(snapshot())) return mark("skip", "draft-moved");
          const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId, stream: true }), signal: controller.signal };
          const response = await fetch(ROUTE_PATH, init);
          if (controller.signal.aborted) return;
          if (response.status !== 200) {
            const reason = response.headers.get("x-next-hint-reason") ?? "";
            return mark("reply", response.status + (reason === "" ? "" : " " + reason));
          }
          const reader = response.body?.getReader?.();
          if (reader !== undefined) {
            await consume(reader, controller);
            if (!controller.signal.aborted && hint === null) mark("reply", "empty");
            if (hint !== null) remembered.set(sessionId, hint.text);
            return;
          }
          const data = await response.json();
          if (typeof data?.hint !== "string" || data.hint === "") return mark("reply", "empty");
          if (!requestable(snapshot())) return mark("drop", "draft-moved");
          remembered.set(sessionId, data.hint);
          show(data.hint);
        } catch (error) {
          if (!controller.signal.aborted) mark("error", String(error?.name ?? error));
        } finally {
          if (abort === controller) abort = null;
          if (controller.signal.aborted) aborted = true;
          pump();
        }
      }
      /** Show the cached suggestion for this session, without asking the model. */
      function restore() {
        if (running !== false || dismissed || hint !== null || abort !== null) return;
        if (requestable(snapshot()) && remembered.has(sessionId)) show(remembered.get(sessionId));
      }
      /** Ask at most once per turn, and only while the composer is empty. */
      function pump() {
        if (stopped || running !== false || dismissed || hint !== null || abort !== null) return;
        if (!requestable(snapshot())) return;
        const cached = remembered.get(sessionId);
        if (cached !== undefined) return show(cached);
        if (requestedEpoch === epoch && !(aborted && attempts < 2)) return;
        aborted = false; requestedEpoch = epoch; attempts += 1;
        void request();
      }
      function onState() {
        const state = snapshot();
        if (hint !== null && !stillValid(state, hint)) hide();
        if (!requestable(state)) { abort?.abort(); abort = null; return; }
        pump();
      }
      function onRunning(next) {
        const previous = running;
        running = next;
        if (next === true && previous !== true) { epoch += 1; dismissed = false; remembered.delete(sessionId); hide(); attempts = 0; aborted = false; }
        if (settled(previous, next)) pump();
      }
      function onKeyDown(event) {
        if (hint === null || event.isComposing || event.keyCode === 229) return;
        if (event.key !== "Tab" && event.key !== "Escape") return;
        const parts = composerOf(anchor());
        if (parts === null || !parts.root.contains(document.activeElement)) return;
        if (event.key === "Escape") {
          if (menuOpen(parts.root)) return;
          dismissed = true; hide();
          return;
        }
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || menuOpen(parts.root)) return;
        event.preventDefault(); event.stopPropagation();
        accept();
      }
      function onCompositionStart() { abort?.abort(); abort = null; hide(); }
      document.addEventListener("keydown", onKeyDown, true);
      document.addEventListener("compositionstart", onCompositionStart, true);
      const offState = input.state.subscribe?.(onState);
      const offList = list?.subscribe?.(() => onRunning(readRunning(sessionId)));
      if (running === true) remembered.delete(sessionId);
      else restore();
      return {
        stop() {
          stopped = true;
          document.removeEventListener("keydown", onKeyDown, true);
          document.removeEventListener("compositionstart", onCompositionStart, true);
          offState?.();
          offList?.();
          abort?.abort();
          hide();
        },
        accept,
        hide,
        onRunning,
      };
    }
    /** Slot component: one hidden anchor, one engine. */
    function HintHost(props) {
      const { sessionId, input, list, enabled, readRunning } = props;
      const anchorRef = React.useRef(null);
      React.useEffect(() => {
        if (enabled === false || input?.state === undefined) return undefined;
        const engine = createEngine({ sessionId, input, list, readRunning, anchor: () => anchorRef.current });
        return () => engine.stop();
      }, [sessionId, input, enabled]);
      return React.createElement("span", { ref: anchorRef, hidden: true, "data-next-hint-anchor": SLOT_ID });
    }
    /** Mount the browser half. */
    exports.apply = function apply(ctx, config) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "next-hint: dictionaries");
      ctx.inject(["slots", "sessions"], (scope) => {
        scope.slots.inject("conversation.composer.dock", () =>
          scope.slots.register(
            {
              name: "conversation.composer.dock",
              id: SLOT_ID,
              order: 50,
              locale: NS,
              inject: (sessionId) => {
                const actx = scope.sessions.scope(sessionId);
                const conversation = actx?.get?.("conversation");
                const list = scope.sessions.list;
                return {
                  sessionId,
                  input: conversation?.input?.for(actx),
                  list,
                  enabled: config?.enabled !== false,
                  readRunning: (id) => list?.getSnapshot?.()?.byId?.[id]?.running,
                };
              },
            },
            HintHost,
          ),
        );
        scope.slots.inject("conversation.input.placeholder", () => {
          let dispose = null;
          const install = () => {
            dispose?.();
            dispose = scope.slots.register(
              {
                name: "conversation.input.placeholder",
                id: SLOT_ID,
                order: 50,
                locale: NS,
                select: (owner) => {
                  const text = visible.get(owner?.sessionId);
                  return text === undefined ? null : { text };
                },
              },
              PlaceholderHint,
            );
          };
          reelect = install;
          install();
          return () => {
            if (reelect === install) reelect = null;
            dispose?.();
            dispose = null;
          };
        });
      });
    };
    /** Pure helpers, reachable only from node:test (the bundle has no other entry). */
    exports.__internals = { ROUTE_PATH, NS, settled, requestable, stillValid, composerOf, menuOpen, createEngine, PlaceholderHint, visible, remembered, publish, subscribe };
    return module.exports;
  },
});
