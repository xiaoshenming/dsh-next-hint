# 架构

> 本文件只写**已核实**的接口（出处见 [RESEARCH.md](RESEARCH.md) `4.7）。
> 任何尚未实测的假设一律进 [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md)，不在这里冒充事实。

## 1. 双半包

```text
┌──────────────────────── 宿主（Node / cordis） ────────────────────────┐
│  plugin/index.mjs   export { name, inject, Config, apply }           │
│    ├─ 路由       → plugin/routes.mjs   POST /api/next-hint           │
│    ├─ 取样       → src/context.mjs     ctx.sessions.get(id)          │
│    ├─ 辅助请求   → src/generate.mjs    ctx.llm.prepareCall           │
│    └─ 预算限流   → src/trigger.mjs     冷却 / 字节 / token / 超时     │
└──────────────────────────────────────────────────────────────────────┘
                                  ↕ HTTP POST（同源、loopback 优先）
┌──────────────────────── 浏览器（client bundle） ──────────────────────┐
│  plugin/client.js   window.__ModuleLoader__.load({ id, factory })    │
│    ├─ 结算判定   → src/watch.mjs       session.running × draft       │
│    ├─ 建议条     → 槽位 conversation.composer.dock（M1）              │
│    │              行内 ghost 皮肤（M2，见 AD-0005）                   │
│    └─ 采纳写入   → input.actions.captureInsertion / insertText       │
└──────────────────────────────────────────────────────────────────────┘
```

**为什么拆两半**：`ctx.llm` 与 `ctx.sessions` 在宿主；输入框 facade 与会话运行位在浏览器。
判定在浏览器、生成在宿主、一次请求-响应（[AD-0004](adr/0004-client-triggered-request.md)）。

## 2. 数据流（一次成功路径）

1. 主回合结束：浏览器侧 `session.running` 由真变假。
2. 判定（`src/watch.mjs`，纯函数）：开关打开 ∧ 草稿为空 ∧ 输入框可编辑 ∧ 该会话是当前可见会话 ∧ 不在冷却期
   ∧ 用户没有正在输入法组合 —— 任一不满足就不发请求。
3. 请求：`POST /api/next-hint`，body `{ sessionId, locale }`。**不传会话原文。**
4. 取样（`src/context.mjs`，纯函数）：宿主按 `sessionId` 取最近 2-4 轮用户/助手文本 + 工作区名，裁到 `maxInputBytes`。
5. 生成（`src/generate.mjs`）：一笔独立请求（system 要求每行一条可直接发送的话，最多 `candidateCount` 条，默认 3），
   每条长度受 `maxHintChars`，超时 `timeoutMs`。路由先经 `src/route.mjs` 的 `resolveHintCall`：DSH 0.4+ 由
   `auxiliary-model` 任务槽 `next-hint` 解析（默认 `primary` + `lowest` 推理档；可在插件设置页改成共享辅助模型
   或固定模型），槽不可用 / 抛错则退回会话最近一次请求的 `{ provider, model }` + 最低推理档。
   `cleanHints` 逐行清洗（去编号/引号、折空白、去重、截断、丢弃 NONE）。
6. 响应：`200 { hint, hints }`（`hints[0] === hint`）/ `204`（没有建议）/ `4xx`（拒绝：来源不对、会话不存在）。
   带 `stream: true` 时改走分块 NDJSON：`src/generate.mjs` 每来一个 chunk 调 `onPartial`，
   `src/stream.mjs` 清洗 + 约 90ms 节流写一行 `{"hint":"…"}`（第一条候选渐长）；结束时写最终行 `{"hint":…,"hints":[…]}`，
   失败则写 `{"hint":"","hints":[]}` 清空。
7. 渲染：建议条出现（`aria-live="polite"`，流式时随 chunk 逐段变长 —— 占位组件用
   `useSyncExternalStore` 订阅 `visible`（`{ text, index, total }`），只有「无 → 有」才重新选举 chain 条目，
   候选切换 / 流式增长只 `notify()`）；多条候选时尾部显示 `2/3` 与 `Alt+↑↓` 提示；
   `Alt+↑/↓` 在当前候选间循环切换（不重新请求）。用户开始打字 / 切换会话 / 采纳 → 消失。
   `Esc` 收起（本轮不再出现）；同一轮内打完字删空、或切回会话，用 `sessionId → { hints, index }` 的记忆重画，
   不再请求模型（0.2.0；0.5.0 起记住完整候选表与当前下标）。输入法组合期守卫见 [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md) C5。
8. 采纳：`captureInsertion()` 取当前位置 → `insertText(hints[index], span)` → 成功则收起建议条并把焦点交回编辑器。

## 3. 宿主半边职责

| 职责 | 说明 |
| --- | --- |
| 路由 | `ctx.webServer.register({ kind: "exact", path: "/api/next-hint", handler })`，返回 disposer |
| 来源校验 | loopback + 同源；`ctx.connection.admit(req)` 要求 `peer.principal.kind === "owner"`；`sessionId` 解析不到直接 400 |
| 取样 | `ctx.sessions.get(id)` → 最近几轮文本；不落盘、不进日志 |
| 预算守卫 | `maxInputBytes` / `maxOutputTokens` / `timeoutMs` / `perSessionCooldownMs` / 单会话并发 1 |
| 辅助模型任务 | `AuxiliaryModel.bindSlot(ctx, { id: "next-hint", defaultModel: "primary", defaultEffort: "lowest" })`；`cordis.patch.yml` 的 `auxiliary-model-next-hint` 偏好行；`resolveHintCall` 调 `slot.resolve(primary, signal)` 取 `{ route, configure }` |
| 降级 | 无路由 / 429 / 超时 / 输出不合规 → `204` + 一条 warn；不返回错误正文 |

## 4. 浏览器半边职责

| 职责 | 说明 |
| --- | --- |
| 结算判定 | `session.running` + `input.state` 快照；判定不通过就不发请求 |
| 会话绑定 | 只对「当前可见会话」请求与渲染（槽位把 `sessionId` 注进来） |
| 灰字 | 官方 chain 槽 `conversation.input.placeholder`：`select` 只读 `visible` Map，见 `5 / AD-0006；不抢焦点、不改输入卡高度 |
| 采纳 | `captureInsertion()` → `insertText()`，插入当前显示的候选；`draftRev` 失效就静默放弃（用户已经在打字了） |
| 候选切换 | 幽灵在场、焦点在输入框、无候选菜单、非组合期：`Alt+↑/↓` 循环；单候选不抢键 |
| 取消 | 用户开始打字 / 切会话 / 停用插件 → `AbortController.abort()` |
| 记忆 | 成功画出的候选（完整列表 + 下标）按 `sessionId` 记住；清空草稿或切回会话时直接重画；新一轮开始即删除 |
| 键盘 | `Tab` 采纳（候选菜单 / IME 时让键）；`Esc` 收起本轮提示（不 preventDefault，宿主自己的 Esc 照常）；`Alt+↑/↓` 切换候选 |
| 清理 | 卸载时删掉 DOM、`<style>`、监听器与在飞请求（走 `ctx.effect` 归还） |

