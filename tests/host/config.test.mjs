import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveConfig } from "../../plugin/index.mjs";

const source = readFileSync(new URL("../../plugin/index.mjs", import.meta.url), "utf8");

test("host defaults enable three candidates and the smaller budget", () => {
  const resolved = resolveConfig({});
  assert.equal(resolved.candidateCount, 3);
  assert.equal(resolved.maxInputBytes, 4000);
  assert.equal(resolved.maxOutputTokens, 160);
  assert.equal(resolved.maxTurns, 3);
  assert.equal(resolved.maxHintChars, 48);
});

test("configured values override defaults and provider/model stay paired", () => {
  assert.equal(resolveConfig({ candidateCount: 1 }).candidateCount, 1);
  assert.equal(resolveConfig({ maxInputBytes: 8000 }).maxInputBytes, 8000);
  assert.throws(() => resolveConfig({ provider: "p" }), /provider and model must be configured together/u);
});

test("the settings schema mirrors the candidate count and budget defaults", () => {
  assert.match(source, /candidateCount: z\.number\(\)\.step\(1\)\.min\(1\)\.max\(3\)\.default\(3\)/u);
  assert.match(source, /maxInputBytes: z\.number\(\)\.step\(1\)\.min\(512\)\.max\(65536\)\.default\(4000\)/u);
  assert.match(source, /maxOutputTokens: z\.number\(\)\.step\(1\)\.min\(32\)\.max\(1024\)\.default\(160\)/u);
});
