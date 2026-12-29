// Browser half of dsh-next-hint: dock anchor engine, official placeholder chain slot, bundle settings form.
window.__ModuleLoader__.load({
  id: "dsh-next-hint",
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    const React = require("react");
    const ROUTE_PATH = "/api/next-hint";
    const SETTLE_DELAY_MS = 350;
    const MAX_CANDIDATES = 3;
    const NS = "next-hint";
    const SLOT_ID = "next-hint";
    const zh = { "ghost.accept": "Tab 采纳", "ghost.cycle": "Alt+↑↓ 换一条", "set.title": "建议设置", "set.enabled": "启用下一句建议", "set.locale": "建议语言", "set.locale.auto": "跟随对话", "set.locale.zh": "中文", "set.locale.en": "English", "set.candidateCount": "候选数量（1–3）", "set.maxTurns": "采样轮数（1–8）", "set.maxInputBytes": "输入字节上限", "set.maxOutputTokens": "输出 token 上限", "set.maxHintChars": "建议字数上限", "set.timeoutMs": "超时（毫秒）", "set.perSessionCooldownMs": "每会话冷却（毫秒）", "set.route": "主路由覆盖（提供方/模型）", "set.empty": "留空 = 不覆盖", "set.readonly": "当前配置只读" };
    const en = { "ghost.accept": "Tab to accept", "ghost.cycle": "Alt+↑↓ to switch", "set.title": "Hint settings", "set.enabled": "Enable next hint", "set.locale": "Hint language", "set.locale.auto": "Follow conversation", "set.locale.zh": "中文", "set.locale.en": "English", "set.candidateCount": "Candidates (1–3)", "set.maxTurns": "Turns sampled (1–8)", "set.maxInputBytes": "Input byte budget", "set.maxOutputTokens": "Output token cap", "set.maxHintChars": "Hint character cap", "set.timeoutMs": "Timeout (ms)", "set.perSessionCooldownMs": "Per-session cooldown (ms)", "set.route": "Primary route override (provider/model)", "set.empty": "empty = no override", "set.readonly": "Configuration is read-only" };
    const KEY_STYLE = { marginLeft: "8px", padding: "0 6px", borderRadius: "6px", border: "1px solid var(--dsw-alias-border-l2)", fontSize: "11px", opacity: "0.8" };
    const ROW = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", margin: "6px 0", fontSize: "13px" };
    const INPUT = { width: "190px", padding: "3px 8px", borderRadius: "6px", border: "1px solid var(--dsw-alias-border-l2)", background: "transparent", color: "inherit", fontSize: "13px" };
    const NUMBERS = [["candidateCount", 1, 3], ["maxTurns", 1, 8], ["maxInputBytes", 512, 65536], ["maxOutputTokens", 32, 1024], ["maxHintChars", 8, 200], ["timeoutMs", 1000, 60000], ["perSessionCooldownMs", 0, 600000]];
    exports.inject = ["slots", "sessions", "locale", "configForms"];
    const visible = new Map(); // sessionId -> { text, index, total } on screen
    const remembered = new Map(); // sessionId -> { hints, index } of the last confirmed answer
    const watchers = new Set(); // mounted placeholder re-renders when candidates change
    let reelect = null; // re-registers the placeholder entry so its slot re-runs select
    function publish() { try { reelect?.(); } catch { /* the slot is gone */ } }
    function subscribe(fn) { watchers.add(fn); return () => watchers.delete(fn); }
    function notify() { for (const fn of [...watchers]) fn(); }
    function settled(previous, next) { return previous === true && next === false; }
    function requestable(state) {
      const phase = state?.phase;
      return typeof state?.draft === "string" && state.draft.trim() === "" && state.composing !== true && (phase === "plain" || phase === "claimed");
    }
    function stillValid(state, hint) { return hint != null && requestable(state); }
    function composerOf(anchor) {
      const root = anchor?.closest?.("[data-composer-dock]")?.parentElement ?? null;
      return root === null ? null : { root, composing: root.querySelector("[data-composer-composing]") !== null };
    }
    function menuOpen(root) {
      const overlay = root.querySelector("[data-composer-overlay]");
      return overlay !== null && [...overlay.children].some((child) => child.getBoundingClientRect().height > 0);
    }
    function candidatesOf(data) {
      if (data === null || typeof data !== "object" || typeof data.hint !== "string" || data.hint === "") return null;
      const hints = [data.hint];
      for (const text of Array.isArray(data.hints) ? data.hints : []) {
        if (hints.length >= MAX_CANDIDATES) break;
        if (typeof text === "string" && text !== "" && !hints.includes(text)) hints.push(text);
      }
      return hints;
    }
    /** Rendered by the official chain slot while a hint is elected. */
    function PlaceholderHint(props) {
      const item = React.useSyncExternalStore(subscribe, () => visible.get(props.sessionId) ?? null);
      if (item == null) return null;
      const badge = (kind, text) => React.createElement("span", { "data-next-hint": kind, style: KEY_STYLE }, text);
      const children = [item.text, badge("hint-key", props.t("ghost.accept"))];
      if (item.total > 1) children.push(badge("hint-count", (item.index + 1) + "/" + item.total), badge("hint-key", props.t("ghost.cycle")));
      return React.createElement("span", { "data-next-hint": "ghost", "data-composer-ghost": "" }, ...children);
    }
    /** Settings form for our bundle page (plugins.bundle.settings, DSH >= 0.4.0). */
    function SettingsPanel(props) {
      const form = props.form;
      const snap = React.useSyncExternalStore((cb) => form.subscribe(cb), () => form.getSnapshot());
      if (props.subject?.kind !== "bundle" || props.subject.pkg?.name !== "dsh-next-hint") return null;
      const v = snap.value;
      if (snap.status !== "ready" || v === null || typeof v !== "object") return null;
      const t = props.t, ro = snap.writable === false;
      const row = (key, control) => React.createElement("label", { key, style: ROW }, React.createElement("span", null, t("set." + key)), control);
      const num = ([key, min, max]) => row(key, React.createElement("input", {
        type: "number", min, max, disabled: ro, defaultValue: v[key] ?? "", key: String(v[key]), style: INPUT,
        onBlur: (e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= min && n <= max && n !== v[key]) void form.set(key, Math.trunc(n)); },
      }));
      const route = (v.provider ?? "") + "/" + (v.model ?? "");
      const rows = [
        row("enabled", React.createElement("input", { type: "checkbox", disabled: ro, checked: v.enabled !== false, onChange: (e) => void form.set("enabled", e.target.checked) })),
        row("locale", React.createElement("select", { disabled: ro, value: v.locale ?? "auto", style: INPUT, onChange: (e) => void form.set("locale", e.target.value) }, ...["auto", "zh", "en"].map((x) => React.createElement("option", { key: x, value: x }, t("set.locale." + x))))),
        ...NUMBERS.map(num),
        row("route", React.createElement("input", { type: "text", disabled: ro, defaultValue: route === "/" ? "" : route, key: route, placeholder: t("set.empty"), style: INPUT,
          onBlur: (e) => {
            const text = e.target.value.trim();
            if (text === "") return void form.mutate([{ op: "unset", path: ["provider"] }, { op: "unset", path: ["model"] }]);
            const at = text.indexOf("/");
            if (at > 0 && at < text.length - 1) void form.mutate([{ op: "set", path: ["provider"], value: text.slice(0, at).trim() }, { op: "set", path: ["model"], value: text.slice(at + 1).trim() }]);
          } })),
      ];
      return React.createElement("section", { "data-next-hint": "settings", style: { marginBottom: "12px" } },
        React.createElement("div", { style: { fontSize: "14px", fontWeight: 500, margin: "8px 0" } }, t("set.title")),
        ...rows, ro ? React.createElement("p", { style: { opacity: 0.7, fontSize: "12px" } }, t("set.readonly")) : null);
    }
    /** One engine per mounted composer: request, publish, accept, cycle, clean up. */
    function createEngine(deps) {
      const { sessionId, input, anchor, list, readRunning } = deps;
      let hint = null, abort = null, running = readRunning(sessionId), epoch = 0, requestedEpoch = -1;
      let dismissed = false, attempts = 0, aborted = false, stopped = false;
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
      function hide() { hint = null; if (visible.delete(sessionId)) publish(); }
      function show(hints, index) {
        if (hints.length === 0) return hide();
        const total = hints.length, at = Math.min(Math.max(index ?? 0, 0), total - 1);
        hint = { hints, index: at };
        const prev = visible.get(sessionId);
        if (prev !== undefined && prev.text === hints[at] && prev.index === at && prev.total === total) return;
        visible.set(sessionId, { text: hints[at], index: at, total });
        if (prev === undefined) { mark("shown", String(hints[at].length)); publish(); } else notify();
      }
      function remember() { if (hint !== null) remembered.set(sessionId, { hints: hint.hints, index: hint.index }); }
      function cycle(delta) {
        if (hint === null || hint.hints.length <= 1) return;
        const total = hint.hints.length;
        show(hint.hints, (hint.index + delta + total) % total);
        if (remembered.has(sessionId)) remembered.set(sessionId, { hints: hint.hints, index: hint.index });
      }
      function accept() {
        if (hint === null) return false;
        if (!requestable(snapshot())) { hide(); return false; }
        const span = input.actions?.captureInsertion?.();
        if (span == null || input.actions?.insertText?.(hint.hints[hint.index], span) !== true) { hide(); return false; }
        hide(); input.focus?.();
        return true;
      }
      /** Read the chunked NDJSON body: partial {"hint"} lines, then a final {"hint","hints"} line. */
      async function consume(reader, controller) {
        const decoder = new TextDecoder();
        let buffer = "", confirmed = false;
        const feed = (line) => {
          let data = null;
          try { data = JSON.parse(line); } catch { return; }
          if (data?.hint === "") { hide(); return; }
          if (typeof data?.hint !== "string") return;
          if (dismissed || !requestable(snapshot())) { controller.abort(); return; }
          if (!Array.isArray(data.hints)) return show([data.hint], 0);
          const hints = candidatesOf(data);
          if (hints === null) return;
          confirmed = true;
          show(hints, 0);
        };
        for (;;) {
          const { value, done } = await reader.read();
          if (controller.signal.aborted) return false;
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let at;
          while ((at = buffer.indexOf("\n")) >= 0) { feed(buffer.slice(0, at).trim()); buffer = buffer.slice(at + 1); }
        }
        if (buffer.trim() !== "") feed(buffer.trim());
        return confirmed;
      }
      async function request() {
        const controller = new AbortController(); abort?.abort(); abort = controller;
        mark("request", sessionId);
        try {
          await new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY_MS));
          if (controller.signal.aborted) return;
          if (!requestable(snapshot())) return mark("skip", "draft-moved");
          const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId, stream: true }), signal: controller.signal };
          const response = await fetch(ROUTE_PATH, init);
          if (controller.signal.aborted) return;
          const reason = response.headers.get("x-next-hint-reason") ?? "";
          if (response.status !== 200) return mark("reply", response.status + (reason === "" ? "" : " " + reason));
          const reader = response.body?.getReader?.();
          if (reader !== undefined) {
            const confirmed = await consume(reader, controller);
            if (controller.signal.aborted) return;
            if (hint === null) return mark("reply", "empty");
            if (confirmed) remember();
            return;
          }
          const data = await response.json();
          const hints = candidatesOf(data);
          if (hints === null) return mark("reply", "empty");
          if (!requestable(snapshot())) return mark("drop", "draft-moved");
          show(hints, 0);
          remember();
        } catch (error) {
          if (!controller.signal.aborted) mark("error", String(error?.name ?? error));
        } finally {
          if (abort === controller) abort = null;
          if (controller.signal.aborted) aborted = true;
          pump();
        }
      }
      function restore() {
        const cached = remembered.get(sessionId);
        if (cached !== undefined && running === false && !dismissed && hint === null && abort === null && requestable(snapshot())) show(cached.hints, cached.index);
      }
      function pump() {
        if (stopped || running !== false || dismissed || hint !== null || abort !== null || !requestable(snapshot())) return;
        const cached = remembered.get(sessionId);
        if (cached !== undefined) return show(cached.hints, cached.index);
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
        const key = event.key, arrow = key === "ArrowDown" || key === "ArrowUp";
        if (hint === null || event.isComposing || event.keyCode === 229 || (!arrow && key !== "Tab" && key !== "Escape")) return;
        const parts = composerOf(anchor());
        if (parts === null || !parts.root.contains(document.activeElement) || menuOpen(parts.root)) return;
        if (arrow) {
          if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || hint.hints.length <= 1) return;
          event.preventDefault(); event.stopPropagation();
          return cycle(key === "ArrowDown" ? 1 : -1);
        }
        if (key === "Escape") { dismissed = true; hide(); return; }
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault(); event.stopPropagation();
        accept();
      }
      function onCompositionStart() { abort?.abort(); abort = null; hide(); }
      document.addEventListener("keydown", onKeyDown, true);
      document.addEventListener("compositionstart", onCompositionStart, true);
      const offState = input.state.subscribe?.(onState);
      const offList = list?.subscribe?.(() => onRunning(readRunning(sessionId)));
      if (running === true) remembered.delete(sessionId); else restore();
      return {
        stop() {
          stopped = true;
          document.removeEventListener("keydown", onKeyDown, true);
          document.removeEventListener("compositionstart", onCompositionStart, true);
          offState?.(); offList?.(); abort?.abort(); hide();
        },
        accept, cycle, hide, onRunning,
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
      ctx.inject(["slots", "sessions", "configForms"], (scope) => {
        scope.slots.inject("conversation.composer.dock", () => scope.slots.register({
          name: "conversation.composer.dock", id: SLOT_ID, order: 50, locale: NS,
          inject: (sessionId) => {
            const actx = scope.sessions.scope(sessionId);
            const conversation = actx?.get?.("conversation");
            const list = scope.sessions.list;
            return { sessionId, input: conversation?.input?.for(actx), list, enabled: config?.enabled !== false,
              readRunning: (id) => list?.getSnapshot?.()?.byId?.[id]?.running };
          },
        }, HintHost));
        scope.slots.inject("conversation.input.placeholder", () => {
          let dispose = null;
          const install = () => {
            dispose?.();
            dispose = scope.slots.register({
              name: "conversation.input.placeholder", id: SLOT_ID, priority: 50, locale: NS,
              select: (owner) => visible.get(owner?.sessionId) ?? null,
            }, PlaceholderHint);
          };
          reelect = install;
          install();
          return () => { if (reelect === install) reelect = null; dispose?.(); dispose = null; };
        });
        const form = scope.configForms?.get?.("next-hint");
        if (form !== undefined && form !== null) {
          scope.slots.inject("plugins.bundle.settings", () => scope.slots.register({
            name: "plugins.bundle.settings", id: SLOT_ID, order: 60, locale: NS,
          }, (props) => React.createElement(SettingsPanel, { ...props, form })));
        }
      });
    };
    /** Pure helpers, reachable only from node:test (the bundle has no other entry). */
    exports.__internals = { ROUTE_PATH, NS, settled, requestable, stillValid, composerOf, menuOpen, candidatesOf, createEngine, PlaceholderHint, SettingsPanel, visible, remembered, publish, subscribe };
    return module.exports;
  },
});
