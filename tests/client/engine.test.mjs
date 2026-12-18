import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
console.debug = () => {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const THREE = { hint: "run the tests", hints: ["run the tests", "run all tests", "run the test suite"] };

function installGlobals() {
  const listeners = new Map();
  globalThis.document = {
    activeElement: null,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) ?? [];
      const index = list.indexOf(fn);
      if (index >= 0) list.splice(index, 1);
    },
    dispatch(type, event) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
    },
  };
}

function makeAnchor(menu) {
  const inside = { focused: true };
  const rootEl = {
    querySelector: (selector) => (selector === "[data-composer-overlay]" ? menu.overlay : null),
    contains: (el) => el != null && el === inside,
  };
  const anchor = { dataset: {}, closest: (selector) => (selector === "[data-composer-dock]" ? { parentElement: rootEl } : null) };
  return { anchor, inside };
}

function makeInput() {
  let state = { draft: "", draftRev: 1, phase: "plain" };
  const listeners = [];
  const calls = { inserts: 0, inserted: [] };
  const input = {
    state: {
      getSnapshot: () => state,
      subscribe: (fn) => {
        listeners.push(fn);
        return () => {
          const index = listeners.indexOf(fn);
          if (index >= 0) listeners.splice(index, 1);
        };
      },
    },
    actions: {
      captureInsertion: () => ({ draftRev: state.draftRev }),
      insertText: (text, span) => {
        calls.inserts += 1;
        if (span.draftRev !== state.draftRev) return false;
        calls.inserted.push(text);
        state = { ...state, draft: text, draftRev: state.draftRev + 1 };
        return true;
      },
    },
    focus() {},
  };
  return {
    input,
    calls,
    set(next) {
      state = { ...state, ...next };
      for (const fn of [...listeners]) fn();
    },
    silent(next) {
      state = { ...state, ...next };
    },
  };
}

function makeTurn(initialRunning) {
  const listState = { byId: { s1: { running: initialRunning } } };
  const listeners = [];
  const list = {
    getSnapshot: () => listState,
    subscribe: (fn) => {
      listeners.push(fn);
      return () => {};
    },
  };
  const publish = (running) => {
    listState.byId.s1.running = running;
    for (const fn of [...listeners]) fn();
  };
  return { list, readRunning: (id) => listState.byId[id]?.running, start: () => publish(true), settle: () => publish(false) };
}

function keydown(init = {}) {
  const event = { key: "", isComposing: false, keyCode: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...init };
  globalThis.document.dispatch("keydown", event);
  return event;
}

const fakeReact = { createElement: (type, props, ...children) => ({ type, props, children }), useRef: () => ({ current: null }), useEffect: () => undefined, useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot() };

async function loadBundle() {
  const captured = [];
  globalThis.window = { __ModuleLoader__: { load: (spec) => captured.push(spec) } };
  await import(pathToFileURL(path.join(root, "plugin/client.js")).href + "?bust=" + Math.random());
  const spec = captured[0];
  return spec.factory((name) => {
    if (name === "react") return fakeReact;
    throw new Error("unexpected require: " + name);
  });
}

async function boot(payload = { hint: "run the tests" }, menu = { overlay: null }) {
  installGlobals();
  const { anchor, inside } = makeAnchor(menu);
  globalThis.document.activeElement = inside;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return { status: 200, headers: { get: () => null }, json: async () => payload };
  };
  const mod = await loadBundle();
  const env = makeInput();
  const turn = makeTurn(true);
  const makeEngine = (t = turn) =>
    mod.__internals.createEngine({ sessionId: "s1", input: env.input, anchor: () => anchor, list: t.list, readRunning: t.readRunning });
  return { mod, env, turn, menu, makeEngine, fetchCalls: () => fetchCalls, visible: mod.__internals.visible, remembered: mod.__internals.remembered, subscribe: mod.__internals.subscribe };
}

test("a settled turn publishes the hint, and clearing a typed draft restores it without a new request", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  assert.equal(fetchCalls(), 1);
  env.set({ draft: "x" });
  assert.equal(visible.has("s1"), false, "typing drops the hint");
  env.set({ draft: "" });
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 }, "the remembered hint returns");
  assert.equal(fetchCalls(), 1, "without another model call");
  engine.stop();
});

