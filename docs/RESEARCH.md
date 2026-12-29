# 调研（一手证据 + 外部来源）

> 调研时间：2026-10（本机 DSH Desktop `0.2.1-rc.2`，build `332895e0`）
> 复核：2026-11-08，本机已升到 **`0.2.2-rc.1`**；发行版里逐条重扫接缝见 `4.9。
> 复核：2026-12-14，本机已升到 **`0.3.0-rc.1`**；静态扫描 + 隔离 web 宿主实测见 `4.10，社区复扫见 `3.4。
> 复核：2026-12-14 晚，本机升到 **`0.3.0-rc.2`**：接缝计数不变；隔离 web 宿主实测 405 / 404 / 401 同前。
> 复核：2026-12-18，本机升到 **`0.3.0-rc.4`**：接缝扫描 + 隔离 web 宿主实测 + 元数据/设置/usage 新事实见 `4.11，社区与市场复扫见 `3.5。
> 复核：2026-12-29，本机升到 **`0.4.0-rc.1`**：接缝全在 + `auxiliary-model` 新服务见 `4.12，社区/市场复扫见 `3.6。
> 结论先行：**官方没有该功能，社区市场也没有该插件，但缝合点全开，且每一条都有可指认的出处。**

## 1. 本机环境事实

| 项 | 值 |
| --- | --- |
| 运行时包目录 | `D:\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai`（306 个包） |
| profile | `C:\Users\123\.dsh\profiles\desktop`（`cordis.yml` 为空数组，实际条目由 `cordis.patch.yml` + bundles 组合） |
| 已装第三方插件 | `@linxin666/dsh-web-all`、`dsh-context`、`@liustack/modsearch`、`dsh-univer-office`、`dsh-session-surgeon` |
| node | `C:\Users\123\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`（v24.21.0） |
| pnpm | 同上 `...\dependencies\pnpm\bin\pnpm.mjs`（用上面的 node 跑） |
| git | 2.55.0（可用）；`gh`、`npm` 本机不可用；`pwsh` 工具当前报 `powershell.exe ENOENT` |

> 因此本仓库的自动化一律用 **node 脚本**，不依赖 powershell / npm / gh。

## 2. 官方内置能力扫描（结论：没有）

- 对 306 个 `@deepseek-ai/*` 包、2815 个文件做过 `suggest` 全量检索：
  命中只有 ① 输入框 `/`、`@` 的候选菜单（`dsh-client-ui-input-trigger`，i18n 键 `suggestions.aria` = 「触发候选建议」）
  ② 会话标题生成 ③ 无关词（"suggestedName" 之类）。
- 不存在任何「回合结束后推荐下一句」的实现、配置项或槽位。

## 3. 市场扫描（清单内没有同类）

> 这里的「没有同类」只覆盖**市场清单**与**官方代码**，不是全网结论：
> 社区 Discussions 里的先例见 [3.1](#31-复核2026-10-20发布当天出现了同类)。

`https://dsh-market.com/manifest/plugins.json` → 143 个插件（`generated: 2026-10-20`），按
`suggest | 推荐 | 补全 | ghost | auto.complete | next.prompt | 提示` 逐条过滤，无同类。
最接近的三个（都不是我们要做的）：

| 插件 | 做了什么 | 与我们的关系 |
| --- | --- | --- |
| `dsh-prompt-enhance` | 把**你已写的草稿**改写成结构化提示词 | 证明「读写输入框」可行，但方向相反 |
| `dsh-quote-followup` | 划选文本 → 以引用 chip 追加进输入框 | **本项目客户端实现的主要参照** |
| `@wingsky-1/dsh-notifier` | 回合完成/错误事件通知 | 证明宿主侧事件 → SSE → 浏览器这条链路可行 |

### 3.1 复核（2026-10-20，发布当天）：出现了同类

市场清单里仍然没有这三方中的任何一个，但官方 Discussions 里已经有人做了几乎同款：

| 项目 | 做法 | 与我们的差异 |
| --- | --- | --- |
| [`dsh-composer-prediction`](https://github.com/deepseek-ai/deepseek-harness/discussions/10053) `0.7.8`（2026-10-22） | 回合结束 → 一笔辅助请求 → 灰字画在 `conversation.input.overlay`；自带设置页与配置持久化 RPC；**按会话缓存建议**（切回来立即恢复、不重发请求）；**Esc 关闭**；按 `session + turn` 去重；序列守卫丢弃迟到响应；**0.7.7 起组合期不排期，并在检测到本插件时整段暂停（让位）；0.7.8 把共享 `data-composer-ghost` 移到实际画出的节点（per-offer）** | 我们：**同样**浏览器侧判定（`session.running` 真→假）+ 宿主无状态 POST；差异在挂载点（官方 `conversation.composer.dock` 槽位 + 自绘绝对定位节点 vs overlay）、配置走宿主 schemastery（无自带设置页）、**没有**跨会话缓存（切换即丢）、**没有** Esc（见 OPEN-QUESTIONS C5） |

两边在「复用 `ctx.llm`、推理档压到最低、绝不上屏草稿」三点上独立收敛到同一结论 —— 这说明设计的约束抓对了。

**共存（写进 README）**：两个插件都会往同一个输入框画灰字，也都会每轮各花一笔模型调用。
0.7.7 起落地**单边让位**（0.7.8 把共享属性收敛到 per-offer 节点）：它把 `dsh-next-hint` 写进 `KNOWN_GHOST_PACKAGES`，只要启动图里有本包，
或 DOM 里有 `[data-next-hint-anchor]` / `[data-next-hint-state]` / `[data-next-hint="ghost"]`，
就整段暂停自己的预测；共享属性 `data-composer-ghost` 是给第三方动态检测用的入口。
所以同装时的行为是确定的：**我们出灰字，它暂停**（≤0.7.6 的旧版仍会双画）。
0.1.3 起我们的灰字节点也带 `data-composer-ghost`，只在真的画出来时才有；
`data-next-hint-anchor` 是常驻节点，不能当「此刻正在显示」的信号。

2026-10-21 作者回复，更正了两点：他**也**在浏览器侧用 `useSession(running)` 判定，predict 路由**同样无状态**
（有状态的只是设置用的 config RPC）；所以「浏览器判定 / 宿主无状态」不是差异，差异只在挂载点、设置页、会话缓存与 Esc。
回复时两边都还没有跨插件检测，而且都在 document 级监听 keydown —— 若让位失效，一个 Tab 仍可能同时采纳两条 ghost；
他当时也同意「共享的『已有 ghost 在场』DOM 属性」是最小信号。IME 方面他没有 `compositionend` 代码：
可见性只看 composer store 的 `draft === ''`，组合文本已经反映在 store 里，所以不会闪；
他建议在 `data-composer-composing` 置位期间直接抑制 —— 0.1.2 采纳了这条（见 4.8.1 与 OPEN-QUESTIONS C5）。

2026-10-22 `dsh-input-assist` 作者在 #6313 给了更根本的诊断：他也没有 `compositionend` 代码，
可见性只对照 composer store 的 `draft/rev`，「画」和「撤」读同一对值，所以不存在晚一拍的窗口；
他认为我们那一下闪不是 IME 本身，而是**渲染与判定读了两份状态**。
0.1.4 因此在 0.1.2 的请求闸门之外，又在 `compositionstart` 时立即 `hide()` + abort
（异步结果画出来的灰字不能只等下一轮 store flush），并把组合期的 Tab 让给 IME（`isComposing` / 229）。
真实输入法逐帧复测仍是 C5。

### 3.2 不是同类，但会撞在同一块屏幕上：`dsh-input-assist`

[`dsh-input-assist`](https://github.com/deepseek-ai/deepseek-harness/discussions/6313)（`0.8.0`，2026-10-23）做的是**打字时的续写**
（Copilot 式、光标后内联、逐词 Tab、流式渐显），以及中英错别字检查；不是「回合结束后的下一句」。
两者场景基本不重叠：

| 时刻 | `dsh-input-assist` | `dsh-next-hint` |
| --- | --- | --- |
| 你正在打字 | 续写**这一句** | 不出（草稿非空） |
| 回合结束、框是空的 | 停笔 800ms 后出 | 出一整句**下一句** |

唯一重叠是「空框停笔」：可能同时看到两条 ghost。真撞上就关掉其中一个的开关 ——
一个管「把这句写完」，一个管「下一句说什么」。

0.8.0 已适配 DSH `0.2.1-rc.2`（`engines.dsh >=0.2.1-rc.2`），124 条测试；运行时依赖只剩
`@deepseek-ai/schemastery` 一个，`dsh-settings` / `cordis-plugin-loader` 已转为 type-only devDep。

### 3.3 四家同款：可吸收的经验（2026-10-25）

同类现在有四家（按首次发帖时间）：

| 项目 | 交互 | 值得学的 |
| --- | --- | --- |
| [`dsh-reply-suggestions`](https://github.com/deepseek-ai/deepseek-harness/discussions/9656)（jabingu，0.1.17） | 回合结束 → 灰字；**Enter 填入**、Esc 隐藏；用量/费用统计卡片；只取上一轮 400/1200 字符、96 token、关闭深度思考；缓存 + 并发去重；66 测试 | Enter 与原生发送的仲裁；`llm.stream` 的 usage 统计与费用估算；更紧的取样预算 |
| [`dsh-composer-prediction`](https://github.com/deepseek-ai/deepseek-harness/discussions/10053)（Amir，0.7.8） | 回合结束 → 灰字；Tab；**按会话缓存**；Esc；设置页；序列守卫；0.7.8 把共享 `data-composer-ghost` 改成 per-offer；让位给本插件 | 跨会话恢复（C6）；Esc（C5）；设置页 |
| [`dsh-composer-predictions`](https://github.com/deepseek-ai/deepseek-harness/discussions/10769)（Stijnus，1.2.4） | 回合结束 + 打字停顿续写；Tab；**Alt+↑/↓ 循环最多 3 个候选**；Esc；设置 → 通用；**owner 鉴权**；IME 候选窗让键；**refused insertion 后清 stale ghost**；36 测试；要求 rc.3 | `ctx.connection.admit(request)` + `peer.principal.kind === "owner"`（0.1.5 已补）；候选循环；失败采纳后立即 hide |
| `dsh-next-hint`（本仓库，0.1.5） | 回合结束 → 灰字；Tab；空/拒答重试一次；IME 组合期不画；0.1.5 补 owner 鉴权 | — |

**优先级 backlog（以后优化）**：

1. ~~owner 鉴权~~（0.1.5 已做）；~~refused insertion 后 hide~~（0.1.5 已做）。
2. Esc 关闭（C5）；组合结束后重试一次（Stijnus 的 IME resumption）。
3. 切回会话恢复灰字（C6，Amir 的 per-session cache）。
4. 设置页（三家都有；我们只有 schemastery Config）。
5. npm 发布（Stijnus / jabingu 都在 npm；我们的「检查更新」因此永远看不到 GitHub 更新）。
6. 多候选循环（Stijnus 的 Alt+↑/↓）。
7. 用量 / 费用统计（jabingu）。
8. 单一 draft 真值重构（honlnk 的建议：画/撤同源，减少晚一拍）。
9. 取样预算下调：Amir 64 token、jabingu 96 token/400+1200 字符，我们默认 128 token/8000 字节。

**Stijnus 的补充（2026-10-25，[`#10769`](https://github.com/deepseek-ai/deepseek-harness/discussions/10769)）**：
Desktop 壳的 `forwardWebRequest` 在转发前删掉 `host` / `origin` / `cookie` / `sec-fetch-site`，
再塞一个 `/connect` 阶段拿到的 `dsh-auth-*` cookie。于是 `admit()` 里 origin 比较被跳过、
cookie 命中共享的 owner peer。**如果我们在 `admit` 之外再加一条「必须带 Origin」或
「`Sec-Fetch-Site` 必须同源」的检查，Desktop 路径会静默失效** —— 他那边能活，就是因为没加。
我们的 `isAllowedOrigin(undefined) === true` 正好是这条，`tests/host/routes.test.mjs` 用断言钉住。

**rc.3 兼容性**：官方 `0.2.1-rc.3`（2026-10-23）发布。源码扫描
`@deepseek-ai/dsh-client-ui-conversation@0.2.1-rc.3`：`conversation.composer.dock` /
`data-input-scroll` / `data-composer-placeholder` / `data-composer-composing` /
`captureInsertion` / `insertText` 都还在；release notes 没有 composer 破坏性变更。
**未真机跑过 rc.3**，升级后需要一次手测。

### 3.4 2026-12-14 复扫：同类爆发，官方接缝出现

- 同类从 4 家涨到「约二十几个」（`#14703` 的说法）。新帖：`#13435 dsh-input-suggestions`（JeffreySuen-x，0.4.4）。
  新仓库：`Panmax/dsh-next-step-suggestion`、`ZevGit/dsh-next-step-hint`、`jhckevin/dsh-composer-prediction`、
  `Wordpost/dsh-composer-predictions`、`xuhuawork/dsh-composer-predictions`、`Andy-zch/dsh-next-step-suggest`、
  `let5sne/dsh-input-predict`；以及 `dsh-plugin-collection/dsh-suggest-ghost`（npm 0.12.0，2026-12-09）。
- `#14703`（vladon，2026-12-01）点名引用我们 `#10397`，提议官方内置 prediction + `conversation.composer.prediction` 槽位。
- `#12774`（AqualCross，2026-11-09）：`data-placeholder` 在 contenteditable 上，可见占位是兄弟节点 `[data-composer-placeholder]`；
  隐藏错的那个会让输入框不可用。我们隐藏的是 `[data-composer-placeholder]`，没踩这个坑。
- 同类更新：Stijnus `dsh-composer-predictions` 1.3.4（npm，2026-12-13）、Amir 0.7.8、honlnk 0.8.0、`dsh-suggest-ghost` 0.12.0。
- 我们四条帖没有新回帖；仓库 0 issue / 0 PR。dsh-market 清单 293 项里没有同类，npm 上也没有 `dsh-next-hint`。
- **0.3.0-rc.1 release notes 出现官方接缝**："Plugins can provide session-specific inline hints in an empty composer
  without modifying the draft. by @EricMoin"（0.2.3-alpha.1 起）。细节见 `4.10；迁移记入 TASKS S-19。
- 其它：会话状态迁到 `dsh-client-ui-session-status`（读取它的插件需 inject）；前端也拿到 Cordis 配置；
  `ui-slots`/`ui-primitives`/`ui-dockkit` 成为可替换包；Cordis 4.0.0-rc.12；React 19；Node 最低 24.22.3。

### 3.5 2026-12-18 复扫：市场与推广面

- 新帖：`#15612`（UltramanGaia，`dsh-hints`，2026-12-14）—— 点击式 1–3 条候选 chip，挂 `conversation.input.dock`；交互不同，同场竞争。
  `#15901`（2026-12-17）讨论 `engines.dsh` 区间在 0.3.0 稳定版被拒；我们的 `>=0.3.0-rc.1` 开区间不受影响。
- 市场：`dsh-market.com` 清单（297 项，2026-12-17）、`dshmarket.com`（`awesome-dsh-plugin` 16,186 项）、`dsh.market`（`2BingLing/dsh-market`）、
  `libukai/awesome-deepseek-harness` 此前均未收录本插件。0.5.0 已提交：`awesome-dsh-plugin` PR（单文件
  `data/plugins/xiaoshenming__dsh-next-hint.yml`）、`zhu1090093659/dsh-community-plugins` PR（`community.json` 按 id 升序插入，
  本地 `community-index.cjs` 校验 298 项 OK）、`2BingLing/dsh-market` issue、`libukai/awesome-deepseek-harness` PR（中英 README）。
- 仓库元数据：补 topics（`deepseek-harness-plugin`、`dsh`、`prompt-suggestions`、`tab-completion`、`autocomplete`），
  描述加入多候选；GitHub Release `v0.5.0`；新增 `assets/icon-180.png`（storefront 要位图，`icon.svg` 只用于 DSH Plugin Manager）。
- 社区回帖：`#12752`（官方扩展点 + 现有插件事实，不承诺路线图）、`#14703`（补充 0.5.0 多候选落地）、
  `#10397`（0.5.0 发布说明中英双语）；`#10769` / `#10053` 已有实质回复，不再补刀。

### 3.6 2026-12-29 社区与市场复扫

- 市场收录：`awesome-dsh-plugin`（dshmarket.com 目录）PR #24118 已合并；`zhu1090093659/dsh-community-plugins`
  （dsh-market.com 创意工坊）PR #321 已合并，`manifest/plugins.json` 已出现 `dsh-next-hint`（rank 156）；
  `2BingLing/dsh-market` issue #544 已收录并自动关闭；`libukai/awesome-deepseek-harness` PR #178 仍 OPEN（CLEAN）。
- 新同类：`#15612 dsh-hints`（2026-12-14，输入框上方 1–3 条可点选 chip，挂 `conversation.input.dock`）、
  `#16036 Ghost Text 幽灵补全`（2026-12-18，输入框预测下一句 + 写到一半 Tab 续写）。
- 帖子暂无新回复（#10397 8 条均为我方；#12752 / #14703 各 2 条，含 12-18 回复）；仓库 0 issue / 0 PR。
- DSH 发布：`0.3.0-rc.5`（12-23）、`0.4.0-alpha.1`（12-23）、`0.4.0-alpha.2`（12-26）、`0.4.0-alpha.3`（12-26）、
  `0.4.0-rc.1`（12-26）；本机已升到 `0.4.0-rc.1`。

## 4. 已核实的缝合点（每条都能复查）

### 4.1 包声明（双半包）

出处：`dsh-univer-office@0.3.7`、`dsh-quote-followup@0.2.10`、`dsh-session-surgeon@0.2.6` 的 `package.json`。

```json
"exports": { ".": "./plugin/index.mjs", "./client": "./plugin/client.js" },
"dsh": {
  "engines": { "dsh": ">=0.2.0-rc.1" },
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": { "platform": "web", "inject": ["@deepseek-ai/dsh-client-ui-conversation"] }
}
```

- `dsh.bundle.patch` 指向 bundle patch，patch 里 `- insert: [{ id, name }]` 把条目插进 profile 花名册。
- `dsh.client.platform` 必须是 `web`；`dsh.client.inject` 列的是**客户端模块请求**（`@deepseek-ai/dsh-client-*`）。
- 官方 `@deepseek-ai/dsh-client-modules` 的 README 明确：宿主扫描 Loader 条目、按 `/plugins` 提供 bundle，浏览器懒加载。

### 4.2 浏览器半边的模块形状

出处：`dsh-quote-followup@0.2.10/lib/client.js` L19、L744-745。

```js
window.__ModuleLoader__.load({
  id: "dsh-quote-followup",
  factory: (require) => { /* … */ exports.inject = ["inputTriggers", "locale", "sessions", "uiSession"]; exports.apply = apply; return module.exports; }
});
```

即：客户端半边 = 注册一个 factory，`exports.inject` 声明要注入的**客户端服务名**，`exports.apply(ctx, config)` 是入口。

> **两个 inject 不是一回事，别写混：**
> - `package.json` 里的 `dsh.client.inject` = **模块请求**（要加载哪些 `@deepseek-ai/dsh-client-*` 包）；
> - 客户端 bundle 里的 `exports.inject` = **运行时服务名**（`sessions`、`locale`、`inputTriggers` …）。
> 前者写错 → 打包/加载失败；后者写错 → `ctx` 上拿不到服务。
（宿主半边则是 ESM 导出 `{ name, inject, Config, apply }`，出处：`@deepseek-ai/dsh-session-title-first-prompt-llm` 与 `@deepseek-ai/dsh-agent-instructions` 的 `lib/index.js` 末行导出。）

### 4.3 输入框 facade（读草稿 + 写草稿）

出处：`dsh-quote-followup@0.2.10/lib/client.js` L255-300。

```js
const scope = sessions.binding(sessionId)?.ctx ?? sessions.scope?.(sessionId); // 0.1.7+ 返回 { ctx }
const conversation = scope.get?.("conversation");
const input = conversation.input.for(scope);          // 输入框 facade
const state = input.state.getSnapshot();              // { draft, draftRev, phase, occurrences }
input.insertText(lead, { start, end, draftRev });     // 返回 true 才算成功
input.insertReference(quoteChip, { start, end, draftRev });
```

要点（原文注释里的教训，直接抄）：**binding 只在同步编辑期间借用，不跨 await 持有**；
`insertText` 只在 `draftRev` 仍然有效且编辑器可编辑时成功，异步消费者必须把拒绝结果留给用户操作。

### 4.4 输入区域的槽位

出处：`@deepseek-ai/dsh-client-ui-conversation` README（本机 0.2.1-rc.2）。

| 槽位 | 语义 |
| --- | --- |
| `conversation.input.overlay` | 输入框内浮层，列表形态（`/`、`@` 菜单就注册在这） |
| `conversation.input.activity` | 模型选择器与发送键之间的**单个控件**，可展开占满工具条 |
| `conversation.composer` | 链式选择，可临时接管整个输入框（重，不建议） |

### 4.5 宿主半边：事件 → 辅助 LLM → 通道路由

- 辅助 LLM 请求的先例：`@deepseek-ai/dsh-session-title-first-prompt-llm` —— 通过 `ctx.llm` 发一笔**与主请求解耦**的请求，自带 system instruction 与 JSON 框架，独立 `provider/model` 路由，失败保留兜底且不影响主流程。
- 路由先例：`dsh-session-surgeon` 宿主半边 `inject = ["tools", "webServer"]`，在 `plugin/routes.mjs` 里注册 `/api/session-surgeon`。
- 事件推送先例：`@wingsky-1/dsh-notifier` 用 `/api/dsh-notifier/events` 的 EventSource 把**宿主侧**判定的事件推给浏览器。

### 4.6 结论：推荐实现路径

**宿主半边**判定轮次结束 → 组装最小上下文 → `ctx.llm` 辅助请求 → 得到一句建议 →
挂在插件自己的路由上（SSE 或轮询）→ **浏览器半边**渲染建议条 → 采纳时走 4.3 的 `insertText`。

### 4.7 源码复核（`0.2.1-rc.2`，逐条对照 file:line）

> 复核方式：直接读本机 `D:\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\` 下的发行版产物。
> 只记「能指到行」的结论；没跑起来的一律标成「待首跑」。

| # | 结论 | 出处 |
| --- | --- | --- |
| 1 | 输入区域的公开子槽位不止三个：`conversation.composer.bar` 声明了 `attachments`(single)、`overlay`(list)、`permission`(single)、`left`(list)、`plan`(single)、`right`(list)、`model`(single)、`activity`(single)、**`dock`(list)**，作用域都是 `session`（`attachments` 为 `session-maybe`） | `dsh-client-ui-conversation/lib/client.js` L19880-19920 |
| 2 | `conversation.composer.dock` 渲染在**输入卡下方**那一行，与上下文占用环同排（`.dock{display:flex;gap:12px;padding-top:4px}`） | 同文件 L19161-19168、L18703 |
| 3 | `conversation.input.overlay` 是卡片顶边的绝对定位浮层（`.overlayAnchor{height:0;position:absolute;inset:0 0 auto}`），`/`、`@` 菜单就在里面 | 同文件 L18997-19001；`dsh-client-ui-input-trigger/lib/client.js` L1913 |
| 4 | 输入框自带**行内 ghost**：`.input p:last-child:after{content:var(--dsh-composer-hint)}`，变量由 `DraftEditor` 的 `hint` prop 写入（JSON.stringify），来源只有「已认领的 `/命令`」的 `input.claim.hint` | 同文件 L18703、L18141-18172、L18964-18969 |
| 5 | 输入框公共动作面：`captureInsertion()` / `insertText(text, span)` / `setDraft(text)` / `submit()`；快照字段 `draft, attachmentIds, draftRev, phase, claim?, occurrences, queue` | 同文件 L14912-14937、L15676-15686 |
| 6 | 客户端插件形状：`exports.inject` 是**运行时服务名**；`ctx.inject([...], scope => ...)`；`scope.slots.inject(name, () => scope.slots.register({ name, id, order, locale, inject }, View))`；`ctx.effect(() => ctx.locale.register(NS, { zh, en }))` | `dsh-client-ui-input-trigger/lib/client.js` L1894-1941 |
| 7 | 客户端 bundle 可直接 `require("react")` / `require("react/jsx-runtime")` / `require("react-dom")`，第三方包同样如此 —— 无需构建步骤也能写 UI | 同文件 L1-10；`@linxin666/dsh-web-all/lib/client.js` 首行 |
| 8 | 插件可自行注入样式：`document.createElement("style")` + `dataset.pluginCss` 去重（官方包就是这么干的） | `dsh-client-ui-conversation/lib/client.js` L19176-19181 |
| 9 | 宿主辅助请求：`ctx.llm.prepareCall({provider, model, maxTokens}, signal, adjust)` → `{ config, stream(options) }`；`createUserMessage` + `BlockAssembler` 来自 `@deepseek-ai/dsh-llm`；超时用 `deadline(signal, ms, code)` | `dsh-session-title-llm/lib/index.js`（`executeSessionTitleLlm`） |
| 10 | 宿主路由：`ctx.webServer.register({ kind: "exact", path, handler })` → disposer；重复注册抛错；匹配 exact → 最长前缀 → fallback | `dsh-host-webserver/lib/index.js` L326-333、L381-394 |
| 11 | 宿主能按 `sessionId` 取会话：`ctx.sessions.get(id)` / `list()`；`session.deriveMessages()` 给出派生消息历史，`session.requestHeader()` 记录上次请求路由，`session.snapshotEvents(fromSeq)` 给窗口 | `dsh-session/lib/index.js` L1980-1987、L1672-1687、L1612、L1452 |
| 12 | 会话事件里轮次用的是 `turn/start` 与 `turn/end` | `dsh-session/lib/index.js`（事件字面量） |
| 13 | 浏览器侧有会话运行位：`session.running` + `handleRunning(running)` 同步 | `dsh-api-session-controller/lib/types/client/sessions/session.js` L54、L438-448 |

**这些结论改变了设计**：见 [AD-0004](adr/0004-client-triggered-request.md)（判定在浏览器、一次请求-响应，SSE 与宿主轮次订阅取消）
与 [AD-0005](adr/0005-rendering-seams.md)（槽位优先，`dock` 取代「DOM 注入」成为 M1 首选）。

### 4.8 首跑实测：灰字为什么「有时有、有时没有」

环境：DSH Desktop `0.2.1-rc.2`；另起一个隔离的 `web` profile（`dsh web --no-open --port <port>`，
`DSH_HOME` 指向临时目录），插件用 `link:` 装进去，用 headless Chrome + CDP 驱动真实会话。

观测手段（不靠猜）：

- 浏览器侧：`console.debug("[next-hint] …")` 与锚点上的 `data-next-hint-state`；
- 宿主侧：`204` 响应头 `x-next-hint-reason`。

结果（同一会话、四条普通回合）：

| 回合 | 结果 | 原因 |
| --- | --- | --- |
| 用一句话解释什么是栈 | `shown:11` | 正常 |
| 现在几点了 | `reply:204 empty` | 模型原样回了 `NONE`（base64 `Tk9ORQ`） |
| 谢谢 | `reply:204 empty` | 同上 |
| 给我一条整理桌面文件的建议 | `shown:20` | 正常 |

**根因不是客户端竞态，而是系统指令自己留的逃逸口**：`If nothing sensible follows, reply with the single word: NONE`。
短对话、寒暄、纯问答时模型频繁选择拒答；`cleanHint` 按约定把 `NONE` 丢掉 → `204 empty` → 没有灰字。

修复与复测：

1. 指令里删掉 `NONE`，改为「即使回合很短也要给一条具体的下一句」；
2. 收到空/拒答时用更严格的指令**再问一次**；
3. `max-tokens` 截断但有可用首行时照常采纳。

同一组提示词（含上文两条原本拒答的）复测 **4/4 都出灰字**。另外在同一环境确认：
新会话第一轮结束后 dock 槽位挂载并会补发一次请求；`Tab` 采纳会把整句写进草稿；一打字灰字立刻消失。

### 4.8.1 IME 组合期守卫（0.1.2）

按 `dsh-composer-prediction` 作者的建议：灰字在 IME 组合期一律不出现。
实现落在两处纯检查上，不新增监听器：

- `composerOf()` 读编辑器根上的 `data-composer-composing`，把 `composing` 带进结果；
- `snapshot()` 把该标记并进输入快照，`requestable()` 遇到 `composing === true` 直接返回 false。

于是请求闸门与「已画灰字是否仍有效」的检查都会在组合期关上，`compositionend` 之后由输入状态的自然发布会重新评估。
**尚未做的**：真实输入法下逐帧复测（正常提交 / 取消 / 直接按 Esc 三种结束），以及 Esc 关闭本身 —— C5 仍开着。

### 4.9 复核（`0.2.2-rc.1`，2026-11-08）

> 这次不读源码包，直接读本机装着的发行版
> `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar`（213,240,777 字节），
> 按「字符串出现次数 + 上下文形状」核对。静态扫描 ≠ 运行时行为，所以真机跑一轮仍算未做。

| 接缝 | 在 `0.2.2-rc.1` 里的样子 |
| --- | --- |
| `conversation.composer.dock` | 槽位声明 `{ kind: "list", scope: "session" }`（`packages/client/ui-conversation/src/client/contract/slots.ts:327`）；渲染点带 `"data-composer-dock": true` 并 `renderSlot("conversation.composer.dock", {})` |
| 输入框动作面 | `captureInsertion: () => ({ ...this.caretSpan(), draftRev: this.rev })`；`insertText(text, span)` 仍只在 revision 未变时写入，形状未变 |
| `[data-input-scroll]` | 编辑器滚动容器仍在（`div{ref: scrollRef, className: css.scroll, "data-input-scroll": true}`） |
| `[data-composer-composing]` | 仍由宿主维护：`compositionstart/end` + `editor.isComposing()` → `toggleAttribute("data-composer-composing", …)`；样式里还有 `[data-composer-composing] p:last-child:after{content:none}` |
| `[data-composer-placeholder]` | 仍在；宿主自己的占位伪元素（`--dsh-composer-hint`）也在，灰字要避开它的位置 |

两条顺带确认：

- **dock 是 `list` 槽，不是 `single`** —— 本插件与同类、摆件类插件可以共存。对照
  [`#12571`](https://github.com/deepseek-ai/deepseek-harness/discussions/12571)：
  `conversation.input.model.label` 是 `single`，三家连接器插件为此被迫比优先级。
