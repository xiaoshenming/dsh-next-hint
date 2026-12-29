# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning: SemVer.

## [0.7.0] - 2026-12-29

### Added

- **Settings form on the plugin's Settings tab (TASKS S-13).** Every `Config` key is declared `.volatile()`
  and the browser half registers a `plugins.bundle.settings` panel (id `next-hint`) that reads and writes
  the `next-hint` settings namespace through `ctx.configForms`: enabled switch, locale select,
  `candidateCount`, `maxTurns`, `maxInputBytes`, `maxOutputTokens`, `maxHintChars`, `timeoutMs`,
  `perSessionCooldownMs`, and one `provider/model` primary-route override field (atomic `mutate` set/unset of
  both keys; an incomplete pair is ignored). Read-only snapshots disable every control. Writes persist in the
  profile's user layer and apply without a reload.
- `resolveConfig` reads cordis volatile references (`{ get() }`) as live getters, so an edit made in the
  settings form takes effect on the next hint request.

### Changed

- Hint instruction wording: automatic locale now says "the language of the user's most recent message"
  plus an explicit "Always write in ..." line, and multi-candidate answers ask for "exactly N lines ...
  never merge two suggestions into one line". A real-model run on a Chinese conversation returned English
  hints for every candidate before this change.

### Verified

- Real-model end-to-end on an isolated DSH 0.4.0-rc.1 web host (headless Chrome + CDP, account credentials):
  a settled turn streamed the hint into the composer (`shown:6` → 3 candidates), rendered `1/3` with
  `Alt+↑↓ 换一条`, `Alt+Down` / `Alt+Up` cycled 1/3 → 2/3 → 3/3 → 2/3, `Tab` inserted the shown candidate
  (`Verify all index links resolve to existing files`) into the draft and cleared the ghost; a direct
  `POST /api/next-hint` returned `{ hint, hints: [3 candidates] }`.
- Live settings write: changing `candidateCount` to 2 through the rendered form wrote
  `config: { candidateCount: 2 }` into the isolated profile's `cordis.patch.yml` and survived a reload.
- 122 tests green: `SettingsPanel` rendering/writes/read-only, `plugins.bundle.settings` registration,
  volatile config live getters, route resolution through the auxiliary-model slot.

## [0.6.0] - 2026-12-29

### Added

- **Official auxiliary-model task (DSH >= 0.4.0-rc.1).** The host binds task `next-hint` with
  `AuxiliaryModel.bindSlot(...)` (`defaultModel: "primary"`, `defaultEffort: "lowest"`) and
  `cordis.patch.yml` adds the `auxiliary-model-next-hint` preference row
  (`@deepseek-ai/dsh-auxiliary-model/slot`). The plugin's Settings tab (and Settings → Models) now
  offers the model and reasoning-effort controls for suggestion requests: follow the conversation
  (default), follow the shared auxiliary model, or pin a provider/model, with an optional effort.
  `src/route.mjs` (`resolveHintCall`) resolves through the slot and falls back to the previous
  session/config route plus the cheapest effort if resolution fails. `requestHint` accepts the
  slot's `configure`; without it the old `leastEffort` policy stays.
- `src/route.mjs` houses `resolveRoute` (moved from `plugin/routes.mjs`, still re-exported there)
  and the new `resolveHintCall`.

### Changed

- `dsh.engines.dsh` and the `@deepseek-ai/dsh-llm` peer dependency require `>=0.4.0-rc.1`;
  `@deepseek-ai/dsh-auxiliary-model` is an optional peer. DSH 0.3.x users stay on 0.5.0.
- The per-request route resolution runs against a combined `disconnect + timeout` signal and is
  bounded by `timeoutMs`.

### Verified

- DSH 0.4.0-rc.1 (installed build): seam scan — placeholder chain slot (still `priority`-sorted),
  dock, input facade, `[data-composer-composing]` / `[data-composer-placeholder]`,
  `sessions.list` `byId[id].running`, `requestContext()`, `prepareCall(config, signal, configure)`,
  `BlockAssembler` / `createUserMessage`, `webServer.register` peer, `locale.register` all present.
  The 0.4 upgrade items (Cordis service-key `:` separator, `EventOptions`, `dsh-llm/types` message
  source declarations) do not touch this plugin at runtime.
