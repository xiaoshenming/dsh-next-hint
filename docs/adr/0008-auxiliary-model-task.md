# AD-0008 用 DSH 0.4 的 `auxiliary-model` 声明 `next-hint` 任务

- 状态：已接受（2026-12-29），新增于 [AD-0007](0007-multi-candidate-hints.md) 之后
- 相关：[ARCHITECTURE.md](../ARCHITECTURE.md) `2、`3、`8，[RESEARCH.md](../RESEARCH.md) `4.12，TASKS S-23

## 背景

DSH `0.4.0-rc.1` 新增 `@deepseek-ai/dsh-auxiliary-model`：插件可用
`AuxiliaryModel.bindSlot(ctx, { id, label, defaultModel, defaultEffort })` 声明一个辅助任务，
由 `slot.resolve(primary, signal)` 返回 `{ route, configure }`，再交给 `ctx.llm.prepareCall(route, signal, configure)`。
第三方 bundle 在自己的 patch 里加一行 `name: '@deepseek-ai/dsh-auxiliary-model/slot'`、
`id: auxiliary-model-<task>` 的偏好行，Plugin Manager 的 bundle 设置页（`plugins.bundle.settings` +
`dsh-client-ui-settings-models` 的 `PluginModels`）就会自动画出该任务的模型 / 推理档控件；
不经 `bindSlot` 声明的任务不会出现在设置页。

## 决策

1. 宿主在 `boot()` 里**惰性 import** `@deepseek-ai/dsh-auxiliary-model` 并声明任务 `next-hint`：
   `defaultModel: 'primary'`（跟随会话/配置的主路由）、`defaultEffort: 'lowest'`（最低推理档），
   `label: { en: 'Next hint', zh: '下一句建议' }`。导入失败（旧宿主）只 warn 并退回原路径。
2. `cordis.patch.yml` 增加偏好行 `auxiliary-model-next-hint`（`@deepseek-ai/dsh-auxiliary-model/slot`）；
   `dsh.engines.dsh` 提到 `>=0.4.0-rc.1`，0.3.x 用户留在 0.5.0。
3. 路由解析抽到纯模块 `src/route.mjs`：`resolveHintCall(session, config, hintSlot, signal)` 先算旧式
   `resolveRoute()`，再让槽 `resolve(primary, signal)` 决定最终 `route` 与 `configure`；槽抛错或返回不合形
   一律退回旧路由 + 最低推理档（任务配置不可用不能把灰字永久静音）。`signal` 是 `AbortSignal.any([disconnect, timeout])`。
4. `requestHint` 增加可选 `configure`：有就用槽给的策略，没有仍用 `leastEffort`（最低推理档）。
5. 任务不带 `notice`（`'history'` 的文案点名 Timeline，不宜复用）；隐私说明留在 README 与插件描述。

## 后果

- 好处：模型 / 推理档通过官方框架配置，不用自建表单（S-13 只差其余 Config 字段）；默认行为与旧版一致（主模型 + 最低档）。
- 好处：`provider` / `model` 配置键继续作为「主路由」的显式覆盖；用户在任务偏好里选 auxiliary / 固定模型时优先级更高。
- 代价：要求 DSH `>=0.4.0-rc.1`；旧宿主无法安装 0.6.0（可在 GitHub 源固定 `v0.5.0`）。
- 约束：`auxiliary-model-next-hint` 行与 `next-hint` 行都在同一个 bundle patch 里，两者同启停。
- 退出条件：上游若把任务偏好并入 `Config` 表单，删除偏好行，只保留 `bindSlot`。
