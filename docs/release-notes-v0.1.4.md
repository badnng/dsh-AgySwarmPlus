## dsh-AgySwarmPlus 0.1.4

本次为兼容性发布：在保留 DSH `0.3.0-rc.2` 支持的同时，正式支持 **DSH `0.4.0-rc.1`**，修复升级 `0.4.0-rc.1` 时因 `engines.dsh` / peerDependencies 声明过窄而被版本门禁拒绝加载的问题。

### 主要变更

- **`engines.dsh`**：由 `^0.3.0-rc.2` 调整为 `^0.3.0-rc.2 || ^0.4.0-rc.1`。
  - 说明：DSH 使用 `semver.satisfies(version, range, { includePrerelease: true })` 判定，`^0.3.0-rc.2` 的上界 `<0.4.0-0` 会排除 `0.4.0-rc.1`，因此 `0.1.3` 在 `0.4.0-rc.1` 下会被拒绝加载。
- **peerDependencies 同步放宽**（避免 pnpm/npm 在 DSH `0.4.0-rc.1` 下报错或装入重复旧实例）：
  - `@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-host-webserver` → `^0.3.0-rc.2 || ^0.4.0-rc.1`
  - `@deepseek-ai/cordis` → `~4.2.0 || ~4.3.0`（适配 DSH `0.4.0-rc.1` 的 `cordis ~4.3.0`）
  - `@deepseek-ai/schemastery` → `~3.20.0 || ~3.21.0`（适配 DSH `0.4.0-rc.1` 的 `schemastery ~3.21.0`）
- **构建产物同步提交**：更新 `lib/index.js`、`lib/client.js`、`lib/client.js.map` 与 `lib/types/`，支持直接从 GitHub 安装。
- **文档与校验**：更新 `README.md` 的版本范围与安装命令说明，新增 `CHANGELOG.md`；`verify-build.mjs` 的版本范围检查同步覆盖 `0.3.x` / `0.4.x`。

### 验证情况

- `npm run check`（`typecheck` + `vitest run` + `build` + `verify-build`）通过。
- 使用 DSH 官方 `evaluatePluginCompatibility` 验证本包清单：在运行时 `0.3.0-rc.2` 与 `0.4.0-rc.1` 下均无未满足的要求（无需版本豁免）。
- 源码接口核对：未使用 DSH `0.3.0-rc.3` → `0.4.0-rc.1` 升级指南中移除的 API。`remote.commands` 点号服务键在 `0.4.0-rc.1` 仍受兼容支持（后续 DSH 大版本移除该兼容前会迁移为 `remote:commands`）。

### 安装与升级

```sh
# 从 npm 安装或升级
dsh plugin --profile web add dsh-agyswarmplus@0.1.4

# 或从 GitHub 指定标签安装
dsh plugin --profile web add github:badnng/dsh-agyswarmplus#v0.1.4
```

> 注意：不要与旧包 `dsh-swarm` 在同一 profile 同时启用。安装/升级后请重启 DSH Web 后端，并在新会话中验证 Hive 面板与 `/swarm` 派工。若切换安装来源（GitHub ↔ npm），建议先核对 profile 的 `package.json` 与 `dsh.profile.bundles`，避免残留两条同名来源记录。
[完整变更](https://github.com/badnng/dsh-AgySwarmPlus/compare/v0.1.3...v0.1.4)
