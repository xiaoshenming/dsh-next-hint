/**
 * Chunked NDJSON carrier for a streaming hint: one {"hint":"..."} line per update.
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

  function write(text, force) {
    if (!enabled || res.writableEnded === true || res.destroyed === true) return;
    if (text === last) return;
    if (!started) {
      res.writeHead(200, STREAM_HEADERS);
      started = true;
    } else if (force !== true && now() - at < STREAM_THROTTLE_MS) {
      return;
    }
    last = text;
    at = now();
    res.write(JSON.stringify({ hint: text }) + "\n");
  }

  return {
    get started() {
      return started;
    },
    /** Feed raw model text; only a cleaned, non-empty candidate is sent. */
    partial(text) {
      const hint = cleanHint(text, maxChars);
      if (hint !== "") write(hint, false);
    },
    /** Final line; an empty string clears a partial that produced no usable answer. */
    final(hint) {
      write(hint, true);
    },
  };
}