- Live probe on an isolated DSH 0.4.0-rc.1 web host (fresh `DSH_HOME`, local link install):
  login 303; POST without cookie -> 401; cookie + GET -> 405; cookie + bogus session -> 404;
  cookie + empty session id -> 400.
- 116 tests green: route resolution and fallback, handler use of the slot's route + configure,
  explicit `configure` in `requestHint`, updated smoke assertions for the two-row patch and engines.
- Live GUI check on the isolated 0.4.0-rc.1 host (headless Chrome): the Plugins page listed
  `下一句提示 v0.6.0` from the exported locale, the bundle page showed `设置 / 概述 / 版本信息`, and
  the Settings tab rendered the `下一句建议` auxiliary-model task with `使用主模型 · 默认`; both rows
  (`next-hint`, `auxiliary-model-next-hint`) showed as running.

## [0.5.0] - 2026-12-18

### Added

- **Multi-candidate hints.** One auxiliary call now asks for up to `candidateCount` (default 3, range 1–3)
  different next messages, one per line; `src/generate.mjs` cleans them with `cleanHints` (strip numbering/
  bullets/quotes, collapse whitespace, drop NONE-like and runaway lines, dedupe, cap each to `maxHintChars`).
  `Alt+ArrowDown` / `Alt+ArrowUp` cycle the shown candidates in the composer (wrap-around, no new model call);
  the ghost shows a `2/3` counter and a cycle hint when more than one candidate exists. `Tab` accepts the
  current candidate; the per-session cache remembers the list and the chosen index. A single candidate behaves
  exactly as before and Alt+arrows stay untouched when there is nothing to cycle.
- **Plugin Manager display metadata** for DSH 0.3.0+: `locale/en.json` and `locale/zh.json` carry
  `meta.title` / `meta.description` / `meta.detail`; an original `icon.svg` and a single feature illustration
  (`docs/preview.svg`) shown by `docs/DETAIL.md` / `docs/DETAIL.zh.md`. `package.json` exports
  `./locale/*.json` and `./icon` and packs `locale` and `icon.svg` in `files`.
- `src/instruction.mjs`: the system instruction asks for `candidateCount` distinct ready-to-send next
  messages (one per line, most useful first) when more than one candidate is requested; the single-candidate
  wording is unchanged. Re-exported from `plugin/routes.mjs`.
- `candidateCount` configuration key (1–3, default 3).

### Changed

- Response contract (backward compatible): JSON 200 is `{ hint, hints }` with `hints[0] === hint`; streamed
  NDJSON keeps partial lines `{"hint":"..."}` for the growing first candidate and ends with
  `{"hint":"...","hints":[...]}` (an empty `{"hint":"","hints":[]}` clears). Request bodies are unchanged.
- Budget defaults: `maxInputBytes` 8000 → 4000 and `maxOutputTokens` 128 → 160 (headroom for three candidates,
  offset by a smaller input window).
- The placeholder component reads `{ text, index, total }` from the `visible` store; streaming growth and
  candidate cycling call `notify()` only — the chain entry is re-registered on the empty → non-empty transition.

### Fixed

- The `conversation.input.placeholder` chain entry is registered with `priority: 50` instead of `order: 50`.
  DSH's chain selector sorts by `priority` only (`order` is a list-slot field), so the old option was inert.

### Verified

- DSH `0.3.0-rc.4` installed build (`app.asar`): every seam used here is present — the placeholder chain slot
  (`select(owner)` → `{ text, index, total }`, `null` declines), dock list slot, `captureInsertion` / `insertText`
  with the revision guard, `[data-composer-composing]`, `sessions.list` `byId[id].running`, `requestContext()`,
  `ctx.llm.prepareCall` + `BlockAssembler` + `createUserMessage`, and `webServer.register`'s admitted `peer`.
  Plugin Manager metadata hooks (`locale/*.json` via exports, `./icon`, bundle detail document through
  `meta.detail`) confirmed in `dsh-app-boot/src/package-meta.ts` and `dsh-plugin-detail/src/document.ts`.
- `Alt+ArrowUp/Down` is unbound in the DSH composer keymap (history requires `!event.altKey`); the candidate
  menu still owns arrows while it is open.
