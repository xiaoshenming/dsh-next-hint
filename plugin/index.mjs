/**
 * Host half of dsh-next-hint.
 *
 * Contract: docs/IMPLEMENTATION-CONTRACT.md. Design: docs/adr/0004.
 * The browser half decides when to ask; this half owns the model call.
 *
 * Official packages are loaded lazily: a host whose resolver cannot reach them
 * must mount this plugin without the route rather than fail the profile boot.
 */

import { registerHintRoute } from "./routes.mjs";

export const name = "next-hint";

/** Services this half needs: the model, the session store, the HTTP carrier, the admission fence. */
export const inject = ["llm", "sessions", "webServer", "connection"];

/** Settings page schema, or undefined when schemastery is unreachable. */
export let Config;

async function loadSchemastery() {
  const loaded = await import("@deepseek-ai/schemastery");
  return loaded.default ?? loaded;
}

try {
  const z = await loadSchemastery();
  // Every field is volatile so the Plugin Manager's settings form edits them live
  // (cordis passes Volatile<T> references; resolveConfig reads them through current()).
  Config = z.object({
    enabled: z.boolean().default(true).volatile(),
    provider: z.string().volatile(),
    model: z.string().volatile(),
    locale: z.union([z.const("auto"), z.const("zh"), z.const("en")]).default("auto").volatile(),
    maxTurns: z.number().step(1).min(1).max(8).default(3).volatile(),
    maxInputBytes: z.number().step(1).min(512).max(65536).default(4000).volatile(),
    maxOutputTokens: z.number().step(1).min(32).max(1024).default(160).volatile(),
    maxHintChars: z.number().step(1).min(8).max(200).default(48).volatile(),
    candidateCount: z.number().step(1).min(1).max(3).default(3).volatile(),
    timeoutMs: z.number().step(1).min(1000).max(60000).default(15000).volatile(),
    perSessionCooldownMs: z.number().step(1).min(0).max(600000).default(0).volatile(),
  });
} catch {
  Config = undefined;
}

/** Defaults applied even when the loader supplies no schema-resolved config. */
const DEFAULTS = deepFreeze({
  enabled: true,
  locale: "auto",
  maxTurns: 3,
  maxInputBytes: 4000,
  maxOutputTokens: 160,
  maxHintChars: 48,
  candidateCount: 3,
  timeoutMs: 15000,
  perSessionCooldownMs: 0,
});

/** Shallow freeze, enough for a flat configuration record. */
function deepFreeze(value) {
  return Object.freeze(value);
}

/**
 * Validate configuration the schema cannot express and fill absent defaults.
 * @param {any} config - loader-supplied configuration.
 * @returns {any} the resolved configuration.
 */
/** Read a cordis volatile reference (`{ get() }`) or a plain value. */
function current(value) {
  return value !== null && typeof value === "object" && typeof value.get === "function" ? value.get() : value;
}

/**
 * Validate configuration the schema cannot express and fill absent defaults.
 * Volatile references become live getters, so edits apply without a reload.
 * @param {any} config - loader-supplied configuration.
 * @returns {any} the resolved configuration.
 */
export function resolveConfig(config) {
  const source = config ?? {};
  const values = {};
  for (const [key, raw] of Object.entries(source)) values[key] = current(raw);
  const hasProvider = typeof values.provider === "string" && values.provider !== "";
  const hasModel = typeof values.model === "string" && values.model !== "";
  if (hasProvider !== hasModel) {
    throw new Error("next-hint: provider and model must be configured together");
  }
  const resolved = { ...DEFAULTS };
  for (const [key, value] of Object.entries(values)) if (value !== undefined) resolved[key] = value;
  for (const [key, raw] of Object.entries(source)) {
    if (raw !== null && typeof raw === "object" && typeof raw.get === "function") {
      Object.defineProperty(resolved, key, { get: () => current(raw), enumerable: true, configurable: true });
    }
  }
  return resolved;
}

/**
 * Build a deadline that also honours the caller's signal.
 * @param {AbortSignal | undefined} signal
 * @param {number} timeoutMs
 * @param {string} code
 * @returns {{ signal: AbortSignal, [Symbol.dispose]: () => void }}
 */
export function makeDeadline(signal, timeoutMs, code) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    const error = new Error(code);
    error.code = code;
    controller.abort(error);
  }, timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal !== undefined) {
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    [Symbol.dispose]() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

/**
 * Resolve the LLM seams, or undefined when the host cannot serve them.
 * @returns {Promise<{ createUserMessage: Function, BlockAssembler: Function, deadline: Function } | undefined>}
 */
async function loadLlmSeams() {
  try {
    const llm = await import("@deepseek-ai/dsh-llm");
    if (typeof llm.createUserMessage !== "function" || typeof llm.BlockAssembler !== "function") return undefined;
    return { createUserMessage: llm.createUserMessage, BlockAssembler: llm.BlockAssembler, deadline: makeDeadline };
  } catch {
    return undefined;
  }
}

/**
 * Declare the hint task with DSH 0.4's auxiliary-model service, when present.
 * The bound slot picks the model and reasoning effort from the task's
 * `auxiliary-model-next-hint` preference row, or follows the conversation.
 * @param {any} ctx
 * @returns {Promise<any>} the slot, or undefined on an older host.
 */
async function loadHintSlot(ctx) {
  try {
    const mod = await import("@deepseek-ai/dsh-auxiliary-model");
    const AuxiliaryModel = mod.AuxiliaryModel ?? mod.default;
    if (typeof AuxiliaryModel?.bindSlot !== "function") return undefined;
    return AuxiliaryModel.bindSlot(ctx, {
      id: "next-hint",
      label: { en: "Next hint", zh: "下一句建议" },
      defaultModel: "primary",
      defaultEffort: "lowest",
    });
  } catch (error) {
    ctx.logger.warn(
      `next-hint: auxiliary model task unavailable (${error instanceof Error ? error.message : String(error)}); using the conversation model`,
    );
    return undefined;
  }
}

/**
 * Claim the route once the seams are known.
 * @param {any} ctx
 * @param {any} resolved
 */
async function boot(ctx, resolved) {
  const llmSeams = await loadLlmSeams();
  if (llmSeams === undefined) {
    ctx.logger.warn("next-hint: @deepseek-ai/dsh-llm is unavailable; hints stay off");
    return;
  }
  const hintSlot = await loadHintSlot(ctx);
  ctx.effect(
    () =>
      registerHintRoute(ctx, {
        config: resolved,
        sessions: ctx.sessions,
        llm: ctx.llm,
        llmSeams,
        hintSlot,
        logger: ctx.logger,
      }),
    "next-hint: hint route",
  );
}

/**
 * Mount the host half.
 * @param {any} ctx - host context.
 * @param {any} config - validated configuration.
 */
export function apply(ctx, config) {
  const resolved = resolveConfig(config);
  void boot(ctx, resolved).catch((error) => {
    ctx.logger.warn(`next-hint: host half disabled (${error instanceof Error ? error.message : String(error)})`);
  });
}
