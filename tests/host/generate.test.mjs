import test from "node:test";
import assert from "node:assert/strict";
import { cleanHint, cleanHints, requestHint } from "../../src/generate.mjs";

const ok = { ok: true };

test("cleanHint takes one plain line", () => {
  assert.equal(cleanHint("Run the tests first.\nThen commit.", 80), "Run the tests first.");
  assert.equal(cleanHint("- **Add a test for this.**", 80), "Add a test for this.");
  assert.equal(cleanHint('  "  ship it  "  ', 80), "ship it");
  assert.equal(cleanHint("\n\n", 80), "");
  assert.equal(cleanHint("NONE", 80), "", "the instruction's null answer is not a hint");
  assert.equal(cleanHint("none.", 80), "none.", "punctuation makes it a real sentence");
});

test("cleanHint truncates to the code-point budget", () => {
  assert.equal(cleanHint("abcdefghij", 4), "abcd");
  assert.equal(Array.from(cleanHint("继续检查一下这个文件", 3)).length, 3);
});

test("cleanHint discards a runaway answer", () => {
  assert.equal(cleanHint("x".repeat(500), 10), "");
  assert.equal(cleanHint("x".repeat(30), 10), "x".repeat(10), "a merely long hint is truncated, not dropped");
});

test("cleanHints returns ordered, cleaned, distinct candidates", () => {
  const raw = [
    "1. **Run the tests.**",
    "- Run the tests.",
    "  * commit the fix  ",
    "NONE",
    "",
    "  2) Run the tests.  ",
    '"push the branch"',
    "x".repeat(401),
  ].join("\n");
  assert.deepEqual(cleanHints(raw, 80, 3), ["Run the tests.", "commit the fix", "push the branch"]);
});

test("cleanHints skips empty and NONE-like lines, then takes the first usable one", () => {
  assert.equal(cleanHint("NONE\nrun the tests", 80), "run the tests");
  assert.deepEqual(cleanHints("\n n/a \n无\n" + "x".repeat(401) + "\nkeep this", 80, 3), ["keep this"]);
  assert.deepEqual(cleanHints(42, 80, 3), []);
  assert.deepEqual(cleanHints("a\nb", 80, 0), []);
});

test("cleanHints truncates each candidate, dedupes after truncation, and caps the count", () => {
  const raw = "abcdefghij\nabcdefghijKLM\nlast one";
  assert.deepEqual(cleanHints(raw, 4, 3), ["abcd", "last"]);
  assert.deepEqual(cleanHints(raw, 80, 2), ["abcdefghij", "abcdefghijKLM"]);
  assert.deepEqual(cleanHints(raw, 80, 10), ["abcdefghij", "abcdefghijKLM", "last one"]);
  assert.equal(Array.from(cleanHints("继续检查一下这个文件\n完成它", 3, 2)[0]).length, 3);
});

function fakes({ chunks = [], finish = { kind: "stop" }, blocks = [{ type: "text", text: "do it" }], fail, model = { reason: "test" } } = {}) {
  const calls = [];
  const configured = [];
  return {
    calls,
    configured,
    deps: {
      prepareCall: async (config, _signal, configure) => {
        calls.push(config);
        if (configure !== undefined) configured.push(configure({ kept: true }, model));
        if (fail !== undefined) throw fail;
        return {
          config: { ...config, provider: "p", model: "m" },
          stream: (options) => {
            calls.push(options);
            return (async function* () {
              for (const chunk of chunks) yield chunk;
            })();
          },
        };
      },
      createUserMessage: (input) => input,
      BlockAssembler: class {
        constructor() {
          this.finish = finish;
        }
        push() {}
        blocks() {
          return blocks;
        }
      },
      deadline: (signal) => {
      const controller = new AbortController();
      const onAbort = () => controller.abort(signal?.reason);
      if (signal === undefined) {
        // no caller signal: a plain deadline
      } else if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
      return {
        signal: controller.signal,
        [Symbol.dispose]() {
          signal?.removeEventListener("abort", onAbort);
        },
      };
    },
    },
  };
}

const base = {
  route: { provider: "p", model: "m" },
  system: "sys",
  transcript: "hello",
  sessionId: "s1",
  timeoutMs: 1000,
  maxOutputTokens: 128,
  maxHintChars: 80,
};

