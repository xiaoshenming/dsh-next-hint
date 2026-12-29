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
  return captured[0].factory((name) => { if (name === "react") return fakeReact; throw new Error("unexpected require: " + name); });
}

const VALUES = { enabled: true, locale: "auto", candidateCount: 3, maxTurns: 3, maxInputBytes: 4000, maxOutputTokens: 160, maxHintChars: 48, timeoutMs: 15000, perSessionCooldownMs: 0 };

function fakeContext(snapshot = { status: "ready", writable: true, value: VALUES }) {
  const calls = [];
  const writes = [];
  const form = {
    snap: snapshot, subscribe: () => () => {}, getSnapshot() { return this.snap; },
    set(key, value) { writes.push(["set", key, value]); return Promise.resolve(true); },
    mutate(ops) { writes.push(["mutate", ops]); return Promise.resolve(true); },
  };
  const slots = {
    inject(name, callback) { calls.push({ kind: "inject", name }); return callback(); },
    register(options, component) { calls.push({ kind: "register", name: options.name, options, component }); return () => {}; },
  };
  const ctx = { effect: (fn) => fn(), locale: { register: (ns, dicts) => { calls.push({ kind: "locale", dicts }); return () => {}; } }, inject: (_deps, callback) => callback(ctx), slots, configForms: { get: (ns) => { calls.push({ kind: "form", ns }); return form; } } };
  return { ctx, calls, writes, form };
}

function walk(element, visit) {
  if (element === null || typeof element !== "object") return;
  visit(element);
  for (const child of element.children ?? []) if (Array.isArray(child)) child.forEach((c) => walk(c, visit)); else walk(child, visit);
}
function find(element, predicate) { let hit = null; walk(element, (node) => { if (hit === null && predicate(node)) hit = node; }); return hit; }
const subject = { kind: "bundle", pkg: { name: "dsh-next-hint", enabled: true, rows: [] } };
const t = (key) => "T:" + key;

test("registers the bundle settings entry and hands it the next-hint form", async () => {
  const mod = await loadBundle();
  const { ctx, calls, form } = fakeContext();
  mod.apply(ctx, {});
  assert.ok(calls.some((c) => c.kind === "form" && c.ns === "next-hint"), "reads the next-hint settings namespace");
  const entry = calls.find((c) => c.kind === "register" && c.name === "plugins.bundle.settings");
  assert.ok(entry, "registers plugins.bundle.settings");
  assert.equal(entry.options.id, "next-hint");
  assert.equal(entry.options.locale, "next-hint");
  const wrapper = entry.component({ subject, t });
  assert.equal(typeof wrapper.type, "function", "the slot renders the panel component with the bound form");
  const element = wrapper.type(wrapper.props);
  assert.equal(element.type, "section");
  assert.equal(element.props["data-next-hint"], "settings");
  const controls = [];
  walk(element, (node) => { if (typeof node.type === "string" && (node.type === "input" || node.type === "select")) controls.push(node); });
  assert.equal(controls.length, 10, "checkbox, locale select, 7 numbers, route text");
  assert.equal(controls.every((c) => c.props.disabled === false), true);
  assert.equal(typeof form.set, "function");
});

test("renders nothing for other bundles or an unready form", async () => {
  const mod = await loadBundle();
  const { SettingsPanel } = mod.__internals;
  const { form } = fakeContext();
  assert.equal(SettingsPanel({ form, subject: { kind: "bundle", pkg: { name: "other" } }, t }), null);
  assert.equal(SettingsPanel({ form, subject: { kind: "plugin" }, t }), null);
  const loading = { ...form, snap: { status: "loading", writable: true, value: undefined } };
  assert.equal(SettingsPanel({ form: loading, subject, t }), null);
});

test("writes live through form.set and form.mutate", async () => {
  const mod = await loadBundle();
  const { SettingsPanel } = mod.__internals;
  const { form, writes } = fakeContext();
  const element = SettingsPanel({ form, subject, t });
  const checkbox = find(element, (n) => n.type === "input" && n.props.type === "checkbox");
  checkbox.props.onChange({ target: { checked: false } });
  assert.deepEqual(writes.at(-1), ["set", "enabled", false]);
  const select = find(element, (n) => n.type === "select");
  select.props.onChange({ target: { value: "zh" } });
  assert.deepEqual(writes.at(-1), ["set", "locale", "zh"]);
  const count = find(element, (n) => n.type === "input" && n.props.type === "number" && n.props.max === 3);
  count.props.onBlur({ target: { value: "2" } });
  assert.deepEqual(writes.at(-1), ["set", "candidateCount", 2]);
  const before = writes.length;
  count.props.onBlur({ target: { value: "9" } });
  count.props.onBlur({ target: { value: "abc" } });
  assert.equal(writes.length, before, "out-of-range and non-numeric edits are ignored");
  const route = find(element, (n) => n.type === "input" && n.props.type === "text");
  route.props.onBlur({ target: { value: "deepseek-official/deepseek-flash" } });
  assert.deepEqual(writes.at(-1), ["mutate", [{ op: "set", path: ["provider"], value: "deepseek-official" }, { op: "set", path: ["model"], value: "deepseek-flash" }]]);
  route.props.onBlur({ target: { value: "  " } });
  assert.deepEqual(writes.at(-1), ["mutate", [{ op: "unset", path: ["provider"] }, { op: "unset", path: ["model"] }]]);
  const beforeIgnored = writes.length;
  route.props.onBlur({ target: { value: "only-provider" } });
  assert.equal(writes.length, beforeIgnored, "an incomplete pair is ignored");
});

test("a read-only form disables its controls and says so", async () => {
  const mod = await loadBundle();
  const { SettingsPanel } = mod.__internals;
  const { form } = fakeContext({ status: "ready", writable: false, value: VALUES });
  const element = SettingsPanel({ form, subject, t });
  const controls = [];
  walk(element, (node) => { if (typeof node.type === "string" && (node.type === "input" || node.type === "select")) controls.push(node); });
  assert.equal(controls.every((c) => c.props.disabled === true), true);
  assert.ok(JSON.stringify(element).includes("T:set.readonly"));
});
