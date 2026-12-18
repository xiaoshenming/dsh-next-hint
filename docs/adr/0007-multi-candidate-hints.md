# AD-0007 多候选建议：一次生成，Alt+↑/↓ 切换

- 状态：已接受（2026-12-18），扩展 [AD-0004](0004-client-triggered-request.md) 的响应契约
- 相关：[ARCHITECTURE.md](../ARCHITECTURE.md) `2、`8，[OPEN-QUESTIONS.md](../OPEN-QUESTIONS.md) C4，TASKS S-15 / S-18

## 背景

社区同类（`dsh-composer-predictions` 的 `Alt+↑/↓` 最多三个候选）与官方 feature request
[`#14703`](https://github.com/deepseek-ai/deepseek-harness/discussions/14703)、
[`#12752`](https://github.com/deepseek-ai/deepseek-harness/discussions/12752) 都指出：只有一条猜测时，
「差一点但不对」的用户只能整句删掉重打。多条候选能把这个摩擦降下来，而代价只是同一笔请求多写两行。

## 决策

1. **一次请求产出最多 `candidateCount`（默认 3，1–3）条候选**：system instruction 要求每行一条、最有用在前，
   每行仍是「可直接发送的下一句」；`src/generate.mjs` 的 `cleanHints(raw, maxChars, maxCandidates)` 逐行清洗
   （去编号/引号、折空白、去重、截断、丢弃 NONE 与跑偏长句）。
2. **契约扩展（向后兼容）**：
   - JSON 200：`{ hint, hints }`，`hints[0] === hint`；
   - NDJSON（`stream: true`）：中间行仍是 `{ hint }`（第一条候选的渐长文本）；
     最终行是 `{ hint, hints }`；流开始但无结果时写 `{ "hint": "", "hints": [] }` 清空；
   - 请求体不变（仍只有 `sessionId` / `locale` / `stream`），候选数量属于宿主配置。
3. **客户端状态**：`visible` Map 存 `{ text, index, total }`；流式只更新第一条候选，最终行用完整候选表替换但保持 index 0。
   灰字在场、焦点在输入框、无候选菜单、非组合期时：`Alt+ArrowDown` 下一条、`Alt+ArrowUp` 上一条（循环）。
   采纳（Tab）插入**当前显示**的那条；按会话记忆保存完整候选表与 index。
4. **配置**：新增 `candidateCount`；`maxInputBytes` 默认 8000 → 4000、`maxOutputTokens` 默认 128 → 160
   （吸收 S-18 预算下调与三候选的输出余量）。
5. **槽位行为不变**：仍走官方 `conversation.input.placeholder` chain 槽（AD-0006）；只有「无 → 有」才重新注册条目，
   候选切换 / 流式增长只 `notify()`，由 `useSyncExternalStore` 原地重渲染。

## 后果

- 好处：一轮只花一笔调用就能给出最多三条候选；切换不重新请求模型。
- 好处：`hint` 字段保留，旧客户端读新宿主仍可用；新客户端读旧宿主（只有 `hint`）退化为单候选。
- 代价：输出 token 上限略升（128 → 160），输入字节上限减半（8000 → 4000）作为对冲。
- 约束：`Alt+↑/↓` 在 DSH 输入框 keymap 中未绑定（方向键历史要求 `!event.altKey`）；组合期与候选菜单仍优先。
- 退出条件：上游若提供多候选的官方 composer 契约，则改用官方通道并删除本扩展。
