import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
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

function fakeContext() {
  const calls = [];
  const slots = {
    inject(name, callback) {
      calls.push({ kind: "inject", name });
      return callback();
    },
    register(options, component) {
      calls.push({ kind: "register", name: options.name, options, component });
      return () => {
        calls.push({ kind: "dispose", name: options.name });
      };
    },
  };
  const ctx = {
    effect: (fn) => fn(),
    locale: { register: () => () => {} },
    inject: (_deps, callback) => callback(ctx),
    slots,
  };
  return { ctx, calls };
}

test("registers the official conversation.input.placeholder chain slot", async () => {
  const mod = await loadBundle();
  const { ctx, calls } = fakeContext();
  mod.apply(ctx, {});
  const names = calls.filter((call) => call.kind === "inject").map((call) => call.name);
  assert.ok(names.includes("conversation.composer.dock"));
  assert.ok(names.includes("conversation.input.placeholder"));
  const entry = calls.find((call) => call.kind === "register" && call.name === "conversation.input.placeholder");
  assert.ok(entry, "the placeholder entry is registered");
  assert.equal(typeof entry.options.select, "function", "a chain entry carries select()");
  assert.equal(entry.options.locale, "next-hint");
  assert.equal(entry.options.select({ sessionId: "s1" }), null, "declines while no hint is visible");
  mod.__internals.visible.set("s1", "run the tests");
  assert.deepEqual(entry.options.select({ sessionId: "s1" }), { text: "run the tests" });
  assert.equal(entry.options.select({ sessionId: "s2" }), null, "never leaks across sessions");
  mod.__internals.visible.delete("s1");
});

test("publishing a hint re-registers the chain entry so the slot re-runs select", async () => {
  const mod = await loadBundle();
  const { ctx, calls } = fakeContext();
  mod.apply(ctx, {});
  const count = () => calls.filter((call) => call.kind === "register" && call.name === "conversation.input.placeholder").length;
  assert.equal(count(), 1);
  mod.__internals.visible.set("s1", "x");
  mod.__internals.publish();
  assert.equal(count(), 2, "a fresh entry bumps the slot version");
  assert.equal(calls.filter((call) => call.kind === "dispose" && call.name === "conversation.input.placeholder").length, 1);
  mod.__internals.visible.clear();
});

test("the placeholder component renders the visible text and the Tab key hint", async () => {
  const mod = await loadBundle();
  const t = (key) => "T:" + key;
  const { visible } = mod.__internals;
  assert.equal(mod.__internals.PlaceholderHint({ sessionId: "s1", t }), null, "nothing visible renders nothing");
  visible.set("s1", "run the tests");
  const element = mod.__internals.PlaceholderHint({ sessionId: "s1", t });
  assert.equal(element.type, "span");
  assert.equal(element.props["data-next-hint"], "ghost");
  assert.equal(element.props["data-composer-ghost"], "");
  assert.equal(element.children[0], "run the tests");
  assert.equal(element.children[1].props["data-next-hint"], "hint-key");
  assert.equal(element.children[1].children[0], "T:ghost.accept");
  visible.set("s1", "done");
  assert.equal(mod.__internals.PlaceholderHint({ sessionId: "s1", t }).children[0], "done", "streamed text is read live");
  visible.delete("s1");
});