- 宿主自己就用 `data-composer-composing` 做组合期抑制 —— 我们 0.1.2 读这个属性，与官方判定同源，
  比插件侧自己记 `compositionstart` 更不容易晚一拍。

**这次没做的**：在 `0.2.2-rc.1` 上用真实 GUI 跑一轮。

### 4.10 复核（`0.3.0-rc.1`，2026-12-14）：一次真正的破坏性升级

**静态扫描（`app.asar`，244,861,319 字节）**：接缝全在。

| 接缝 | 在 `0.3.0-rc.1` 里 |
| --- | --- |
| `conversation.composer.dock` | 仍是 `list` 槽；`InputBar` 渲染 `<div data-composer-dock>` + `renderSlot("conversation.composer.dock", {})` |
| `InputState` | `draft` / `attachmentIds` / `draftRev` / `phase: 'plain'\|'adjudicating'\|'claimed'\|'submitting'\|'sending'` / `claim?` / `occurrences` / `queue` |
| `InputActions` | `captureInsertion(): TokenSpan`（`{...caretSpan(), draftRev: this.rev}`）；`insertText(text, span)` 仍以 `frozen(phase) \|\| disposed` + `span.draftRev !== this.rev` 为门 |
| DOM 标记 | `[data-input-scroll]` / `[data-composer-composing]`（宿主用 compositionstart/end + isComposing() 维护）/ `[data-composer-placeholder]` / `[data-composer-overlay]` / `[data-composer-dock]` 都在 |
| 会话运行位 | `dsh-api-session-controller` 的 `projectList()` 仍写 `byId[sessionId] = { ..., running: entry.running }`；`ISessions.list: ObservableSnapshot<SessionListState>` |
| 客户端服务 | `sessions.scope(id)`、`scope.sessions.list`、`actx.get("conversation").input.for(actx)`、`ctx.locale.register`、槽位 `inject: (sessionId) => ...` 都在 |
| 模型 | `@deepseek-ai/dsh-llm` 仍导出 `createUserMessage`、`BlockAssembler`；`prepareCall({provider, model, reasoningEffort, maxTokens}, signal, adjust)` |
| 会话 | `deriveMessages()`、`requestContext()`（`{provider, model, contextWindow?, systemPromptUpdate?}`）、`cwd` 都在 |
| 鉴权 | `ctx.connection.admit(request)` 仍在，但实现改为 `this.authentication.authenticate(request)`：**从插件上下文调用需要注入 `connection.authentication`** |

