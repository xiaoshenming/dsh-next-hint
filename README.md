# dsh-next-hint

[![CI](https://github.com/xiaoshenming/dsh-next-hint/actions/workflows/ci.yml/badge.svg)](https://github.com/xiaoshenming/dsh-next-hint/actions/workflows/ci.yml)

> When a turn ends, the composer suggests the next message by itself.
> **Tab accepts, nothing is ever sent.**

A [DeepSeek Harness](https://www.deepseek.com/harness/) plugin that brings
Claude Code–style prompt suggestions to DSH — as **ghost text** inside your own
composer: visible, undoable, and never on the return key.

```text
┌────────────────────────────────────────────────────────────┐
│ fix the two failing cases as well              Tab accept   │  ← ghost, appears on settle
└────────────────────────────────────────────────────────────┘
                     ↑ only while the draft is empty; typing dismisses it
```

![A faint next-message suggestion in an empty composer, with candidate dots and keycaps for Tab and Alt+Up/Down](docs/preview.svg)

## Why install it

- **It knows what you were doing.** One **decoupled auxiliary request** reads the
  last few turns of *this* session — the file you touched, the test that went red,
  where the work stopped — instead of a template like "continue?".
- **It never touches your Enter key.** Accepting inserts ordinary text into the
  draft. `Ctrl+Z` undoes it; sending stays your decision. There is no send path in
  the code at all.
- **It stays quiet.** No route, timeout, rate limit, malformed output, or a plain
  "not today" all end as **no ghost** and no error surface — at most one warn in
  the log.
- **It does not ship your conversation anywhere.** The browser posts a
  `sessionId`; the host reads the transcript inside its own process, writes it
  nowhere, logs no text, and keeps it on this machine.

## Install

**DSH Desktop**: Settings → Plugins → add a git package

```text
github:xiaoshenming/dsh-next-hint#main
```

The desktop profile is owned by the app — `dsh plugin --profile desktop …` is refused by the CLI.
For a self-managed profile such as `web`:

```bash
dsh plugin --profile web add "github:xiaoshenming/dsh-next-hint#main"
```

Restart the app once — plugins join the roster at boot.

> **Updating:** the plugin page's update check only compares npm-registry sources; a
> `github:` install is skipped and always reads as "latest". For a GitHub install use
> one of these, then restart the app:
>
> ```bash
> cd ~/.dsh/profiles/desktop && pnpm update dsh-next-hint
> ```
>
> or uninstall it on the plugin page and add `github:xiaoshenming/dsh-next-hint#main`
> again. To use the in-app update button, install the plugin from npm once it is published.

## What you get

| Moment | What happens |
| --- | --- |
| A turn settles, draft is empty | One grey line at the composer's first line, `Tab accept` on the right; it streams in as the call writes |
| Several candidates (the default: three) | A `1/3` counter and `Alt+↑↓ to switch` join the line |
| `Alt+↓` / `Alt+↑` with focus in the composer | Cycles the candidates from the same call, wrapping; no second request |
| `Tab` with focus in the composer | The current candidate lands in the draft, caret at its end, **not sent** |
| You start typing | The ghost disappears |
| `Esc` while the ghost is shown | Dismissed for this turn; the next turn offers again |
| You type, then clear the draft | The same candidates return, at the same index — no second model call |
| You switch sessions | The ghost is dropped; switching back restores the same candidates and index |
| Two declines / timeout / no route | Nothing at all — the correct outcome |

A model that answers "nothing to suggest" is asked once more with a stricter
instruction before the plugin gives up: one refusal never blanks the whole turn.

Tab only fires when no candidate menu owns it: with the `/` or `@` menu open,
Tab still belongs to the menu. `Alt+↑/↓` cycles only while a ghost is on screen, focus is
in the composer, no candidate menu is open, and the composer is not in an IME composition;
with a single candidate the arrows are left alone.

## Configuration

**Settings tab (DSH >= 0.4.0):** open Plugins → dsh-next-hint → Settings to edit every key below live:
enabled, locale, candidates, turns, budgets, timeout, cooldown, and the primary-route override
(`provider` / `model` as one `provider/model` field). Values persist in your profile's user layer
(`cordis.patch.yml`) and apply without a restart. Every key has a default, so nothing is required.

**Model & reasoning effort (DSH >= 0.4.0):** the plugin declares the auxiliary-model task
`next-hint` (preference row `auxiliary-model-next-hint`), so its bundle Settings tab and
Settings → Models offer the model and effort controls: follow the conversation (default),
follow the shared auxiliary model, or pin a provider/model. Without an override it uses the
conversation's model at the lowest reasoning effort; `provider` / `model` below pin the
"conversation" route. If task resolution fails, the request falls back to the session route.

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Master switch |
| `provider` / `model` | empty | Pin the primary route (the task's "follow the conversation" choice); set both or neither |
| `locale` | `auto` | Language of the suggestion |
| `maxTurns` | `3` | Exchanges sampled |
| `candidateCount` | `3` | Candidates per request (1–3); `Alt+↑/↓` cycles them |
| `maxInputBytes` | `4000` | Input budget for the auxiliary request |
| `maxOutputTokens` | `160` | Output token cap (headroom for three candidates) |
| `maxHintChars` | `48` | Hint length cap; a paragraph is dropped, a long sentence truncated |
| `timeoutMs` | `15000` | Per-call timeout |
| `perSessionCooldownMs` | `0` | Per-session cooldown; default suggests every turn |

## How it works

A dual-face cordis plugin, the same shape as
[dsh-session-surgeon](https://github.com/xiaoshenming/dsh-session-surgeon):

```text
browser   session.running true → false, draft empty
            └─ POST /api/next-hint  { sessionId }        ← id only, no transcript
host      loopback + origin check → single flight + cooldown
            └─ ctx.sessions.get(id).deriveMessages()      ← recent turns
            └─ auxiliary-model task `next-hint` → ctx.llm.prepareCall(...)   ← task model, default primary + lowest
            └─ 200 { hint, hints } / 204 (silent, with x-next-hint-reason)
browser  paint the ghost on line one → Tab inserts the current candidate via captureInsertion() + insertText()
```

Deliberate choices:

- **Decide in the browser, generate in the host.** Only the browser knows whether
  the draft is empty, whether you are typing, and which session is on screen;
  asking the host to guess gets it wrong twice.
- **One request/response.** With `stream` it is one request whose body is chunked NDJSON: the host
  writes a cleaned line per chunk (~90ms throttle) and the ghost grows in place, settled by the final
  line — no second connection, no polling. No SSE, no long-lived connections, no server-side
  cache. Cancelling is `AbortController.abort()`.
- **Model choices ride the official auxiliary-model task.** On DSH >= 0.4.0 the hint task is
  declared with `AuxiliaryModel.bindSlot` and resolved through `slot.resolve(primary, signal)`
  (`{ route, configure }`); a failing resolution falls back to the session route and the cheapest
  effort, so a task configuration problem can never silence the hint.
- **Official slots all the way down.** The engine hangs off a hidden anchor in
  `conversation.composer.dock`; the ghost itself is an entry in the composer's
  `conversation.input.placeholder` chain slot (`select(owner)` → `{ text, index, total }`), so the
  composer draws it in its own empty-editor placeholder. Unmounting removes the
  entries, the listeners, and the in-flight request.
- **Several candidates per call.** The instruction asks for up to three ready-to-send next
  messages, one per line; `cleanHints` cleans them and the browser cycles them with
  `Alt+↑/↓`. Streaming still follows the first candidate, so the line grows while the rest
  of the list arrives in the final stream line.
- **The auxiliary call follows the session-title recipe**: its own system
  instruction, its own timeout, the cheapest reasoning level, and a failure that
  cannot touch the main conversation.

## Related work

Four same-kind plugins now exist, plus one complementary tool; **prefer one same-kind**:

- **This plugin**: official placeholder chain slot and a stateless host route; streaming
  text, up to three candidates with `Alt+↑/↓`, Esc, per-session restore, Plugin Manager
  metadata and icon.
- [Composer predictions (`dsh-composer-prediction`)](https://github.com/deepseek-ai/deepseek-harness/discussions/10053):
  same idea; overlay slot, per-session cache, Esc, settings page. From 0.7.7 it detects this
  plugin and pauses itself (this plugin wins).
- [Composer Predictions (`dsh-composer-predictions`)](https://github.com/deepseek-ai/deepseek-harness/discussions/10769):
  same idea plus draft continuation; Alt+↑/↓ candidate cycling, Esc, owner admission; needs
  DSH ≥0.2.1-rc.3.
- [Reply Suggestions (`dsh-reply-suggestions`)](https://github.com/deepseek-ai/deepseek-harness/discussions/9656):
  same idea; Enter-to-fill, Esc, usage/cost stats; built for rc.2.
- **Complementary**: [`dsh-input-assist`](https://github.com/deepseek-ai/deepseek-harness/discussions/6313)
  completes *the sentence you are typing* and checks typos; this plugin suggests *the next
  message after a turn*. The only overlap is an idle empty composer — if you see two ghosts
  there, turn one of them off.

## Compatibility

- Requires **DSH >= `0.4.0-rc.1`**: the ghost renders through the official
  `conversation.input.placeholder` chain slot (AD-0006), and model/effort selection uses the
  official `auxiliary-model` task slot (AD-0008). The host half needs `ctx.llm`,
  `ctx.sessions`, `ctx.webServer.register` and the webserver's admitted Peer; the browser
  half needs `conversation.composer.dock` (engine anchor), the composer input facade,
  `[data-composer-composing]` and that placeholder slot. DSH 0.3.x users stay on 0.5.0.
- Verified against the installed **`0.4.0-rc.1`** build (`app.asar`, 2026-12-29): every seam
  this plugin uses is present, including the `conversation.input.placeholder` chain slot
  (registered with `priority`, which chain ordering actually reads), the Plugin Manager
  metadata hooks, and the `auxiliary-model` service / `plugins.bundle.settings` slot that
  surface the task's model and effort controls. Also exercised live on an isolated
  0.4.0-rc.1 web host (fresh home, local link install): no cookie -> 401, cookie + GET -> 405,
  cookie + bogus session -> 404, empty session id -> 400. The Plugins page rendered the bundle
  (`下一句提示 v0.6.0`, icon, description) and its Settings tab showed the Next hint
  auxiliary-model task control (`使用主模型 · 默认`).
- Plugin Manager listing: `locale/en.json` / `locale/zh.json` provide title and description
  (plus the bundle detail document with `docs/preview.svg`), and `icon.svg` is the icon.
- Still `0.x`: if upstream moves those seams, the ghost breaks first — a missing slot or
  anchor means no ghost, silently.
- Requests from outside loopback are refused by the route.
- If DSH ships this natively, this plugin can be disabled cleanly — nothing here
  assumes it is the only writer of the composer.

## Development

```bash
node --test      # 116 tests, node:test only, zero runtime dependencies
```

Pure logic lives in `src/` (no cordis, no official packages, no DOM); seams live
in `plugin/`. Design decisions and the evidence behind them are in
[docs/](docs/README.md), from the line-by-line sources in
[RESEARCH.md](docs/RESEARCH.md) to the data flow and failure modes in
[ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

MIT
