import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
console.debug = () => {};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeEl() {
  const el = { dataset: {}, style: {}, children: [], textContent: "" };
  el.setAttribute = () => {};
  el.appendChild = (child) => {
    el.children.push(child);
    child.parent = el;
  };
  el.remove = () => {
    if (el.parent) el.parent.children = el.parent.children.filter((child) => child !== el);
  };
  el.querySelector = () => null;
  el.contains = (other) => other === el;
  el.getBoundingClientRect = () => ({ height: 0 });
  return el;
}

function makeComposer() {
  const grow = makeEl();
  const editable = makeEl();
  grow.querySelector = (selector) => (selector === "[contenteditable]" ? editable : null);
  const placeholder = makeEl();
  const rootEl = makeEl();
  rootEl.querySelector = (selector) => {
    if (selector === "[data-input-scroll]") return { firstElementChild: grow };
    if (selector === "[data-composer-placeholder]") return placeholder;
    return null;
  };
  rootEl.contains = (other) => other === rootEl || other === editable;
  const anchor = {
    dataset: {},
    closest: (selector) => (selector === "[data-composer-dock]" ? { parentElement: rootEl } : null),
  };
  return { anchor, root: rootEl, grow, editable, placeholder };
}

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
    createElement: () => makeEl(),
    dispatch(type, event) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
    },
  };
  globalThis.getComputedStyle = () => ({ paddingLeft: "8px", paddingTop: "6px", font: "14px sans-serif", lineHeight: "20px" });
  globalThis.requestAnimationFrame = (cb) => cb();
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

async function loadBundle() {
  const captured = [];
  globalThis.window = { __ModuleLoader__: { load: (spec) => captured.push(spec) } };
  await import(pathToFileURL(path.join(root, "plugin/client.js")).href + "?bust=" + Math.random());
  const spec = captured[0];
  const mod = spec.factory((name) => {
    if (name === "react") return { createElement: () => null, useRef: () => ({ current: null }), useEffect: () => undefined };
    throw new Error("unexpected require: " + name);
  });
  return mod;
}

async function boot() {
  installGlobals();
  const composer = makeComposer();
  globalThis.document.activeElement = composer.editable;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return { status: 200, headers: { get: () => null }, json: async () => ({ hint: "run the tests" }) };
  };
  const mod = await loadBundle();
  const env = makeInput();
  const turn = makeTurn(true);
  const makeEngine = (t = turn) =>
    mod.__internals.createEngine({
      sessionId: "s1",
      input: env.input,
      anchor: () => composer.anchor,
      t: (key) => key,
      list: t.list,
      readRunning: t.readRunning,
    });
  return { composer, env, turn, mod, makeEngine, fetchCalls: () => fetchCalls };
}

test("a settled turn paints the hint, and clearing a typed draft restores it without a new request", async () => {
  const { composer, env, turn, makeEngine, fetchCalls } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(composer.grow.children.length, 1);
  assert.equal(composer.grow.children[0].textContent, "run the tests");
  assert.equal(fetchCalls(), 1);
  env.set({ draft: "x" });
  assert.equal(composer.grow.children.length, 0, "typing hides the ghost");
  env.set({ draft: "" });
  assert.equal(composer.grow.children.length, 1, "the remembered hint returns");
  assert.equal(fetchCalls(), 1, "without another model call");
  engine.stop();
});

test("Esc dismisses the hint and keeps it dismissed until the next turn", async () => {
  const { composer, env, turn, makeEngine, fetchCalls } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(composer.grow.children.length, 1);
  globalThis.document.dispatch("keydown", { key: "Escape", isComposing: false, keyCode: 0, preventDefault() {}, stopPropagation() {} });
  assert.equal(composer.grow.children.length, 0, "Esc hides the ghost");
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(composer.grow.children.length, 0, "no resurrection in the same turn");
  assert.equal(fetchCalls(), 1);
  turn.start();
  turn.settle();
  await sleep(450);
  assert.equal(composer.grow.children.length, 1, "a new turn re-arms the hint");
  assert.equal(fetchCalls(), 2);
  engine.stop();
});

test("a new turn hides the previous ghost and drops the cache", async () => {
  const { composer, env, turn, makeEngine, fetchCalls } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(composer.grow.children.length, 1);
  turn.start();
  assert.equal(composer.grow.children.length, 0);
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(composer.grow.children.length, 0);
  assert.equal(fetchCalls(), 1);
  turn.settle();
  await sleep(450);
  assert.equal(fetchCalls(), 2);
  assert.equal(composer.grow.children.length, 1);
  engine.stop();
});

test("accept refuses a hint once the draft is no longer empty", async () => {
  const { composer, env, turn, makeEngine } = await boot();
  const engine = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(composer.grow.children.length, 1);
  env.silent({ draft: "typed", draftRev: 7 });
  assert.equal(engine.accept(), false);
  assert.equal(env.calls.inserts, 0);
  assert.equal(composer.grow.children.length, 0);
  engine.stop();
});

test("a fresh engine restores the remembered hint without asking the model again", async () => {
  const { composer, turn, makeEngine, fetchCalls } = await boot();
  const first = makeEngine();
  turn.settle();
  await sleep(450);
  assert.equal(composer.grow.children.length, 1);
  first.stop();
  assert.equal(composer.grow.children.length, 0);
  const idle = makeTurn(false);
  const second = makeEngine(idle);
  assert.equal(composer.grow.children.length, 1, "session return restores the ghost");
  assert.equal(fetchCalls(), 1);
  second.stop();
});