**运行时一刀（隔离 web profile：`DSH_HOME=/tmp/nh-home-03`，`dsh web --no-open --port 0`）**

1. `link:` 装插件 → 启动 → 带 cookie `GET /api/next-hint` → **405**：路由注册成功，宿主半边在 0.3.0 能挂上。
2. 带 cookie `POST {"sessionId":"bogus"}` → **500**。临时 console.error 拿到真实异常：
   `Error: cannot get property "connection.authentication" without inject at Proxy.admit (dsh-client-connection/lib/index.js:422:15)`。
3. 修法：0.3.0 的 `webServer.register({ kind: "exact", path, handler })` 默认 `auth: "required"`，
   webserver 自己走 `webserver/authorize` 选出 Peer 并作为 handler 第三个参数传入
   （`WebRoute.handler: (req, res, peer?: PeerScope) => void | Promise<void>`）。
   有 `peer` 就只查 `peer.principal?.kind === "owner"`；没有 `peer`（0.2.x）才回退 `connection.admit(req)`；
   `admit` 抛错一律 403（fail closed）。
4. 复测：无 cookie → **401**；带 cookie + 假 session → **404**（进到我们 handler 的会话查找）；带 cookie + 空 sessionId → **400**。

**同一版 release notes 里的新官方接缝（还没用，TASKS S-19）**