- Live probe on an isolated DSH `0.3.0-rc.4` web host (fresh `DSH_HOME`, local link install of this tree):
  login 303; POST without a cookie -> 401; cookie + GET -> 405; cookie + bogus session -> 404;
  cookie + empty session id -> 400.

### Tests

- 106 green: multi-line cleaning and caps, candidate-aware instruction, JSON/stream final `hints` payloads,
  config defaults, Alt+Arrow cycling (wrap, single-candidate no-op, focus/IME/menu guards), counter rendering,
  remembered index restore, metadata exports.

## [0.4.0] - 2026-12-14

### Added

- **Progressive hint text.** The browser sends `stream: true` and the host answers with chunked
  NDJSON (`{"hint":"..."}` lines, ~90ms throttle) while the auxiliary call is still assembling:
  `src/generate.mjs` calls `onPartial` after every chunk (via `BlockAssembler.blocks()`),
  `src/stream.mjs` cleans and writes. The placeholder component subscribes to the `visible` store
  with `useSyncExternalStore`, so the grey line grows in place without re-registering the slot entry
  for every update — only the empty → non-empty transition re-elects the chain entry.
- `HintRequest` accepts an optional boolean `stream`; requests without it keep the JSON response.
- A final `{"hint":""}` clears a partial hint when the stream ends without a usable answer; a hint
  is remembered for cache/restore only after the stream confirms it.

### Tests

- 73 green: NDJSON writer (throttle, final, clear), host streaming route + invalid flag,
  client streaming consume (chunk edges + a trailing line without newline), Esc during a stream
  aborts later chunks, live-store rendering in `PlaceholderHint`.

## [0.3.1] - 2026-12-14

### Fixed

- A hint request cancelled because the draft moved (typing, IME composition) is retried once when the
  composer becomes empty again in the same turn. Before, a single keystroke-then-delete before the
  answer landed left the whole turn without a suggestion. The retry costs at most one extra model
  call per turn and never runs after the engine stops.
- `resolveRoute` survives a throwing `session.requestContext()` (DSH 0.3 throws when the stored
  context carries an error) and falls back to the empty route instead of answering 500.

### Verified

- DSH `0.3.0-rc.2` (installed build): seams re-scanned, host half live-probed on an isolated web
  host — cookie GET -> 405, cookie + bogus session -> 404, no cookie -> 401.
- 65 tests green (new: retry after abort, the one-retry cap, no retry after stop, throwing
  requestContext).

## [0.3.0] - 2026-12-14

### Changed

- The ghost now renders through the **official composer chain slot**
  `conversation.input.placeholder` (DSH >= 0.3.0-rc.1) instead of injecting an
  absolutely-positioned node. The entry's `select(owner)` returns `{ text }` for the
  session that has a hint and `null` otherwise; the composer renders it in the built-in
  placeholder and falls back to its own prompt when no entry matches. The plugin no
  longer paints DOM, no longer hides `[data-composer-placeholder]`, and the visible hint
  supplies the textbox's accessible name.
- The chain `select` runs per render, so every show/hide re-registers the entry
  (dispose + register) to bump the slot version; the outlet's own subscription then
  re-runs the election. No DOM node is written outside React.
- `dsh.engines.dsh` is now `>=0.3.0-rc.1` (older hosts do not declare that slot).

### Tests

- 61 tests green: engine behaviour now asserts the published `visible` map instead of
  DOM children; new `tests/client/placeholder.test.mjs` pins the chain registration,
  the `select()` contract and the rendered ghost markup.

## [0.2.0] - 2026-12-14

### Added

- Esc dismisses the ghost without touching the draft; it stays dismissed until the next turn starts.
- The last suggestion is remembered per session: deleting a typed draft, or switching back to a
  session, restores the same hint without another model call. A new turn drops the cache.
- The `locale` config now applies when a request does not pick a language (`auto` follows the
  conversation; `zh` / `en` force the instruction language).

### Fixed

