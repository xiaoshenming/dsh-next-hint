import test from "node:test";
import assert from "node:assert/strict";
import { createHintStream } from "../../src/stream.mjs";

function fakeRes() {
  const res = { status: 0, chunks: [], writableEnded: false, destroyed: false };
  res.writeHead = (status) => { res.status = status; };
  res.write = (chunk) => { res.chunks.push(String(chunk)); return true; };
  return res;
}

const hintsOf = (res) => res.chunks.join("").trim().split("\n").map((line) => JSON.parse(line).hint);

test("the stream writer throttles partials and never duplicates the final line", () => {
  let clock = 1000;
  const res = fakeRes();
  const stream = createHintStream(res, () => clock, 48, true);
  stream.partial("run");
  assert.equal(res.status, 200);
  stream.partial("run the");
  clock += 100;
  stream.partial("run the tests");
  stream.final("run the tests");
  assert.deepEqual(hintsOf(res), ["run", "run the tests"]);
});

test("a disabled stream writes nothing; an empty final clears", () => {
  const off = fakeRes();
  const disabled = createHintStream(off, () => 0, 48, false);
  disabled.partial("run");
  disabled.final("run");
  assert.equal(disabled.started, false);
  assert.equal(off.chunks.length, 0);
  const res = fakeRes();
  const stream = createHintStream(res, () => 0, 48, true);
  stream.partial("run");
  stream.final("");
  assert.equal(stream.started, true);
  assert.deepEqual(hintsOf(res), ["run", ""]);
});