`conversation.input.placeholder`：`kind: "chain"`, `scope: "session"`, `inline: true`。注册选项
`select: (owner) => unknown | null`（按 priority 升序试，第一个非 null 胜出，值作为组件的 `matched` prop；4.10 原文写的 order 有误，4.11 已更正）；
`owner` 是 `{ sessionId }`。渲染条件 `draft === '' && attachments.length === 0 && !claimActive`，
走 `renderSlotChain("conversation.input.placeholder", { sessionId: placeholderSessionId }, { fallback: placeholderText })`。
组件拿到的标准 props 有 `sessionId` / `useInput` / `inputActions` / `useSessionStatus` 等。
—— 这就是「不改草稿、在空输入框里显示会话级 inline hint」的官方写法；**0.3.0 已采用**（AD-0006）。

### 4.11 复核（`0.3.0-rc.4`，2026-12-18）：接缝全在，四条新事实

> 复核方式：读已安装发行版 `app.asar`（`dsh/package.json` → `0.3.0-rc.4`）的源码；静态扫描，未在 rc.4 上跑真机 GUI。

**接缝**：4.10 里的每一条在 rc.4 都还在：`conversation.input.placeholder`（chain / session / inline；
`owner = { sessionId }`；`select` 返回 `null` 才让位、非 null 值作为组件的 `matched` prop）、
`conversation.composer.dock`（list）、`captureInsertion()` / `insertText(text, span)`（`frozen(phase) || disposed`
与 `draftRev` 守卫不变）、`data-composer-composing` / `data-composer-placeholder` / `data-composer-overlay` /
`data-input-scroll`、`sessions.list` 快照 `byId[id].running`、`requestContext()`（`{ provider, model, contextWindow?, systemPromptUpdate? }`）、
`ctx.llm.prepareCall(config, signal, configure)` + `BlockAssembler` + `createUserMessage`、
`webServer.register` 的第三参 `peer` 与默认 `auth: "required"`。`ctx.connection.admit(req)` 在 rc.4 改为构造期捕获
`connection.authentication`（不再需要插件注入它；我们仍只在 0.2.x 无 `peer` 时回退 `admit`）。