test("requestHint returns the cleaned hint and candidate list", async () => {
  const { deps, calls } = fakes();
  assert.deepEqual(await requestHint(deps, base), { ok: true, hint: "do it", hints: ["do it"] });
  assert.equal(calls[0].maxTokens, 128, "output tokens are capped");
  assert.equal(calls[1].purpose, "next-hint");
  assert.equal(calls[1].system, "sys");
});

test("requestHint returns multiple candidates up to maxCandidates", async () => {
  const multi = fakes({ blocks: [{ type: "text", text: "run the tests\n- commit the fix\n**push the branch**\nNONE" }] });
  assert.deepEqual(await requestHint(multi.deps, { ...base, maxCandidates: 3 }), {
    ok: true,
    hint: "run the tests",
    hints: ["run the tests", "commit the fix", "push the branch"],
  });
  const capped = fakes({ blocks: [{ type: "text", text: "one\ntwo\nthree" }] });
  const two = await requestHint(capped.deps, { ...base, maxCandidates: 2 });
  assert.deepEqual(two.hints, ["one", "two"]);
  assert.equal(two.hint, two.hints[0]);
  const single = fakes({ blocks: [{ type: "text", text: "one\ntwo" }] });
  assert.deepEqual(await requestHint(single.deps, base), { ok: true, hint: "one", hints: ["one"] });
  const none = fakes({ blocks: [{ type: "text", text: "NONE\nn/a" }] });
  assert.deepEqual(await requestHint(none.deps, { ...base, maxCandidates: 3 }), { ok: false, reason: "empty" });
});

test("requestHint asks for the cheapest reasoning level", async () => {
  const withEfforts = fakes({ model: { reasoning: { efforts: [{ id: "minimal" }, { id: "max" }] } } });
  await requestHint(withEfforts.deps, base);
  assert.deepEqual(withEfforts.configured[0], { kept: true, reasoningEffort: "minimal" });

  const noEfforts = fakes({ model: {} });
  await requestHint(noEfforts.deps, base);
  assert.deepEqual(noEfforts.configured[0], { kept: true }, "a model without effort levels is left alone");
});

test("requestHint uses an explicit configure function instead of the cheapest effort", async () => {
  const custom = fakes({ model: { reasoning: { efforts: [{ id: "minimal" }, { id: "high" }] } } });
  await requestHint(custom.deps, { ...base, configure: (controls) => ({ ...controls, reasoningEffort: "high" }) });
  assert.deepEqual(custom.configured[0], { kept: true, reasoningEffort: "high" });
});

test("requestHint keeps usable lines from a truncated finish", async () => {
  const truncated = fakes({ finish: { kind: "max-tokens" }, blocks: [{ type: "text", text: "run the tests" }] });
  assert.deepEqual(await requestHint(truncated.deps, base), { ok: true, hint: "run the tests", hints: ["run the tests"] });

  const truncatedMulti = fakes({ finish: { kind: "max-tokens" }, blocks: [{ type: "text", text: "run the tests\ncommit the fix" }] });
  assert.deepEqual(await requestHint(truncatedMulti.deps, { ...base, maxCandidates: 3 }), {
    ok: true,
    hint: "run the tests",
    hints: ["run the tests", "commit the fix"],
  });

  const nothingUsable = fakes({ finish: { kind: "max-tokens" }, blocks: [] });
  assert.deepEqual(await requestHint(nothingUsable.deps, base), { ok: false, reason: "finish-max-tokens" });
});

test("requestHint refuses a finish that cannot carry a hint", async () => {
  const { deps } = fakes({ finish: { kind: "tool-calls" } });
  assert.deepEqual(await requestHint(deps, base), { ok: false, reason: "finish-tool-calls" });
});

test("requestHint refuses empty output", async () => {
  const { deps } = fakes({ blocks: [{ type: "text", text: "  " }] });
  assert.deepEqual(await requestHint(deps, base), { ok: false, reason: "empty" });
});

test("requestHint classifies failures instead of throwing", async () => {
  const coded = Object.assign(new Error("rate limited"), { code: "RATE_LIMITED" });
  assert.deepEqual(await requestHint(fakes({ fail: coded }).deps, base), { ok: false, reason: "RATE_LIMITED" });
  const aborted = Object.assign(new Error("stop"), { name: "AbortError" });
  assert.deepEqual(await requestHint(fakes({ fail: aborted }).deps, base), { ok: false, reason: "aborted" });
  assert.deepEqual(await requestHint(fakes({ fail: new Error("boom") }).deps, base), { ok: false, reason: "error" });
});
