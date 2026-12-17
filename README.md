# dsh-AgySwarmPlus

发布包名为 `dsh-agyswarmplus`，当前版本为 [0.1.1](https://github.com/badnng/dsh-AgySwarmPlus/releases/tag/v0.1.1)。已安装旧包 `dsh-swarm` 时，请勿在同一 profile 同时启用两个版本，以免命令和工具冲突。

在 DeepSeek Harness 的 Web 会话中组织多名子智能体协作。当前会话负责交办和终审，独立的 `swarm-leader` 拆分任务、选择角色、启动成员并初审。右侧 Hive 面板展示任务、消息、成员和协作关系。

![Hive 面板示意](docs/preview.svg)

## 安装

适用于 DSH Web。清单声明的 DSH 版本范围为 `^0.3.0-rc.2`，Node.js 为 `^22.19.0 || >=24.0.0`。需要 DSH 提供子智能体服务和可用的模型。首次使用建议先在独立工作区验证。

以下两种方式任选一种。

### 从 GitHub 安装

在 DSH 插件管理界面添加 [badnng/dsh-agyswarmplus](https://github.com/badnng/dsh-agyswarmplus)，或在终端执行以下命令。

```sh
dsh plugin --profile web add github:badnng/dsh-agyswarmplus
```

### 从 npm 安装（如可用）

如果当前 npm 源可以访问 [dsh-agyswarmplus](https://www.npmjs.com/package/dsh-agyswarmplus) 的正式版本，可通过 DSH 将插件安装到 Web 配置中。

```sh
dsh plugin --profile web add dsh-agyswarmplus@0.1.1
```

若提示找不到包或版本，请改用上面的 GitHub 安装方式。

### 安装后

两种方式均包含已编译的前后端，无需自行构建。保存进行中的任务，重启 DSH Web 后端并新建对话。若已从本地安装过同名插件，切换来源前请先核对 Web 配置，避免覆盖开发环境。

卸载时使用 `dsh plugin --profile web remove dsh-agyswarmplus`。卸载前请结束活动团队。插件数据和会话记录可能保留在本机。

## 第一次使用

1. 打开 Hive 的「设置」，选择团队负责人和各执行角色使用的模型与推理档位。未配置时继承当前会话模型。团队负责人额外占用一个子代理名额。
2. 发送一条明确的任务，例如下面这条只读请求。
3. 在成员面板确认独立负责人已经派工，在消息板查看回报。负责人初审后，当前会话核查结果并给出最终答复。

```text
/swarm 请只读检查当前项目的安装文档和测试说明。分别核对命令和文件路径，
列出证据、风险和修改建议，不要修改任何文件。
```

| 操作 | 行为 |
| --- | --- |
| `/swarm` | 开启当前会话的协作模式。简单问题仍可直接回答。 |
| `/swarm 任务内容` | 明确要求组队。当前会话向团队负责人提交目标、范围和验收标准。 |
| `/swarm off` | 关闭协作模式。已运行的团队会继续工作。 |
| 要求当前会话停止团队 | 由当前会话调用 `swarm_stop`。 |

## 分工与模型

团队负责人使用独立的 `swarm-leader` 配置。六种执行角色分别是 `researcher`、`implementer`、`verifier`、`reviewer`、`scribe` 和 `general`。角色用于分工和选择模型，不提供文件权限隔离。成员共享工作目录，建议明确各自可修改的文件及验收标准。

- 在支持唤醒的 DSH 中，两级负责人无事时结束本轮输出。成员定向联系 `swarm-leader` 或本批成员全部结束时，负责人恢复工作。负责人请求决策或提交初审报告时，主会话收到通知。普通进度可留在看板上。
- 要求避开某模型时，说明替补模型和思考强度。替换只作用于命中该条件的角色，不会重写 Hive 配置。
- 换模时请指定执行成员、目标模型和档位。插件先读取旧会话引用，确认原成员退出后才新建子会话接手。已完成的工作保留在共享目录。旧会话快照可能截断，接手前应复核已有成果。
- 初审和终审都需要模型判断。工具会检查初审报告是否存在，不能保证结论正确。处理敏感项目时，请确认所选模型供应商适合接收任务、代码和引用的对话内容。

## 跨会话引用成果

在输入框键入 `@`，从「Swarm 成果」选择已完成的任务。默认展示最近 3 条，输入 `@swarm` 或任务关键词可查找更多。普通对话候选默认隐藏插件登记的子会话，输入 `@swarm:` 可查找原始子会话。

发送时会将任务目标、已记录的成员结果、初审和终审正文提供给当前模型。过长的内容会截断。终审正文由 lead 在标记完成时通过 `swarm_update.finalReview` 保存。旧任务没有记录的内容会标明缺失。跨项目引用前请确认当前模型可以接收这些资料。

## 配置与排查

默认数据目录为 `$DSH_HOME/swarm`，未设置 DSH_HOME 时使用 `~/.dsh/swarm`。角色设置按 profile 保存。不要将个人配置、会话、凭据或调试记录提交到公开仓库。

| 配置 | 默认值 | 用途 |
| --- | --- | --- |
| `dataDir` | 空 | 使用默认数据目录 |
| `maxWorkers` | 8 | 执行成员上限，同时受宿主并发限制 |
| `maxMessageChars` | 8000 | 单条看板消息上限 |
| `devMode` | false | 开启额外诊断视图 |
| `syncFullAccess` | false | 启用后，主会话明确切换到完全访问时，插件会尝试将同一团队中权限仍匹配原沙箱模式的成员同步为完全访问。仅在信任整个团队时开启。 |
| `minFreeMiB` | 2048 | 常见本地构建和复制命令执行前的可用空间下限，单位为 MiB。设为 0 关闭空间检查。 |

派工前如果主会话与团队负责人的沙箱模式不一致，插件会暂停派工并上报。主会话收紧权限后，权限更宽的成员会被限制调用工具，已启动的外部进程可能仍在运行。

插件要求成员优先复用现有缓存，并在 `swarm-temp` 频道登记大型临时目录及清理情况。空间检查和复制保护按命令特征识别，无法覆盖所有脚本和远程环境。插件不会根据看板消息自动删除文件。

如果只有团队负责人，先检查它是否已调用 `swarm_start` 派工，以及宿主是否至少还有一个空闲名额。若更新后看不到新的模型选项，请检查当前 profile 使用的安装来源，并确认后端已重启。

## 开发和发布

使用 Node.js 24 和 pnpm 12 验证过以下流程。仓库根目录就是插件包目录。

```sh
pnpm install --frozen-lockfile --ignore-scripts --config.node-linker=hoisted
npm run check
```

`check` 依次进行类型检查、测试、构建和产物校验。可将 `DSH_INSTALL_DIR` 指向已安装的 `@deepseek-ai/dsh` 包目录，额外检查宿主兼容性。

发布前更新版本号并重新运行上述检查。将源码、锁文件、`lib/index.js`、`lib/client.js`、浏览器 source map 和类型声明一起提交。检查 `git status`，确保没有遗漏更新的构建文件。直接从 GitHub 安装依赖这些已提交的产物，无需 GitHub Actions 或安装时构建脚本。

[DSH 插件发布说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md) · [MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
