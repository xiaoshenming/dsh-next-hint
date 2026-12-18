/**
 * Chunked NDJSON carrier for a streaming hint: partial lines stay
 * {"hint":"..."} for the growing first candidate, and the final line carries
 * {"hint":"...","hints":[...]} ({"hint":"","hints":[]} clears).
 * State only; the route owns the response and decides when to end it.
 * @module dsh-next-hint/stream
 */
import { cleanHint } from "./generate.mjs";

/** Minimum gap between two partial lines, in milliseconds. */
export const STREAM_THROTTLE_MS = 90;

/** Headers sent when the stream commits to 200. */
export const STREAM_HEADERS = {
  "content-type": "application/x-ndjson; charset=utf-8",
  "cache-control": "no-store",
};

/**
 * @param {any} res - Node response (`writeHead` / `write` / `writableEnded` / `destroyed`).
 * @param {() => number} now - clock.
 * @param {number} maxChars - hint character cap, applied to every partial.
 * @param {boolean} enabled - only a request that opted in gets a stream.
 */
export function createHintStream(res, now, maxChars, enabled) {
  let started = false;
  let last = "";
  let at = 0;

  function canWrite() {
    return enabled && res.writableEnded !== true && res.destroyed !== true;
  }

  function open() {
    if (!started) {
      res.writeHead(200, STREAM_HEADERS);
      started = true;
    }
  }

  return {
    get started() {
      return started;
    },
    /** Feed raw model text; only a cleaned, non-empty first candidate is sent. */
    partial(text) {
      if (!canWrite()) return;
      const hint = cleanHint(text, maxChars);
      if (hint === "" || hint === last) return;
      if (!started) open();
      else if (now() - at < STREAM_THROTTLE_MS) return;
      last = hint;
      at = now();
      res.write(JSON.stringify({ hint }) + "\n");
    },
    /**
     * Final line with the ordered candidates; an empty hint clears a partial
     * that produced no usable answer.
     * @param {string} hint - first candidate.
     * @param {string[]} [hints] - all candidates; defaults to the single hint.
     */
    final(hint, hints) {
      if (!canWrite()) return;
      open();
      const first = typeof hint === "string" ? hint : "";
      const list = Array.isArray(hints) ? hints : first === "" ? [] : [first];
      res.write(JSON.stringify({ hint: first, hints: list }) + "\n");
    },
  };
}
