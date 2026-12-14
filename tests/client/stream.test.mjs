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
  return { dataset: {}, closest: (selector) => (selector === "[data-composer-dock]" ? { parentElement: rootEl } : null) };
}

function makeInput() {
  let state = { draft: "", draftRev: 1, phase: "plain" };
  const listeners = [];
  const input = {
    state: {
      getSnapshot: () => state,
      subscribe: (fn) => {
        listeners.push(fn);
        return () => {};
      },
    },
    actions: { captureInsertion: () => ({ draftRev: state.draftRev }), insertText: () => true },
    focus() {},
  };
  return {
    input,
    set(next) {
      state = { ...state, ...next };
      for (const fn of [...listeners]) fn();
    },
  };
}

function makeTurn() {
  const listState = { byId: { s1: { running: true } } };
  const listeners = [];
  const list = { getSnapshot: () => listState, subscribe: (fn) => { listeners.push(fn); return () => {}; } };
  return {
    list,
    readRunning: (id) => listState.byId[id]?.running,
    settle() {
      listState.byId.s1.running = false;
      for (const fn of [...listeners]) fn();
    },
  };
}

const fakeReact = { createElement: (type, props, ...children) => ({ type, props, children }), useRef: () => ({ current: null }), useEffect: () => undefined, useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot() };

async function loadBundle() {
  const captured = [];
  globalThis.window = { __ModuleLoader__: { load: (spec) => captured.push(spec) } };
  await import(pathToFileURL(path.join(root, "plugin/client.js")).href + "?bust=" + Math.random());
  return captured[0].factory((name) => {
    if (name === "react") return fakeReact;
    throw new Error("unexpected require: " + name);
  });
}

function streamResponse(chunks, gapMs) {
  const encoder = new TextEncoder();
  let index = 0;
  return {
    status: 200,
    headers: { get: () => null },
    body: {
      getReader: () => ({
        read: async () => {
          if (gapMs !== undefined && index > 0) await sleep(gapMs);
          return index < chunks.length ? { done: false, value: encoder.encode(chunks[index++]) } : { done: true, value: undefined };
        },
      }),
    },
  };
}

async function boot(chunks, gapMs) {
  installGlobals();
  const anchor = makeAnchor();
  globalThis.document.activeElement = { focused: true };
  globalThis.fetch = async () => streamResponse(chunks, gapMs);
  const mod = await loadBundle();
  const env = makeInput();
  const turn = makeTurn();
  const engine = mod.__internals.createEngine({ sessionId: "s1", input: env.input, anchor: () => anchor, list: turn.list, readRunning: turn.readRunning });
  return { mod, env, turn, engine };
}

test("a streaming response updates the visible hint line by line", async () => {
  const { mod, turn, engine } = await boot(['{"hint":"run"}\n{"hint":"run the tests"}\n']);
  turn.settle();
  await sleep(450);
  assert.equal(mod.__internals.visible.get("s1"), "run the tests");
  engine.stop();
});

test("an empty streamed hint clears the partial text", async () => {
  const { mod, turn, engine } = await boot(['{"hint":"run"}\n{"hint":""}\n']);
  turn.settle();
  await sleep(450);
  assert.equal(mod.__internals.visible.has("s1"), false);
  engine.stop();
});

test("Esc during a stream stops later chunks from repainting the ghost", async () => {
  const { mod, turn, engine } = await boot(['{"hint":"run the"}\n', '{"hint":"run the tests"}\n'], 150);
  turn.settle();
  await sleep(450);
  assert.equal(mod.__internals.visible.get("s1"), "run the");
  globalThis.document.dispatch("keydown", { key: "Escape", isComposing: false, keyCode: 0, preventDefault() {}, stopPropagation() {} });
  await sleep(250);
  assert.equal(mod.__internals.visible.has("s1"), false);
  engine.stop();
});

test("a streamed trailing line without a newline still lands", async () => {
  const { mod, turn, engine } = await boot(['{"hint":"run the tests"}']);
  turn.settle();
  await sleep(450);
  assert.equal(mod.__internals.visible.get("s1"), "run the tests");
  engine.stop();
});
