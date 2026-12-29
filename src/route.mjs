/**
 * Resolve the model route for one hint request. Pure apart from the injected
 * session/slot readers; no I/O of its own.
 * @module dsh-next-hint/route
 */

/**
 * Route the auxiliary call the same way the session's last request went.
 * @param {any} session
 * @param {{ provider?: string, model?: string }} config
 * @returns {{ provider?: string, model?: string }}
 */
export function resolveRoute(session, config) {
  if (typeof config.provider === "string" && config.provider !== "" && typeof config.model === "string" && config.model !== "") {
    return { provider: config.provider, model: config.model };
  }
  let context;
  try { context = session?.requestContext?.(); } catch { return {}; }
  if (typeof context?.provider === "string" && typeof context?.model === "string") {
    return { provider: context.provider, model: context.model };
  }
  return {};
}

/**
 * Resolve the call through DSH 0.4's auxiliary-model task when one is bound;
 * fall back to the session/config route otherwise (or when resolution fails).
 * @param {any} session
 * @param {{ provider?: string, model?: string }} config
 * @param {{ resolve?: (primary: any, signal?: AbortSignal) => Promise<any> } | undefined} slot
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<{ route: Record<string, unknown>, configure: Function | undefined }>}
 */
export async function resolveHintCall(session, config, slot, signal) {
  const primary = resolveRoute(session, config);
  if (slot === undefined || slot === null || typeof slot.resolve !== "function") {
    return { route: primary, configure: undefined };
  }
  const hasPrimary = typeof primary.provider === "string" && typeof primary.model === "string";
  try {
    const selection = await slot.resolve(hasPrimary ? primary : undefined, signal);
    const route = selection?.route;
    if (route !== null && typeof route === "object" && typeof route.provider === "string" && typeof route.model === "string") {
      return {
        route: { provider: route.provider, model: route.model },
        configure: typeof selection.configure === "function" ? selection.configure : undefined,
      };
    }
  } catch {
    /* An unavailable auxiliary route must not silence the hint forever. */
  }
  return { route: primary, configure: undefined };
}