## 5. UI 放置（AD-0005，取代 AD-0003）

| 方案 | 优点 | 缺点 | 取舍 |
| --- | --- | --- | --- |
| A. `conversation.composer.dock`（list） | 官方槽位；就在输入卡下方一行；零 DOM 依赖 | 位置在卡下方，不是「框里的灰字」 | **M1 首选** |
| B. 行内 ghost（脱离 React 树的绝对定位节点） | 最接近 Claude 的观感 | 依赖 Lexical 的 DOM 结构 | **M2 皮肤**，锚点找不到就退回 A |
| C. `conversation.input.overlay`（list） | 浮层，视觉自由 | 与 `/`、`@` 菜单抢浮层与键盘仲裁 | 不用 |
| D. `conversation.input.activity`（single） | 官方槽位 | 只有一个控件的位置，装不下一句话 | 备选 |
| E. `conversation.composer`（chain） | 完全自控 | 临时接管整个输入框，代价过大 | 不用 |

> 2026-12-14（[AD-0006](adr/0006-official-placeholder-slot.md)）：上游在 0.3.0-rc.1 开放了官方行内 hint 槽
> `conversation.input.placeholder`（chain / session）。灰字已改由它渲染（`select(owner)` → `matched`），
> 不再画 DOM、不再隐藏 `[data-composer-placeholder]`；`conversation.composer.dock` 只留作引擎锚点。

## 6. 输入框 facade（已核实签名）

```js
// 在槽位组件里：sessionId 由槽位注入；在服务里：sessions.binding(id)?.ctx
const input = scope.get("conversation").input.for(scope);
const state = input.state.getSnapshot();          // { draft, draftRev, phase, claim?, occurrences, queue }
const span  = input.actions.captureInsertion();   // { start, end, draftRev }
input.actions.insertText(text, span);             // 返回 true 才算成功
```

要点：**binding 只在同步编辑期间借用，不跨 await 持有**；异步消费者必须把拒绝结果留给用户操作。

## 7. 失效模式