- **DSH 0.3.0-rc.1 compatibility.** The webserver now admits each route and passes the selected
  Peer as the handler's third argument. The handler checks that Peer (`principal.kind === "owner"`)
  and only falls back to `ctx.connection.admit(req)` on older hosts. Before this, 0.3.0 answered
  every POST with 500 (`cannot get property "connection.authentication" without inject`) because
  `admit()` now needs a `connection.authentication` inject this plugin does not declare.
  Live-verified on an isolated 0.3.0-rc.1 web host: no cookie -> 401, cookie + bogus session -> 404,
  cookie + empty session id -> 400.
- Starting a new turn hides a ghost left over from the previous one and drops its cache.
- `accept()` re-checks the draft before inserting, so a moved draft is dropped instead of written
  into non-empty text. A throwing admission falls back to 403 instead of 500.

### Verified

- Re-checked every seam against the installed DSH `0.3.0-rc.1` build (`app.asar`):
  `conversation.composer.dock` is still a `list` slot, `captureInsertion` / `insertText` keep
  their shape and revision guard, `[data-input-scroll]` / `[data-composer-composing]` /
  `[data-composer-placeholder]` / `[data-composer-overlay]` are present, `sessions.list`
  snapshots still carry `byId[id].running`, `ISessions` still exposes `list`, and
  `@deepseek-ai/dsh-llm` still exports `createUserMessage` / `BlockAssembler`.
