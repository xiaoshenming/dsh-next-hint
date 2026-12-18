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
    locale: { register: (ns, dicts) => { calls.push({ kind: "locale", ns, dicts }); return () => {}; } },
    inject: (_deps, callback) => callback(ctx),
    slots,
  };
  return { ctx, calls };
}

const badgeKinds = (element) => element.children.slice(1).map((child) => child.props["data-next-hint"]);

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
  assert.equal(entry.options.priority, 50, "chain ordering reads priority, not order");
  assert.equal(entry.options.order, undefined);
  assert.equal(entry.options.select({ sessionId: "s1" }), null, "declines while no hint is visible");
  mod.__internals.visible.set("s1", { text: "run the tests", index: 1, total: 3 });
  assert.deepEqual(entry.options.select({ sessionId: "s1" }), { text: "run the tests", index: 1, total: 3 });
  assert.equal(entry.options.select({ sessionId: "s2" }), null, "never leaks across sessions");
  mod.__internals.visible.delete("s1");
});

test("publishing a hint re-registers the chain entry so the slot re-runs select", async () => {
  const mod = await loadBundle();
  const { ctx, calls } = fakeContext();
  mod.apply(ctx, {});
  const count = () => calls.filter((call) => call.kind === "register" && call.name === "conversation.input.placeholder").length;
  assert.equal(count(), 1);
  mod.__internals.visible.set("s1", { text: "x", index: 0, total: 1 });
  mod.__internals.publish();
  assert.equal(count(), 2, "a fresh entry bumps the slot version");
  assert.equal(calls.filter((call) => call.kind === "dispose" && call.name === "conversation.input.placeholder").length, 1);
  mod.__internals.visible.clear();
});

test("the placeholder component renders the visible text, Tab hint and no counter or cycle hint for one candidate", async () => {
  const mod = await loadBundle();
  const t = (key) => "T:" + key;
  const { visible } = mod.__internals;
  assert.equal(mod.__internals.PlaceholderHint({ sessionId: "s1", t }), null, "nothing visible renders nothing");
  visible.set("s1", { text: "run the tests", index: 0, total: 1 });
  const element = mod.__internals.PlaceholderHint({ sessionId: "s1", t });
  assert.equal(element.type, "span");
  assert.equal(element.props["data-next-hint"], "ghost");
  assert.equal(element.props["data-composer-ghost"], "");
  assert.equal(element.children.length, 2, "single candidate shows text and accept only");
  assert.equal(element.children[0], "run the tests");
  assert.equal(element.children[1].props["data-next-hint"], "hint-key");
  assert.equal(element.children[1].children[0], "T:ghost.accept");
  assert.deepEqual(badgeKinds(element), ["hint-key"]);
  visible.set("s1", { text: "done", index: 0, total: 1 });
  assert.equal(mod.__internals.PlaceholderHint({ sessionId: "s1", t }).children[0], "done", "streamed text is read live");
  visible.delete("s1");
});

test("the placeholder component shows the current candidate with a counter and cycle hint when there are several", async () => {
  const mod = await loadBundle();
  const t = (key) => "T:" + key;
  const { visible } = mod.__internals;
  visible.set("s1", { text: "run all tests", index: 1, total: 3 });
  const element = mod.__internals.PlaceholderHint({ sessionId: "s1", t });
  assert.equal(element.children[0], "run all tests");
  assert.equal(element.children[1].props["data-next-hint"], "hint-key");
  assert.equal(element.children[1].children[0], "T:ghost.accept");
  assert.equal(element.children[2].props["data-next-hint"], "hint-count");
  assert.equal(element.children[2].children[0], "2/3");
  assert.equal(element.children[3].props["data-next-hint"], "hint-key");
  assert.equal(element.children[3].children[0], "T:ghost.cycle");
  visible.set("s1", { text: "run the test suite", index: 2, total: 3 });
  const next = mod.__internals.PlaceholderHint({ sessionId: "s1", t });
  assert.equal(next.children[0], "run the test suite");
  assert.equal(next.children[2].children[0], "3/3");
  visible.delete("s1");
});

test("zh and en dictionaries carry the accept and cycle key hints", async () => {
  const mod = await loadBundle();
  const { ctx, calls } = fakeContext();
  mod.apply(ctx, {});
  const entry = calls.find((call) => call.kind === "locale" && call.ns === "next-hint");
  assert.ok(entry, "locale dictionaries are registered");
  assert.equal(entry.dicts.zh["ghost.accept"], "Tab 采纳");
  assert.equal(entry.dicts.zh["ghost.cycle"], "Alt+↑↓ 换一条");
  assert.equal(entry.dicts.en["ghost.accept"], "Tab to accept");
  assert.equal(entry.dicts.en["ghost.cycle"], "Alt+↑↓ to switch");
});