| 情况 | 表现 | 处理 |
| --- | --- | --- |
| 没有可用模型路由 | 无建议 | `204` + warn 一次，冷却期内不再重试 |
| 模型超时 / 429 | 无建议 | 记 metric，退避 |
| 输出为空 / 太长 / 带多余 Markdown | 无建议 | 丢弃；只对「空/拒答」重问一次，仍不合规则放弃 |
| 截断于 `max-tokens` | 可能仍有建议 | 首行合规则照常采纳，不再整条丢弃 |
| 浏览器中途离开 | 宿主不再白跑 | `res.close` 中止辅助请求并立刻释放单飞闸门 |
| 用户已在打字 | 建议不出现或立即消失 | 发请求前判空草稿；渲染前比对 `draftRev` |
| 会话切换 | 当前视图里的建议跟着清空 | 以 `sessionId` 为键；切回时恢复记忆里的那条（0.2.0） |
| 宿主版本不兼容（无 facade / 无槽位） | 功能整体不启用 | 启动时探测，写一条 warn |
| 插件被停用 | DOM、样式、监听、请求全清 | `ctx.effect` 归还 |

## 8. 配置项草案

> 触发策略：**每轮结束都出**（用户 2026-10 决定）。`idle` / `shortcut` 两种模式本轮不做，等有人真需要再加。

| 键 | 类型 | 默认 | 边界 |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | 总开关 |
| `provider` / `model` | string | 空 = 跟随会话最近一次主请求的路由（`session.requestContext()`） | 两者必须同时给或同时空 |
| `maxTurns` | number | 3 | 1–8 |
| `candidateCount` | number | 3 | 1–3；一次请求最多产出几条候选，`Alt+↑/↓` 循环 |
| `maxInputBytes` | number | 4000 | ≥ 512（0.5.0 起由 8000 下调） |
| `maxOutputTokens` | number | 160 | ≥ 32（0.5.0 起由 128 上调，给三候选留余量） |
| `maxHintChars` | number | 48 | 8–200，每条候选生成后再次截断 |
| `timeoutMs` | number | 15000 | 1000–60000 |
| `perSessionCooldownMs` | number | 0（每轮都出） | ≥ 0 |
| `locale` | `auto` / `zh` / `en` | `auto` | 跟随 locale 服务 |

> 配置项以 `Config`（schemastery）声明，全部有默认值。**0.3.0-rc.4 的 Plugin Manager 不会从 schema 自动生成表单**：
> 只有 `.volatile()` 字段会被 settings 服务投影，插件还需在客户端注册 `plugins.row.config` / `plugins.bundle.config`
> （经 `ctx.configForms` 读写）—— 见 [RESEARCH.md](RESEARCH.md) 4.11。配置目前通过插件行的 profile 配置生效；设置页见 TASKS S-13。
>
> 2026-12-29（0.6.0 [AD-0008](adr/0008-auxiliary-model-task.md)）：模型与推理档改由 DSH 0.4 的官方
> `auxiliary-model` 任务槽提供（任务 `next-hint`，偏好行 `auxiliary-model-next-hint`），在插件设置页 /
> 设置 → 模型里自动出控件；`provider` / `model` 配置键仍可固定「主路由」。
>
> 2026-12-29（0.7.0，S-13）：所有 `Config` 字段改为 `.volatile()`；`resolveConfig` 把 `{ get() }` 引用变成
> 活 getter（改配置即时生效）。浏览器半边注册 `plugins.bundle.settings` 面板（id `next-hint`，
> `ctx.configForms.get("next-hint")`），渲染全部字段的读写控件（`provider/model` 合并为一个
> `provider/model` 文本框，用 `mutate` 原子 set/unset 两键）。

## 9. 安全与隐私

- 只在用户自己配置的模型路由上跑；不引入任何第三方端点。
- 路由要求 DSH owner admission（`ctx.connection.admit`），不只是 loopback / 同源；无 cookie 的本机请求会 401/403。
- 浏览器只发 `sessionId`，会话原文由宿主在进程内取用一次，不落盘、不进日志、不跨进程。
- 远端（非 loopback）来源：路由直接拒绝，与市场插件的既定边界一致。
- Desktop 壳转发时会删掉 `origin` / `cookie` / `sec-fetch-site`，再塞自己的 `dsh-auth-*` cookie
  （同类作者在 [`#10769`](https://github.com/deepseek-ai/deepseek-harness/discussions/10769) 实测）：
  `admit()` 因此靠 cookie 命中 owner peer，origin 比较被跳过。所以**不能**再加一条「必须带 Origin」，
  `isAllowedOrigin(undefined) === true` 是刻意为之，`tests/host/routes.test.mjs` 用断言钉住。
- DSH 0.3+：`webServer.register` 的 `auth` 默认 `"required"`，webserver 走 `webserver/authorize`
  选出 Peer 并作为 handler 第三个参数传入；handler 只查 `peer.principal?.kind === "owner"`。
  0.3.0 的 `ctx.connection.admit(req)` 需要 `connection.authentication` 注入才能从插件上下文调用
  （否则抛 `cannot get property "connection.authentication" without inject`），所以只在 0.2.x
  （没有 peer 参数）时回退到它，且抛错一律 403。
- 建议条是**建议**：无论内容多像指令，都不自动发送。
