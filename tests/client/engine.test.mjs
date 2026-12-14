import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
console.debug = () => {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

function makeAnchor() {
  const rootEl = { querySelector: () => null };
  rootEl.contains = (el) => el === globalThis.document.activeElement;
  const anchor = { dataset: {}, closest: (selector) => (selector === "[data-composer-dock]" ? { parentElement: rootEl } : null) };
  return anchor;
}

function makeInput() {
  let state = { draft: "", draftRev: 1, phase: "plain" };
  const listeners = [];
  const calls = { inserts: 0 };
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

async function boot() {
  installGlobals();
  const anchor = makeAnchor();
  globalThis.document.activeElement = { focused: true };
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return { status: 200, headers: { get: () => null }, json: async () => ({ hint: "run the tests" }) };
  };
  const mod = await loadBundle();
  const env = makeInput();
  const turn = makeTurn(true);
  const makeEngine = (t = turn) =>
    mod.__internals.createEngine({ sessionId: "s1", input: env.input, anchor: () => anchor, list: t.list, readRunning: t.readRunning });
  return { mod, env, turn, makeEngine, fetchCalls: () => fetchCalls, visible: mod.__internals.visible };
}

test("a settled turn publishes the hint, and clearing a typed draft restores it without a new request", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(visible.get("s1"), "run the tests");
  assert.equal(fetchCalls(), 1);
  env.set({ draft: "x" });
  assert.equal(visible.has("s1"), false, "typing drops the hint");
  env.set({ draft: "" });
  assert.equal(visible.get("s1"), "run the tests", "the remembered hint returns");
  assert.equal(fetchCalls(), 1, "without another model call");
  engine.stop();
});

test("Esc dismisses the hint and keeps it dismissed until the next turn", async () => {
  const { env, turn, makeEngine, fetchCalls, visible } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(visible.get("s1"), "run the tests");
  globalThis.document.dispatch("keydown", { key: "Escape", isComposing: false, keyCode: 0, preventDefault() {}, stopPropagation() {} });
  assert.equal(visible.has("s1"), false, "Esc hides the ghost");
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(visible.has("s1"), false, "no resurrection in the same turn");
  assert.equal(fetchCalls(), 1);
  turn.start();
  turn.settle();
  await sleep(450);
  assert.equal(visible.get("s1"), "run the tests", "a new turn re-arms the hint");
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
  assert.equal(visible.get("s1"), "run the tests");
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
  assert.equal(visible.get("s1"), "run the tests", "session return restores the ghost");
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
  assert.equal(visible.get("s1"), "run the tests");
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
  assert.equal(visible.get("s1"), "run the tests");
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