**新事实 1：chain 槽按 `priority` 排序，不读 `order`。**
`dsh-client-ui-slots/src/client/index.ts`：chain 排序 `(a.options.priority ?? 0) - (b.options.priority ?? 0)`，
chain 注册选项是 `{ select, priority? }`。此前 `order: 50` 对 chain 是惰性字段 —— 0.5.0 改为 `priority: 50`，
并在 `tests/client/placeholder.test.mjs` 钉住；`select` 返回 `null` 表示放弃（返回 `undefined` 会被选中），我们一直返回 `null`。

**新事实 2：Plugin Manager 展示元数据（rc.4 已实装）。**
- `dsh-app-boot/src/package-meta.ts`：`locale/en.json` 等通过 **package exports** 解析（`${specifier}/locale/en.json`）；
  `locale/` 目录里每个 `*.json` 的 `meta.title` / `meta.description` 都会被读。未被 `exports` 覆盖的 locale 文件会让
  `readPluginMeta` 报错并丢显示文字。
- 图标：`package.json` 的 `icon` 字段或导出的 `${specifier}/icon`；仅 svg/png/jpg/jpeg/webp，≤ 256 KiB。
- 详情文档（bundle 页）：`dsh-plugin-detail/src/document.ts` 按语言链（zh-CN → zh → en）读 `locale/<lang>.json` 的
  `meta.detail`，Markdown 里的相对图片相对文档目录解析；`readBundleDetail` / `/api/plugin-manager/detail-file` 渲染，
  限制 `detailMaxBytes` 1 MiB、`detailImageMaxBytes` 5 MiB。0.5.0 已落 `locale/{en,zh}.json`、`icon.svg`、
  `docs/DETAIL{,.zh}.md` + `docs/preview.svg`，并在 `package.json` 导出 `./locale/*.json` 与 `./icon`。

