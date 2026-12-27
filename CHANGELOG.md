# 更新记录（Changelog）

本文件记录 `dsh-agyswarmplus` 各正式版本的主要变更。

## 0.1.4（2026-12-28）

### 新增
- 支持 DeepSeek Harness `0.4.0-rc.1`：清单 `engines.dsh` 调整为 `^0.3.0-rc.2 || ^0.4.0-rc.1`，同时保留对 `0.3.0-rc.2` 的兼容声明。

### 兼容性修复
- `peerDependencies` 中的 `@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-host-webserver` 扩为 `^0.3.0-rc.2 || ^0.4.0-rc.1`，避免在 DSH `0.4.0-rc.1` 下触发 peer 版本不匹配。
- `@deepseek-ai/cordis` peer 范围扩为 `~4.2.0 || ~4.3.0`，`@deepseek-ai/schemastery` peer 范围扩为 `~3.20.0 || ~3.21.0`，覆盖 DSH `0.4.0-rc.1` 自带的 `cordis ~4.3.0` 与 `schemastery ~3.21.0`，避免包管理器额外拉取第二份旧版 Cordis 实例。
- 插件运行时代码未改动；已核对未使用 DSH `0.3.0-rc.3` 至 `0.4.0-rc.1` 之间移除的接口（`ctx.timer`、`ctx.agentLoop.create()`、`session/page`、`agent/request-error`、`ctx.forge`、`outputSchema` 等）。

### 工程与校验
- `scripts/verify-build.mjs` 的 `engines.dsh` 断言同步允许 `^0.3.x` / `^0.4.x` 范围。
- 发布前通过 `npm run check`（类型检查、Vitest、构建、`verify-build`），并分别用 DSH `evaluatePluginCompatibility` 针对运行时 `0.3.0-rc.2` 和 `0.4.0-rc.1` 验证通过。

### 安装与升级说明
- npm 安装/升级：`dsh plugin --profile web add dsh-agyswarmplus@0.1.4`。
- GitHub 安装/升级：`dsh plugin --profile web add github:badnng/dsh-agyswarmplus#v0.1.4`（或沿用默认分支 `main`）。
- 若曾与旧包 `dsh-swarm` 混装，请不要在同一 profile 同时启用 `dsh-swarm` 与 `dsh-agyswarmplus`。升级后请重启 DSH Web 后端并新建会话验证 Hive 面板。
