import test from "node:test";
import assert from "node:assert/strict";
import { resolveHintCall, resolveRoute } from "../../src/route.mjs";

const sessionWith = (context) => ({ requestContext: () => context });

test("resolveRoute follows the session and lets config override it", () => {
  assert.deepEqual(resolveRoute(sessionWith({ provider: "p", model: "m" }), {}), { provider: "p", model: "m" });
  assert.deepEqual(resolveRoute(sessionWith({ provider: "p", model: "m" }), { provider: "x", model: "y" }), { provider: "x", model: "y" });
  assert.deepEqual(resolveRoute({ requestContext: () => { throw new Error("boom"); } }, {}), {});
  assert.deepEqual(resolveRoute(sessionWith(undefined), {}), {});
});

test("without a slot resolveHintCall returns the session route only", async () => {
  const call = await resolveHintCall(sessionWith({ provider: "p", model: "m" }), {}, undefined, undefined);
  assert.deepEqual(call, { route: { provider: "p", model: "m" }, configure: undefined });
});

test("a bound slot receives the primary route and signal, and wins the call", async () => {
  const seen = [];
  const configure = (controls) => controls;
  const slot = {
    resolve: async (primary, signal) => {
      seen.push([primary, signal]);
      return { route: { provider: "aux", model: "flash" }, configure };
    },
  };
  const signal = new AbortController().signal;
  const call = await resolveHintCall(sessionWith({ provider: "p", model: "m" }), {}, slot, signal);
  assert.deepEqual(call, { route: { provider: "aux", model: "flash" }, configure });
  assert.deepEqual(seen[0][0], { provider: "p", model: "m" });
  assert.equal(seen[0][1], signal);
});

test("the configured provider/model pair is the primary route the slot sees", async () => {
  let primary;
  const slot = { resolve: async (given) => { primary = given; return { route: { provider: "fixed", model: "f" } }; } };
  const call = await resolveHintCall(sessionWith({ provider: "p", model: "m" }), { provider: "c", model: "d" }, slot, undefined);
  assert.deepEqual(primary, { provider: "c", model: "d" });
  assert.deepEqual(call.route, { provider: "fixed", model: "f" });
  assert.equal(call.configure, undefined);
});

test("a missing primary route reaches the slot as undefined", async () => {
  let args = "unset";
  const slot = { resolve: async (...rest) => { args = rest; return { route: { provider: "aux", model: "flash" } }; } };
  const call = await resolveHintCall(sessionWith(undefined), {}, slot, undefined);
  assert.equal(args[0], undefined);
  assert.deepEqual(call.route, { provider: "aux", model: "flash" });
});

test("a throwing or malformed slot falls back to the session route", async () => {
  const throwing = { resolve: async () => { throw new Error("AUXILIARY_MODEL_UNAVAILABLE"); } };
  const failed = await resolveHintCall(sessionWith({ provider: "p", model: "m" }), {}, throwing, undefined);
  assert.deepEqual(failed, { route: { provider: "p", model: "m" }, configure: undefined });
  const malformed = { resolve: async () => ({ route: { provider: 7 } }) };
  const rejected = await resolveHintCall(sessionWith({ provider: "p", model: "m" }), {}, malformed, undefined);
  assert.deepEqual(rejected.route, { provider: "p", model: "m" });
  const empty = { resolve: async () => undefined };
  const none = await resolveHintCall(sessionWith({ provider: "p", model: "m" }), {}, empty, undefined);
  assert.deepEqual(none.route, { provider: "p", model: "m" });
});