**新事实 3：设置表单不是 `Config` 自动生成的。**
`dsh-settings` 的 `volatileForm()` 只投影 `.volatile()` 字段；rc.4 里没有任何客户端从 schema 自动生成表单
（`autoGenerate` 只是标志位）。插件要配置页需：(a) 给 Config 字段加 `.volatile()`；
(b) 客户端向 `plugins.row.config`（key `<包名>#<row id>` = `dsh-next-hint#next-hint`）或 `plugins.bundle.config`
（key = 包名）注册表单，通过 `ctx.configForms.get(entryId)` 的 `getSnapshot / subscribe / set / unset / mutate` 读写。
→ 我们的 `Config` 目前不会出现在任何设置页（README 已据实改写；实现留在 TASKS S-13）。

**新事实 4（顺带）：token usage 可读。**
`BlockAssembler.usage`（来自 `{ type: "usage", usage }` chunk，先于 finish）给出
`{ inputTokens, outputTokens, totalTokens?, cacheReadTokens?, cacheWriteTokens?, reasoningTokens? }`；`finish` 不带 usage。
留给 S-16 用量统计。

**键位**：`dsh-client-ui-conversation/src/client/input/editor/keymap.ts` 的方向键历史在 `event.altKey` 时直接返回 false；
包里没有 `Alt+ArrowUp/Down` 绑定；只有 `/`、`@` 菜单打开时 `arbitrate` 会先消费方向键（与我们的 `menuOpen` 守卫一致）。

