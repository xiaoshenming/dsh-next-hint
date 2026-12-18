import test from "node:test";
import assert from "node:assert/strict";
import { createHintStream } from "../../src/stream.mjs";

function fakeRes() {
  const res = { status: 0, chunks: [], writableEnded: false, destroyed: false };
  res.writeHead = (status) => { res.status = status; };
  res.write = (chunk) => { res.chunks.push(String(chunk)); return true; };
  return res;
}

const linesOf = (res) => res.chunks.join("").trim().split("\n").map((line) => JSON.parse(line));

test("the stream writer throttles partials and appends a final line with candidates", () => {
  let clock = 1000;
  const res = fakeRes();
  const stream = createHintStream(res, () => clock, 48, true);
  stream.partial("run");
  assert.equal(res.status, 200);
  stream.partial("run the");
  clock += 100;
  stream.partial("run the tests");
  stream.final("run the tests", ["run the tests", "commit the fix"]);
  assert.deepEqual(linesOf(res), [
    { hint: "run" },
    { hint: "run the tests" },
    { hint: "run the tests", hints: ["run the tests", "commit the fix"] },
  ]);
});

test("partials carry only the growing first candidate", () => {
  let clock = 0;
  const res = fakeRes();
  const stream = createHintStream(res, () => clock, 48, true);
  stream.partial("run");
  clock += 100;
  stream.partial("run the tests\ncommit the fix");
  assert.deepEqual(linesOf(res), [{ hint: "run" }, { hint: "run the tests" }]);
  assert.equal(stream.started, true);
});

test("the final line defaults to one candidate and an empty final clears", () => {
  const single = fakeRes();
  const one = createHintStream(single, () => 0, 48, true);
  one.partial("run");
  one.final("run");
  assert.deepEqual(linesOf(single), [{ hint: "run" }, { hint: "run", hints: ["run"] }]);

  const res = fakeRes();
  const stream = createHintStream(res, () => 0, 48, true);
  stream.partial("run");
  stream.final("", []);
  assert.equal(stream.started, true);
  assert.deepEqual(linesOf(res), [{ hint: "run" }, { hint: "", hints: [] }]);
});

test("a disabled stream writes nothing, even on final", () => {
  const off = fakeRes();
  const disabled = createHintStream(off, () => 0, 48, false);
  disabled.partial("run");
  disabled.final("run", ["run"]);
  assert.equal(disabled.started, false);
  assert.equal(off.chunks.length, 0);
});

test("an ended response is never written to", () => {
  const res = fakeRes();
  res.writableEnded = true;
  const stream = createHintStream(res, () => 0, 48, true);
  stream.partial("run");
  stream.final("run", ["run"]);
  assert.equal(stream.started, false);
  assert.equal(res.chunks.length, 0);
});