- DSH `0.3.0-rc.1` adds an official chain slot `conversation.input.placeholder`
  (`kind: "chain"`, `scope: "session"`; `select(owner) => unknown | null`, first non-null wins
  as the component's `matched` prop) for session-specific inline hints in an empty composer.
  Recorded as TASKS S-19; not adopted yet.
- Earlier in this cycle: re-checked every seam against the `0.2.2-rc.1` build (`app.asar`):
  `conversation.composer.dock` is a `list` slot, and `captureInsertion` / `insertText` /
  `[data-input-scroll]` / `[data-composer-composing]` / `[data-composer-placeholder]` are
  unchanged (RESEARCH 4.9/4.10).
- Recorded the Desktop-shell auth chain from the `dsh-composer-predictions` author:
  the proxy strips `Host` / `Origin` / `Cookie` / `Sec-Fetch-Site` and injects its own
  `dsh-auth-*` cookie, so an extra Origin requirement would break Desktop silently.
  `isAllowedOrigin(undefined) === true` is deliberate and pinned by a test.

## [0.1.5] - 2026-10-25

### Fixed

- `POST /api/next-hint` now requires an authenticated owner: the host asks
  `ctx.connection.admit(req)` and checks `peer.principal.kind === "owner"` before
  reading a session or spending tokens. Loopback and origin stay as defense in
  depth, but they are no longer the only fence (adopted from
  `dsh-composer-predictions` 1.2.2).
- A refused insertion now hides the ghost instead of leaving a stale offer that
  can no longer be accepted.

### Documented

- Four same-kind plugins are now live (this one, `dsh-composer-prediction`,
  `dsh-composer-predictions`, `dsh-reply-suggestions`). RESEARCH 3.3 records the
  comparison and a prioritized backlog: Esc, session-switch restore, settings
  page, npm publishing, candidate cycling, usage stats, single-source draft.
- DSH `0.2.1-rc.3` released: a source scan of its composer package still finds
  every seam this plugin uses; a real rc.3 run is still pending.

## [0.1.4] - 2026-10-23

### Fixed

- Starting an IME composition now dismisses a painted ghost and aborts its
  in-flight request instead of waiting for the next draft publication; Tab during
  composition stays with the IME (`isComposing` / keyCode 229). The gap was
  diagnosed by the `dsh-input-assist` author: a ghost painted from an async
  result can outlive the state that justified it until the next flush.

### Documented

- `dsh-composer-prediction@0.7.8` moved its shared `data-composer-ghost` marker
  from the always-mounted anchor to the painted node (the per-offer rule we
  adopted in 0.1.3); `dsh-input-assist@0.8.0` now targets DSH 0.2.1-rc.2 with
  124 tests and one runtime dependency.
- Update instructions corrected: the desktop plugin page's update check only compares
  npm-registry sources, so a `github:` install always reads as "latest"; documented
  `pnpm update dsh-next-hint` and uninstall/re-add instead.

## [0.1.3] - 2026-10-22

### Changed

- The painted ghost now carries the shared `data-composer-ghost` attribute, so other
  ghost-text plugins can defer to it dynamically instead of depending on this plugin's
  namespaced markers. The always-mounted `data-next-hint-anchor` is not a "ghost is
  visible" signal; the shared attribute is only on the painted node.

### Documented

- `dsh-composer-prediction@0.7.7` now gates on IME and stands down when this plugin is
  present (boot-manifest id or `data-next-hint*` markers). Updated the related-work
  comparison; the hard double-ghost conflict is gone on their side, while versions up
  to 0.7.6 still double-paint.

## [0.1.2] - 2026-10-21

### Fixed

- The ghost no longer paints during an IME composition: the request gate and the
  painted-hint validity check now read the editor's `data-composer-composing`
  marker, so the settle window cannot paint into an active composition (guard
  suggested by the `dsh-composer-prediction` author).

### Documented

- Corrected the related-work comparison after the prior-art author's reply: both
  plugins decide in the browser and both prediction routes are stateless; the
  differences are the mount slot, the settings page, the per-session cache and Esc.

## [0.1.1] - 2026-10-20

### Fixed

- Hints no longer vanish after a short or social turn: the instruction stopped
  offering a `NONE` escape hatch, and a declined answer is re-asked once with a
  stricter instruction. Measured on DSH Desktop 0.2.1-rc.2: 2 of 4 turns produced
  a hint before the change, 4 of 4 after.
- A usable first line survives a `max-tokens` cut instead of being dropped with
  the whole answer.
- A browser that leaves mid-call now aborts the auxiliary request and frees the
  per-session gate, so the next turn can no longer be refused as `gated`.

### Documented

- Prior art re-checked on 2026-10-20: `dsh-composer-prediction@0.7.6` adds per-turn dedupe,
  session-switch restore and Esc dismiss with the same seam family; `dsh-input-assist@0.7.1`
  is complementary (typing completion), not a competitor. RESEARCH `3.1/3.2 records both
  comparisons, and READMEs warn which pair must not be installed together.
- Install docs corrected: the desktop profile is owned by the app, so the CLI example now
  targets a self-managed profile (`web`) instead of the refused `--profile desktop`.

## [0.1.0] - 2026-10

First open-source release: the feature works end to end on DSH Desktop `0.2.1-rc.2`.

### Fixed

- Hints no longer vanish on a benign draft-revision bump: a ghost lives while the draft stays empty, and acceptance re-captures the insertion span.
- Trigger is per turn instead of per running-edge, so a missed status transition no longer strands the feature; mounting a session no longer spends a request.
- Auxiliary calls ask the adapter for its cheapest reasoning level and default to a 15 s timeout — the max-effort default route was outlasting the old 8 s budget.
- The instruction's null answer (`NONE`) is dropped instead of being offered as a suggestion.
- 204 replies name their reason in `x-next-hint-reason`, and the browser half logs every decision as `[next-hint] …` with `data-next-hint-state` on its anchor.

### Added

- Host half: `POST /api/next-hint` (`plugin/routes.mjs`) with loopback/origin checks, per-session gate, bounded context sampling and one decoupled auxiliary model call.
- Browser half: inline ghost in the composer (first line, over the placeholder), `Tab` to accept through `input.actions.captureInsertion/insertText`, abort on typing or session change.
- Pure modules: `src/contracts/hint.mjs`, `src/trigger.mjs`, `src/context.mjs`, `src/generate.mjs`.
- `Config` (schemastery): enable switch, route override, turn/byte/token/char/timeout/cooldown budgets, locale.
- Tests: contracts, gate, context, generation, route handler with fakes, and the browser bundle's pure helpers.
- Dual-face plugin skeleton: `plugin/index.mjs` (host) and `plugin/client.js` (browser).
- `cordis.patch.yml` bundle patch inserting the `next-hint` entry.
- Documentation set: plan, research, architecture, implementation contract, tasks, open questions, testing, release, ADR 0001-0003.
- `skills/dsh-next-hint-update` self-iteration skill.
- Smoke test over the manifest, the bundle patch and both halves.

## [0.0.0] - 2026-10

### Added

- Repository scaffold. No feature code yet.