### 4.12 复核（`0.4.0-rc.1`，2026-12-29）：接缝全在，新增 `auxiliary-model`

> 复核方式：读已安装发行版 `app.asar`（`dsh/package.json` → `0.4.0-rc.1`）源码 + 隔离 web 宿主实测；未做真机 GUI 逐项验收。

**接缝**：4.11 检查的每条在 rc.1 都还在 —— `conversation.input.placeholder`（chain / session / inline，
chain 仍只按 `priority` 排序）、`conversation.composer.dock`、`captureInsertion()` / `insertText()`、
`data-composer-composing` / `data-composer-placeholder`、`sessions.list` 快照 `byId[id].running`、`requestContext()`、
`ctx.llm.prepareCall(config, signal, configure)` + `BlockAssembler` + `createUserMessage`、`webServer.register`
第三参 `peer`、`ctx.locale.register(ns, { zh, en })`、`ctx.slots.register({ priority, select }, …)`、Plugin Manager
`locale/*.json` 元数据与 `meta.detail`。

**0.4 的破坏性变更与我们的关系**：
- Cordis 关联服务键名 `.` → `:`（属性访问保持点号）：我们用 `ctx.llm` / `ctx.sessions` / `ctx.webServer` /
  `ctx.locale` / `ctx.slots`，不受影响。
- `ctx.on()` / `ctx.once()` 只收 `EventOptions` 对象：本插件没有 `ctx.on`。
- `MessageSourceMap` 等类型合并改到 `@deepseek-ai/dsh-llm/types`：纯类型变更；运行时 `source: { kind: "dsh-next-hint" }` 不变。