test("Esc dismisses the hint and keeps it dismissed until the next turn", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  globalThis.document.dispatch("keydown", { key: "Escape", isComposing: false, keyCode: 0, preventDefault() {}, stopPropagation() {} });
  assert.equal(visible.has("s1"), false, "Esc hides the ghost");
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(visible.has("s1"), false, "no resurrection in the same turn");
  assert.equal(fetchCalls(), 1);
  turn.start();
  turn.settle();
  await sleep(450);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 }, "a new turn re-arms the hint");
  assert.equal(fetchCalls(), 2);
  engine.stop();
});

test("a new turn hides the previous ghost and drops the cache", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(visible.has("s1"), true);
  turn.start();
  assert.equal(visible.has("s1"), false);
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(visible.has("s1"), false);
  assert.equal(fetchCalls(), 1);
  turn.settle();
  await sleep(450);
  assert.equal(fetchCalls(), 2);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  engine.stop();
});

test("accept refuses a hint once the draft is no longer empty", async () => {
  const { env, turn, makeEngine, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(visible.has("s1"), true);
  env.silent({ draft: "typed", draftRev: 7 });
  assert.equal(engine.accept(), false);
  assert.equal(env.calls.inserts, 0);
  assert.equal(visible.has("s1"), false);
  engine.stop();
});

test("a fresh engine restores the remembered hint without asking the model again", async () => {
  const { turn, makeEngine, fetchCalls, visible } = await boot();
  const first = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(visible.has("s1"), true);
  first.stop();
  assert.equal(visible.has("s1"), false);
  const idle = makeTurn(false);
  const second = makeEngine(idle);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 }, "session return restores the ghost");
  assert.equal(fetchCalls(), 1);
  second.stop();
});

test("an aborted attempt is retried once when the draft is empty again", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  env.set({ draft: "x" });
  env.set({ draft: "" });
  await sleep(900);
  assert.equal(fetchCalls(), 1);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  engine.stop();
});

test("the retry is capped at one extra attempt per turn", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  env.set({ draft: "x" });
  env.set({ draft: "" });
  await sleep(380); // the first attempt has ended; the single retry is now waiting
  env.set({ draft: "x" });
  env.set({ draft: "" });
  await sleep(500);
  assert.equal(fetchCalls(), 0, "two aborted attempts spend nothing");
  assert.equal(visible.has("s1"), false);
  turn.start();
  turn.settle();
  await sleep(500);
  assert.equal(fetchCalls(), 1, "a new turn restores the budget");
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  engine.stop();
});

test("a stopped engine never retries an aborted attempt", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  engine.stop();
  env.set({ draft: "x" });
  env.set({ draft: "" });
  await sleep(500);
  assert.equal(fetchCalls(), 0);
  assert.equal(visible.has("s1"), false);
});

test("Alt+ArrowDown and Alt+ArrowUp cycle forward, backward and wrap through the candidates", async () => {
  const { turn, makeEngine, visible, subscribe } = await boot(THREE);
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 3 });
  for (const extra of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: false }]) {
    const ev = keydown({ key: "ArrowDown", altKey: true, ...extra });
    assert.equal(ev.prevented, false, "cycling requires plain Alt");
    assert.equal(visible.get("s1").index, 0);
  }
  let notified = 0;
  const off = subscribe(() => { notified += 1; });
  const down = keydown({ key: "ArrowDown", altKey: true });
  assert.equal(down.prevented, true);
  assert.equal(down.stopped, true);
  assert.deepEqual(visible.get("s1"), { text: "run all tests", index: 1, total: 3 });
  keydown({ key: "ArrowDown", altKey: true });
  assert.equal(visible.get("s1").text, "run the test suite");
  assert.equal(visible.get("s1").index, 2);
  keydown({ key: "ArrowDown", altKey: true });
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 3 }, "wraps forward");
  keydown({ key: "ArrowUp", altKey: true });
  assert.deepEqual(visible.get("s1"), { text: "run the test suite", index: 2, total: 3 }, "wraps backward");
  keydown({ key: "ArrowUp", altKey: true });
  assert.equal(visible.get("s1").index, 1);
  assert.equal(notified, 5, "cycling notifies the mounted placeholder");
  off();
  engine.stop();
});

test("Alt+Arrow is a no-op for a single candidate", async () => {
  const { turn, makeEngine, visible, subscribe } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  let notified = 0;
  const off = subscribe(() => { notified += 1; });
  const down = keydown({ key: "ArrowDown", altKey: true });
  const up = keydown({ key: "ArrowUp", altKey: true });
  assert.equal(down.prevented, false);
  assert.equal(down.stopped, false);
  assert.equal(up.prevented, false);
  assert.equal(notified, 0);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  off();
  engine.stop();
});

