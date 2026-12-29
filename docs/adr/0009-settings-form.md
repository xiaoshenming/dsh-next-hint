# AD-0009 设置表单：volatile 配置 + `plugins.bundle.settings` 面板

- 状态：已接受（2026-12-29），完成 TASKS S-13，接在 [AD-0008](0008-auxiliary-model-task.md) 之后
- 相关：[ARCHITECTURE.md](../ARCHITECTURE.md) `8、[RESEARCH.md](../RESEARCH.md) 4.11 / 4.13

## 背景

DSH 0.4 不会从 `Config` 自动生成表单；settings 服务只投影 `.volatile()` 字段（`volatileForm()`），
插件要在自己的 bundle 页设置页签出控件，必须注册 `plugins.bundle.settings` 并用 `ctx.configForms` 读写。
0.6.0 已由官方 `auxiliary-model` 任务覆盖模型 / 推理档（AD-0008），但其余配置键（开关、语言、候选数、预算、超时、冷却、
主路由覆盖）此前只能改 profile 配置。

## 决策

1. `Config` 的每个字段都加 `.volatile()`；cordis 传给 `apply()` 的是 `{ get() }` 引用。
   `resolveConfig()` 用 `current()` 读取，并把 volatile 引用定义成活 getter —— 设置写入即时生效、无需重启。
2. 浏览器半边 `inject` 加 `configForms`；`ctx.configForms.get("next-hint")`（命名空间 = 行 id）拿到 `ConfigForm`，
   注册 `plugins.bundle.settings`（list, scope root, id `next-hint`, order 60）面板 `SettingsPanel`。
3. 面板只在 `subject.kind === "bundle" && subject.pkg.name === "dsh-next-hint"` 时渲染；`useSyncExternalStore` 订阅
   `form.subscribe / getSnapshot`。字段：`enabled` 复选框、`locale` 下拉、7 个数字输入（失焦时校验范围再 `form.set`）、
   一个 `provider/model` 文本框（`form.mutate` 原子 set/unset 两键；不完整的一对忽略）。只读快照禁用全部控件。
4. 不引入任何客户端 UI 依赖：自绘原生 input/select + host 主题变量。

## 后果

- 好处：所有配置都有一个受 schema 与 Host 校验的官方设置入口，写入落在 profile 用户层 `cordis.patch.yml`。
- 好处：volatile 更新不重启插件；下次 hint 请求直接读到新值。
- 代价：`client.js` 行数逼近 300 上限（当前 295），后续再加 UI 需要先拆分/精简；
  数字输入采用「失焦提交」而非即时校验，键盘输入过程不落盘。
- 约束：命名空间固定为 `next-hint`（Loader 行 id），改名需同步面板里的 `get("next-hint")`。