**新能力：`@deepseek-ai/dsh-auxiliary-model`（第三方任务可用）**
- `AuxiliaryModel.bindSlot(ctx, { id, label, defaultModel, defaultEffort }, page = 'bundle')`：`rowId` 取
  `ctx.fiber.entry.options.id`（我们的行是 `next-hint`）；返回 `{ resolve(primary, signal) → { route, configure } }`。
- 第三方 bundle 在 patch 里加偏好行 `id: auxiliary-model-<task>`、`name: '@deepseek-ai/dsh-auxiliary-model/slot'`；
  行插件 `dsh-auxiliary-model/src/slot.ts` 用 `registerPreference(<task>, () => ({ model, reasoningEffort }))` 提供活偏好。
- UI 由 `dsh-client-ui-settings-models` 的 `PluginModels` 通过 `plugins.bundle.settings` 插槽自动渲染（按
  `auxiliarySlots` 的 `rowId` 匹配启用中的行）；无 `Config` 表单也能出模型 / 推理档控件。
- 解析失败 / 缺偏好行只 warn 并沿用声明默认（`defaultModel: 'primary'`、`defaultEffort: 'lowest'`）。
→ 0.6.0 接入：任务 `next-hint` + 偏好行 `auxiliary-model-next-hint`（[AD-0008](../adr/0008-auxiliary-model-task.md)）。

**隔离 web 宿主实测（`DSH_HOME=/tmp/nh-home-06`，link 安装本仓库 0.6.0）**：登录 303；无 cookie POST → 401；
带 cookie GET → 405；带 cookie + 假 session → 404；空 sessionId → 400。

**真 GUI（无头 Chrome + CDP，同一隔离宿主）**：插件页出现 `下一句提示 v0.6.0`（`locale/zh.json` 的标题、
描述与 `icon.svg` 生效）；打开 bundle 页有 `设置 / 概述 / 版本信息` 页签，设置页签的「模型」显示任务
`下一句建议`、当前值 `使用主模型 · 默认`；组件列表里 `next-hint` 与 `auxiliary-model-next-hint` 均为「运行中」。

### 4.13 0.7.0 真机闭环（2026-12-29，DSH 0.4.0-rc.1 + 真实模型）

- 隔离 home `/tmp/nh-home-07`（web profile + link 本仓库 + 复制的账号凭据 + `agent-default-model` =
  `deepseek-account/deepseek-flash`），无头 Chrome 通过 CDP 操作真实 Web GUI：
  - 第一轮真实对话结束 → 灰字流式出现（`data-next-hint-state=shown:6`，随后长到整句；该次模型只给了 1 条，英文）；
  - 第二轮停止后出现 3 条候选：`1/3` + `Alt+↑↓ 换一条`；`Alt+↓` → `2/3`、`Alt+↓` → `3/3`、`Alt+↑` → `2/3`；
  - `Tab` 把当前候选 `Verify all index links resolve to existing files` 写进草稿并收起灰字；
  - 页面内直接 `POST /api/next-hint` 返回 `{hint, hints:[3 条中文候选]}`；
  - 插件页「设置」页签渲染出「建议设置」表单（开关 / 语言 / 7 个数字项 / 主路由覆盖）；把 `candidateCount`
    改成 2 后，`/tmp/nh-home-07/profiles/web/cordis.patch.yml` 出现 `config: { candidateCount: 2 }`，重载后仍为 2。
- 观察到的问题与处理：中文对话下模型两次给出英文建议 → 0.7.0 把自动语言措辞改为「用户最近一条消息的语言」并加
  「Always write in …」行；多候选改为「exactly N lines / 不要合并」并要求。

## 5. 外部调研

| 来源 | 采纳了什么 |
| --- | --- |
| [dsh-ecosystem-spec](https://github.com/T-Auto/dsh-ecosystem-spec)（社区互操作规范，非官方） | 「解耦优于到处 import 上游包」的工程纪律；但**不把它当 ABI**（这也是 `dsh-session-surgeon` 更新技能里明确写过的教训） |
| [dsh 插件开发教程（DEV）](https://dev.to/henry_lin_3ac6363747f45b4/deepseek-harness-dsh-cha-jian-kai-fa-jiao-cheng-4h6j) | 插件的四个导出 `name / inject / Config / apply` —— 已在本机包内逐一核对属实 |
| [awesome-deepseek-harness](https://github.com/libukai/awesome-deepseek-harness) | 生态现状；确认没有同类 |
| [Claude Code sub-agents](https://code.claude.com/docs/zh-CN/sub-agents)、[agent teams](https://code.claude.com/docs/zh-CN/agent-teams) | 并行 agent 的职责边界：一个 agent 一个窄目标、独立上下文、结果用结构化回传 |
| Git worktree 并行开发实践（多篇） | 一条并行泳道 = 一个 worktree + 一个分支；冲突在合并前解决，不在共享工作区里抢写 |
| 本机先例 `dsh-session-surgeon/docs/IMPLEMENTATION-CONTRACT.md` | **文件所有权表**：多 agent 并行时，谁写哪个文件写死在合同里，禁止越界 |

## 6. 多智能体并行开发：本项目采用的做法

1. **接口先行**：并行前先把 `src/` 的纯函数签名与数据结构冻结（`docs/ARCHITECTURE.md` §4），写进 `src/contracts/`。
2. **一个泳道一个 worktree**：`git worktree add ../dsh-next-hint-wt/<lane> -b feat/<lane>`，互不共享工作区。
3. **文件所有权**：合同里的表说了算；需要改别人的文件 → 提 issue 式留言给主控，不直接动手。
4. **每个泳道自带测试**：`node --test tests/<lane>/` 必须绿，否则不许合并。
5. **主控只做三件事**：冻结接口、合并顺序、跑集成矩阵。不做功能实现，避免自己成为冲突源。
6. **合并顺序**：契约层 → 宿主半边 → 浏览器半边 → 配置/i18n → 文档。每步 rebase 到最新 `main` 后跑全量测试。

## 7. 未解决

见 [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md)。凡是「我猜它能用」的都还没写进这里。