test("cycling needs composer focus, no IME composition and no open candidate menu", async () => {
  const menu = { overlay: null };
  const { turn, makeEngine, visible } = await boot(THREE, menu);
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  const active = globalThis.document.activeElement;
  globalThis.document.activeElement = { elsewhere: true };
  const unfocused = keydown({ key: "ArrowDown", altKey: true });
  assert.equal(unfocused.prevented, false);
  assert.equal(visible.get("s1").index, 0);
  globalThis.document.activeElement = active;
  const composing = keydown({ key: "ArrowDown", altKey: true, isComposing: true });
  assert.equal(composing.prevented, false);
  const key229 = keydown({ key: "ArrowDown", altKey: true, keyCode: 229 });
  assert.equal(key229.prevented, false);
  menu.overlay = { children: [{ getBoundingClientRect: () => ({ height: 18 }) }] };
  const blocked = keydown({ key: "ArrowDown", altKey: true });
  assert.equal(blocked.prevented, false);
  assert.equal(visible.get("s1").index, 0);
  menu.overlay = { children: [{ getBoundingClientRect: () => ({ height: 0 }) }] };
  const allowed = keydown({ key: "ArrowDown", altKey: true });
  assert.equal(allowed.prevented, true);
  assert.equal(visible.get("s1").index, 1);
  engine.stop();
});

test("Tab accepts the current candidate rather than the first one", async () => {
  const { turn, makeEngine, env, visible } = await boot(THREE);
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  keydown({ key: "ArrowDown", altKey: true });
  keydown({ key: "ArrowDown", altKey: true });
  assert.equal(visible.get("s1").index, 2);
  const tab = keydown({ key: "Tab" });
  assert.equal(tab.prevented, true);
  assert.equal(tab.stopped, true);
  assert.deepEqual(env.calls.inserted, ["run the test suite"]);
  assert.equal(visible.has("s1"), false);
  engine.stop();
});

test("remembered candidate state keeps the chosen index across typing and a session return", async () => {
  const { env, turn, makeEngine, fetchCalls, visible, remembered } = await boot(THREE);
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  keydown({ key: "ArrowDown", altKey: true });
  keydown({ key: "ArrowDown", altKey: true });
  assert.equal(visible.get("s1").index, 2);
  assert.deepEqual(remembered.get("s1"), { hints: THREE.hints, index: 2 });
  env.set({ draft: "x" });
  assert.equal(visible.has("s1"), false);
  env.set({ draft: "" });
  assert.deepEqual(visible.get("s1"), { text: "run the test suite", index: 2, total: 3 }, "cleared draft restores the chosen index");
  assert.equal(fetchCalls(), 1);
  engine.stop();
  assert.equal(visible.has("s1"), false);
  const idle = makeTurn(false);
  const second = makeEngine(idle);
  assert.deepEqual(visible.get("s1"), { text: "run the test suite", index: 2, total: 3 }, "session return restores the chosen index");
  assert.equal(fetchCalls(), 1, "without a new request");
  second.stop();
});

test("a new turn drops the remembered candidates and starts again at index zero", async () => {
  const { env, turn, makeEngine, fetchCalls, visible, remembered } = await boot(THREE);
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  keydown({ key: "ArrowDown", altKey: true });
  assert.equal(visible.get("s1").index, 1);
  turn.start();
  assert.equal(visible.has("s1"), false);
  assert.equal(remembered.has("s1"), false);
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(visible.has("s1"), false, "the previous turn's candidates stay dropped");
  turn.settle();
  await sleep(450);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 3 });
  assert.equal(fetchCalls(), 2);
  engine.stop();
});

test("Esc and typing clear every candidate, and Esc keeps them hidden for the turn", async () => {
  const { env, turn, makeEngine, visible } = await boot(THREE);
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  keydown({ key: "ArrowDown", altKey: true });
  env.set({ draft: "x" });
  assert.equal(visible.has("s1"), false, "typing clears all candidates");
  env.set({ draft: "" });
  assert.deepEqual(visible.get("s1"), { text: "run all tests", index: 1, total: 3 }, "the cycled index returns");
  const esc = keydown({ key: "Escape" });
  assert.equal(esc.prevented, false, "Esc is left to the host");
  assert.equal(visible.has("s1"), false);
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(visible.has("s1"), false, "Esc keeps all candidates hidden this turn");
  engine.stop();
});
