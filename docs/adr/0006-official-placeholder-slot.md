# AD-0006 渲染：改用官方 `conversation.input.placeholder` chain 槽

- 状态：已接受（2026-12-14），取代 [AD-0005](0005-rendering-seams.md) 的 M2 行内 ghost 皮肤
- 相关：[ARCHITECTURE.md](../ARCHITECTURE.md) `5、[RESEARCH.md](../RESEARCH.md) `4.10、TASKS S-19

## 背景

DSH 0.3.0-rc.1（0.2.3-alpha.1 起）的 release notes：

> Plugins can provide session-specific inline hints in an empty composer without modifying the draft. by @EricMoin

`app.asar` 实读到的接缝：

- 槽位 `conversation.input.placeholder`：`kind: "chain"`, `scope: "session"`, `inline: true`；
- 注册必须带 `select: (owner) => unknown | null`，`owner = { sessionId }`；按优先级升序试，第一个非 null 胜出，
  并以 `matched` prop 传给组件；全 null 落回内置 placeholder；
- 渲染点：`showPlaceholder = draft === '' && attachments.length === 0 && !claimActive` 时
  `renderSlotChain("conversation.input.placeholder", { sessionId }, { fallback: placeholderText })`，
  包在 `[data-composer-placeholder]` 里（`position:absolute; inset:4px 8px auto 14px; pointer-events:none; text-overflow:ellipsis`）；
- 组件拿到的标准 props 含 `sessionId`、`matched`、`t`、`useInput`、`inputActions` 等。

## 决策

1. 灰字渲染迁移到该 chain 槽：`select(owner)` 只读插件模块里的 `visible` Map（sessionId → hint 文本），
   有则返回 `{ text }`，否则 `null`。
2. 组件 `PlaceholderHint` 只返回 `<span data-next-hint="ghost" data-composer-ghost>` + 文本 + `Tab 采纳` 键提示；
   位置、颜色、省略号从宿主 `[data-composer-placeholder]` 继承。
3. chain 的 `select` 只在 SlotOutlet 渲染时执行，而 SlotOutlet 用
   `useSyncExternalStore(host.subscribe(slotKey), host.getVersion(slotKey))` 订阅槽位版本。
   因此每次 `visible` 变化，插件都 dispose + 重新 `ctx.slots.register(...)` 以 bump 槽位版本 —— 不写宿主 DOM。
4. 引擎（请求、采纳、Esc、按会话记忆、IME 守卫）不变，仍挂在 `conversation.composer.dock` 的隐藏锚点上。
5. `dsh.engines.dsh` 提到 `>=0.3.0-rc.1`（旧宿主没有这个槽位）。

## 后果

- 好处：不再依赖 `[data-input-scroll]` 的 DOM 结构、不隐藏宿主的 placeholder；可见文本自动成为 textbox 的可访问名称；
  观感与原生 placeholder 完全一致（同字体 / 位置 / 省略号）。
- 代价：只支持有该槽位的宿主（>=0.3.0-rc.1）；`select` 读插件模块状态，严格说不是纯函数（只读 Map，不抛错）。
- 代价：每次 show/hide 重新注册一次 chain 条目（bump 版本），换来 outlet 重新选举。
- 退出条件：上游若提供可写的 hint API 或可订阅的 store，就不用重新注册。
