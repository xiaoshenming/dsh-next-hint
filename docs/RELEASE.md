# 发布与安装

## 1. 版本

- SemVer。`0.x` 期间：加了用户可见能力 → minor；只修 bug → patch。
- `CHANGELOG.md` 按 Keep a Changelog，`## [Unreleased]` 永远在最上面。
- 提交前把 `dsh.engines.dsh` 与实测过的 DSH 版本对齐（写在 README 顶部）。

## 2. 首发检查表

1. `package.json`：去掉 `private`，版本改 `0.1.0`，补 `repository` / `homepage` / `bugs`。
2. `node --test` 全绿。
3. 桌面端按 `3 装一遍，走一遍 [TESTING.md](TESTING.md) `4 的手工矩阵。
4. `README.md` / `README.zh.md` 补截图（建议条 + 采纳后）。
5. git tag `v0.1.0`，push 到 `main`。

## 3. 安装（DSH Desktop）

```
设置 → 插件 → 添加：github:<owner>/dsh-next-hint#main
```

CLI 等价物**只适用于自管 profile**（桌面 profile 由应用独占，CLI 会拒绝 `--profile desktop`）：

```sh
dsh plugin --profile web add "github:<owner>/dsh-next-hint#main"
```

装出来的是一份**没有 .git 的拷贝**（pnpm 从 codeload 解出来的 tarball），因此：

- **用户侧更新**（`github:` 源）= `cd ~/.dsh/profiles/desktop && pnpm update dsh-next-hint`，或插件页卸载后重新添加 `github:<owner>/dsh-next-hint#main`，再重启。
  插件页的「检查更新」只比较 npm registry 源（`@linxin666/dsh-client-ui-plugin-manager` 的 `check-updates` 对 `git` 源直接 `continue`），
  GitHub 安装永远显示「已是最新版本」，不能当版本判据。
- 本地开发 = `link:` 指向 checkout，改完重启 Web GUI。

## 4. 本地开发闭环

```sh
# 在 profile 里链接本地 checkout（只做一次）
cd ~/.dsh/profiles/desktop
pnpm add "link:D:/project/chap2/dsh-next-hint"
# 重启 DSH / 重开 Web GUI 窗口
```

> 本机没有全局 pnpm，用随运行时分发的那份：
> `node "C:/Users/123/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs"`

## 5. 跟随上游（每次 DSH 升级后必看）

| 依赖的 seam | 出处 | 失效信号 |
| --- | --- | --- |
| `conversation.input.for(scope)` | `dsh-client-ui-conversation` | 采纳无效 / facade 不存在 |
| `sessions.binding(id).ctx` | 客户端 `sessions` 服务 | 拿不到 scope |
| 宿主轮次结算事件 | 宿主 session 事件 | 建议不再触发 |
| `webServer` 路由 | `dsh-session-surgeon` 已验证 | 路由 404 |

## 6. npm 发布（0.7.0 起已备好）

本机/CI 没有 npm 凭据时，`.github/workflows/publish.yml`（手动 `workflow_dispatch`）会检测不到 `secrets.NPM_TOKEN` 并**跳过**发布，不会把构建弄红。

发布步骤（任一）：

1. **GitHub Actions**：在 GitHub 仓库 Settings → Secrets and variables → Actions 添加 `NPM_TOKEN`（npmjs.com → Access Tokens，Automation 或 Granular 带 publish 权限），然后 Actions → Publish → Run workflow。
2. **本机**：`npm login`（浏览器授权）后，在仓库根目录 `npm publish --access public`（先 `npm whoami` 确认是 `xiaoshenming`）。

发布前可自查：`npm pack --dry-run`（确认 42 个文件、无 `private: true`、版本号与 tag 一致）；名字 `dsh-next-hint` 已在 npm 上确认为未占用（2026-12-29 查询返回 404）。

不发 npm 也能分发：`npm pack` 生成的 `dsh-next-hint-<version>.tgz` 可挂到对应 GitHub Release（`gh release upload v<version> dsh-next-hint-<version>.tgz`），市场条目可用 `tarball:` 指向它。
