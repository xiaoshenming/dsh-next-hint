import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createHintHandler } from "../../plugin/routes.mjs";

function fakeRequest(body) {
  const req = new EventEmitter();
  req.method = "POST";
  req.headers = {};
  req.socket = { remoteAddress: "127.0.0.1" };
  req.destroy = () => {};
  setImmediate(() => { req.emit("data", Buffer.from(JSON.stringify(body))); req.emit("end"); });
  return req;
}

function fakeResponse() {
  const res = { status: 0, body: undefined, ended: false, headersSent: false };
  res.writeHead = (status) => { res.status = status; res.headersSent = true; };
  res.write = () => true;
  res.end = (payload) => { res.body = payload; res.ended = true; };
  res.destroy = () => {};
  return res;
}

function fakeSeams(text = "run the tests") {
  return {
    createUserMessage: (input) => input,
    BlockAssembler: class {
      constructor() { this.finish = { kind: "stop" }; }
      push() {}
      blocks() { return [{ type: "text", text }]; }
    },
    deadline: () => ({ signal: new AbortController().signal, [Symbol.dispose]() {} }),
  };
}

function fakeLlm(calls) {
  return {
    prepareCall: async (config, _signal, configure) => {
      const model = { reasoning: { efforts: [{ id: "minimal" }, { id: "high" }] } };
      calls.push({ config, configured: typeof configure === "function" ? configure({ kept: true }, model) : undefined });
      return { config, stream: () => (async function* () { yield { type: "chunk" }; })() };
    },
  };
}

function harness(hintSlot) {
  const calls = [];
  const handler = createHintHandler({
    config: {
      enabled: true, maxTurns: 3, maxInputBytes: 4000, maxOutputTokens: 160,
      maxHintChars: 48, candidateCount: 1, timeoutMs: 1000, perSessionCooldownMs: 0,
    },
    sessions: {
      get: (id) => id === "s1" ? {
        deriveMessages: () => [{ role: "user", content: [{ type: "text", text: "hello" }] }],
        requestContext: () => ({ provider: "p", model: "m" }),
        cwd: "/w",
      } : undefined,
    },
    webServer: { getOrigin: () => "http://127.0.0.1:1234", port: 1234 },
    llm: fakeLlm(calls),
    llmSeams: fakeSeams(),
    logger: { warn: () => {} },
    ...(hintSlot === undefined ? {} : { hintSlot }),
  });
  return { handler, calls };
}

async function call(handler, body) {
  const res = fakeResponse();
  await handler(fakeRequest(body), res);
  return res;
}

test("a bound auxiliary-model slot chooses the route and configure of the call", async () => {
  const seen = [];
  const hintSlot = {
    resolve: async (primary, signal) => {
      seen.push([primary, signal]);
      return { route: { provider: "aux", model: "flash" }, configure: (controls) => ({ ...controls, reasoningEffort: "high" }) };
    },
  };
  const { handler, calls } = harness(hintSlot);
  const res = await call(handler, { sessionId: "s1" });
  assert.equal(res.status, 200);
  assert.deepEqual(seen[0][0], { provider: "p", model: "m" });
  assert.ok(seen[0][1] instanceof AbortSignal);
  assert.equal(calls[0].config.provider, "aux");
  assert.equal(calls[0].config.model, "flash");
  assert.equal(calls[0].config.maxTokens, 160);
  assert.deepEqual(calls[0].configured, { kept: true, reasoningEffort: "high" });
});

test("a failing slot falls back to the session route and the cheapest effort", async () => {
  const hintSlot = { resolve: async () => { throw new Error("AUXILIARY_MODEL_UNAVAILABLE"); } };
  const { handler, calls } = harness(hintSlot);
  const res = await call(handler, { sessionId: "s1" });
  assert.equal(res.status, 200);
  assert.equal(calls[0].config.provider, "p");
  assert.equal(calls[0].config.model, "m");
  assert.deepEqual(calls[0].configured, { kept: true, reasoningEffort: "minimal" });
});

test("without a slot the handler keeps the session route", async () => {
  const { handler, calls } = harness(undefined);
  const res = await call(handler, { sessionId: "s1" });
  assert.equal(res.status, 200);
  assert.deepEqual(calls[0].config, { provider: "p", model: "m", maxTokens: 160 });
  assert.deepEqual(calls[0].configured, { kept: true, reasoningEffort: "minimal" });
});
