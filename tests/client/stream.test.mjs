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
  const inside = { focused: true };
  const rootEl = { querySelector: () => null, contains: (el) => el != null && el === inside };
  return { anchor: { dataset: {}, closest: (selector) => (selector === "[data-composer-dock]" ? { parentElement: rootEl } : null) }, inside };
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
  const { anchor, inside } = makeAnchor();
  globalThis.document.activeElement = inside;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return streamResponse(chunks, gapMs);
  };
  const mod = await loadBundle();
  const env = makeInput();
  const turn = makeTurn();
  const engine = mod.__internals.createEngine({ sessionId: "s1", input: env.input, anchor: () => anchor, list: turn.list, readRunning: turn.readRunning });
  return { mod, env, turn, engine, fetchCalls: () => fetchCalls, visible: mod.__internals.visible, remembered: mod.__internals.remembered };
}

test("a streaming response grows the visible partial candidate", async () => {
  const { mod, turn, engine, remembered } = await boot(['{"hint":"run"}\n{"hint":"run the tests"}\n']);
  turn.settle();
  await sleep(450);
  assert.deepEqual(mod.__internals.visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  assert.equal(remembered.has("s1"), false, "a partial-only stream is never remembered");
  engine.stop();
});

test("the final hints array replaces the partial list and shows index zero", async () => {
  const { visible, remembered, turn, engine } = await boot(
    ['{"hint":"run the"}\n', '{"hint":"run the tests","hints":["run the tests","run all tests","run the tests now"]}\n'],
    150,
  );
  turn.settle();
  await sleep(450);
  assert.deepEqual(visible.get("s1"), { text: "run the", index: 0, total: 1 }, "partial shows one candidate");
  await sleep(220);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 3 }, "final candidates replace the partial");
  assert.deepEqual(remembered.get("s1"), { hints: ["run the tests", "run all tests", "run the tests now"], index: 0 });
  engine.stop();
});

test("a final list that changes nothing does not notify, a wider list does", async () => {
  const same = await boot(['{"hint":"run the tests"}\n', '{"hint":"run the tests","hints":["run the tests"]}\n'], 100);
  let sameNotified = 0;
  const offSame = same.mod.__internals.subscribe(() => { sameNotified += 1; });
  same.turn.settle();
  await sleep(650);
  assert.deepEqual(same.visible.get("s1"), { text: "run the tests", index: 0, total: 1 });
  assert.equal(sameNotified, 0, "same text and total cause no re-render");
  offSame();
  same.engine.stop();

  const wider = await boot(['{"hint":"run the tests"}\n', '{"hint":"run the tests","hints":["run the tests","run all tests"]}\n'], 100);
  let widerNotified = 0;
  const offWider = wider.mod.__internals.subscribe(() => { widerNotified += 1; });
  wider.turn.settle();
  await sleep(650);
  assert.deepEqual(wider.visible.get("s1"), { text: "run the tests", index: 0, total: 2 });
  assert.equal(widerNotified, 1, "a wider final list notifies the mounted placeholder");
  offWider();
  wider.engine.stop();
});

test("a partial-only stream is never remembered and does not restore", async () => {
  const { env, turn, engine, visible, remembered, fetchCalls } = await boot(['{"hint":"run"}\n{"hint":"run the tests"}\n']);
  turn.settle();
  await sleep(450);
  assert.equal(visible.get("s1").text, "run the tests");
  assert.equal(remembered.has("s1"), false);
  env.set({ draft: "x" });
  env.set({ draft: "" });
  assert.equal(visible.has("s1"), false, "nothing comes back from the cache");
  assert.equal(fetchCalls(), 1);
  engine.stop();
});

test("an empty streamed hint clears the partial text", async () => {
  const { mod, turn, engine } = await boot(['{"hint":"run"}\n{"hint":"","hints":[]}\n']);
  turn.settle();
  await sleep(450);
  assert.equal(mod.__internals.visible.has("s1"), false);
  assert.equal(mod.__internals.remembered.has("s1"), false);
  engine.stop();
});

test("Esc during a stream stops later chunks from repainting the ghost and caches nothing", async () => {
  const { mod, turn, engine } = await boot(
    ['{"hint":"run the"}\n', '{"hint":"run the tests","hints":["run the tests","run all tests"]}\n'],
    150,
  );
  turn.settle();
  await sleep(450);
  assert.deepEqual(mod.__internals.visible.get("s1"), { text: "run the", index: 0, total: 1 });
  globalThis.document.dispatch("keydown", { key: "Escape", isComposing: false, keyCode: 0, preventDefault() {}, stopPropagation() {} });
  await sleep(250);
  assert.equal(mod.__internals.visible.has("s1"), false);
  assert.equal(mod.__internals.remembered.has("s1"), false, "a dismissed final is not cached");
  engine.stop();
});

test("a streamed trailing final line without a newline still lands and is remembered", async () => {
  const { visible, remembered, turn, engine } = await boot(['{"hint":"run the tests","hints":["run the tests","run all tests"]}']);
  turn.settle();
  await sleep(450);
  assert.deepEqual(visible.get("s1"), { text: "run the tests", index: 0, total: 2 });
  assert.deepEqual(remembered.get("s1"), { hints: ["run the tests", "run all tests"], index: 0 });
  engine.stop();
});
