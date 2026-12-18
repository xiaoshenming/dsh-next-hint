import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createHintHandler, systemInstruction } from "../../plugin/routes.mjs";

const ORIGIN = "http://127.0.0.1:1234";

function fakeRequest(body) {
  const req = new EventEmitter();
  req.method = "POST";
  req.headers = {};
  req.socket = { remoteAddress: "127.0.0.1" };
  req.destroy = () => {};
  setImmediate(() => {
    req.emit("data", Buffer.from(JSON.stringify(body)));
    req.emit("end");
  });
  return req;
}

function fakeResponse() {
  const res = { status: 0, body: undefined, chunks: [], ended: false, headersSent: false };
  res.writeHead = (status) => { res.status = status; res.headersSent = true; };
  res.write = (chunk) => { res.chunks.push(String(chunk)); return true; };
  res.end = (payload) => { res.body = payload; res.ended = true; };
  res.destroy = () => {};
  return res;
}

function fakeSession() {
  return {
    deriveMessages: () => [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    requestContext: () => ({ provider: "p", model: "m" }),
    cwd: "/w",
  };
}

function frameSeams(frames, finish = { kind: "stop" }) {
  return {
    createUserMessage: (input) => input,
    BlockAssembler: class {
      constructor() { this.finish = finish; this.pushed = 0; }
      push() { this.pushed += 1; }
      blocks() {
        const text = frames[Math.min(this.pushed, frames.length - 1)] ?? "";
        return text === "" ? [] : [{ type: "text", text }];
      }
    },
    deadline: () => ({ signal: new AbortController().signal, [Symbol.dispose]() {} }),
  };
}

function fakeLlm({ chunks = 1, clock, systems = [] } = {}) {
  return {
    prepareCall: async (config) => ({
      config,
      stream: (options) => {
        systems.push(options.system);
        return (async function* () {
          for (let index = 0; index < chunks; index += 1) {
            if (clock !== undefined) clock.value += 100;
            yield { type: "chunk" };
          }
        })();
      },
    }),
  };
}

function harness(options = {}) {
  const config = {
    enabled: true,
    maxTurns: 3,
    maxInputBytes: 4000,
    maxOutputTokens: 160,
    maxHintChars: 48,
    candidateCount: 3,
    timeoutMs: 1000,
    perSessionCooldownMs: 0,
    ...(options.config ?? {}),
  };
  const clock = options.clock;
  const handler = createHintHandler({
    config,
    sessions: { get: (id) => (id === "s1" ? fakeSession() : undefined) },
    webServer: { getOrigin: () => ORIGIN, port: 1234 },
    llm: options.llm ?? fakeLlm({ chunks: options.chunks, clock }),
    llmSeams: options.seams ?? frameSeams(options.frames ?? ["run the tests"], options.finish),
    logger: { warn: () => {} },
    ...(clock === undefined ? {} : { now: () => clock.value }),
  });
  return handler;
}

async function call(handler, body) {
  const res = fakeResponse();
  await handler(fakeRequest(body), res);
  return res;
}

const linesOf = (res) => res.chunks.join("").trim().split("\n").map((line) => JSON.parse(line));

test("JSON 200 lists ordered candidates with hints[0] equal to hint", async () => {
  const handler = harness({ frames: ["run the tests\n- commit the fix\n**push the branch**\nNONE"] });
  const res = await call(handler, { sessionId: "s1" });
  assert.equal(res.status, 200);
  const payload = JSON.parse(res.body);
  assert.deepEqual(payload, { hint: "run the tests", hints: ["run the tests", "commit the fix", "push the branch"] });
  assert.equal(payload.hints[0], payload.hint);
});

test("candidateCount caps the list and the frozen contract caps it at three", async () => {
  const two = await call(harness({ config: { candidateCount: 2 }, frames: ["one\ntwo\nthree"] }), { sessionId: "s1" });
  assert.deepEqual(JSON.parse(two.body), { hint: "one", hints: ["one", "two"] });
  const many = await call(harness({ config: { candidateCount: 9 }, frames: ["one\ntwo\nthree\nfour"] }), { sessionId: "s1" });
  assert.deepEqual(JSON.parse(many.body), { hint: "one", hints: ["one", "two", "three"] });
});

test("candidateCount 1 keeps the single-candidate answer shape", async () => {
  const res = await call(harness({ config: { candidateCount: 1 }, frames: ["one\ntwo"] }), { sessionId: "s1" });
  assert.equal(res.status, 200);
  const payload = JSON.parse(res.body);
  assert.deepEqual(payload, { hint: "one", hints: ["one"] });
  assert.equal(payload.hints[0], payload.hint);
});

test("the model is asked for the configured number of candidates", async () => {
  const systems = [];
  const llm = fakeLlm({ systems });
  const handler = harness({ llm, config: { candidateCount: 2 }, frames: ["one\ntwo"] });
  await call(handler, { sessionId: "s1" });
  assert.match(systems[0], /2 different ready-to-send next messages/u);
  assert.match(systems[0], /one per line, most useful first/u);
  assert.match(systems[0], /under 48 characters/u);
  assert.match(systems[0], /no numbering, no quotes, no markdown/u);
  assert.match(systems[0], /never a question to the human/u);
  assert.match(systems[0], /Never decline/u);
  assert.match(systems[0], /NONE/u);
});

test("multi-candidate instruction is strict; one candidate keeps the old wording", () => {
  const many = systemInstruction("zh", "/w", 40, 1, 3);
  assert.match(many, /Simplified Chinese/u);
  assert.match(many, /3 different ready-to-send next messages/u);
  assert.match(many, /workspace is \/w/u);
  assert.match(many, /Never decline/u);
  const single = systemInstruction("en", "", 40);
  assert.match(single, /Write the single most useful next message/u);
  assert.doesNotMatch(single, /different ready-to-send/u);
  const retry = systemInstruction("en", "", 40, 2, 2);
  assert.match(retry, /previous reply was not a usable suggestion/u);
  assert.match(retry, /2 concrete next messages/u);
});

test("a streamed answer grows the first candidate, then ends with all candidates", async () => {
  const clock = { value: 1000 };
  const frames = ["", "run", "run the tests\n- commit the fix"];
  const res = await call(harness({ frames, chunks: 2, clock }), { sessionId: "s1", stream: true });
  assert.equal(res.status, 200);
  assert.equal(res.ended, true);
  assert.deepEqual(linesOf(res), [
    { hint: "run" },
    { hint: "run the tests" },
    { hint: "run the tests", hints: ["run the tests", "commit the fix"] },
  ]);
});

test("a stream that started but produced no usable final result clears the partial", async () => {
  const clock = { value: 1000 };
  const frames = ["", "run", "run the tests"];
  const handler = harness({ frames, chunks: 2, clock, finish: { kind: "tool-calls" } });
  const res = await call(handler, { sessionId: "s1", stream: true });
  assert.equal(res.status, 200);
  assert.deepEqual(linesOf(res), [{ hint: "run" }, { hint: "run the tests" }, { hint: "", hints: [] }]);
});
