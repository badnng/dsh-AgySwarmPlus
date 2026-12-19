/**
 * Model-facing tools registered by the dsh-agyswarmplus Host plugin:
 * `swarm_start`, `swarm_post`, `swarm_read`, `swarm_update`, `swarm_stop`.
 *
 * The tools are thin validated adapters over {@link SwarmService}; all
 * authorization (lead-only start/update/stop, current-swarm membership) and
 * state handling lives in the service. Each tool returns one compact JSON
 * string so the model receives a stable, parseable record.
 */

import { defineTool, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { DEFAULT_CHANNEL } from './shared/protocol.ts'
import type { AgentRef, ToolExecLike } from './service.ts'
import { SwarmService } from './service.ts'

/** Resolve the calling live Agent or throw a clear model-facing error. */
function requireAgent(exec: { readonly agent?: AgentRef | undefined }, toolName: string): AgentRef {
  if (exec.agent === undefined) {
    throw new ToolContextUnavailableError(`${toolName} 需要由运行中的 agent 调用（exec.agent 缺失）；请在 lead 会话或已启动的 worker 内调用。`)
  }
  return exec.agent
}

/** Build the execution context handed to the service. */
function toolExec(exec: { readonly agent?: AgentRef | undefined; readonly signal: AbortSignal }, toolName: string): ToolExecLike {
  return { agent: requireAgent(exec, toolName), signal: exec.signal }
}

const THREADS_PARAMETER = {
  type: 'array' as const,
  description: '可选：按成果分组的 threads。每组的 tasks 必须引用本次 workers 中的名称；未分组的 worker 会自动归入“其他任务”。',
  items: {
    type: 'object' as const,
    additionalProperties: false as const,
    properties: {
      id: { type: 'string' as const, description: '可选：稳定 thread id（字母数字下划线连字符，≤32）' },
      title: { type: 'string' as const, required: true as const, description: '该组任务的短标题' },
      goal: { type: 'string' as const, description: '可选：该组任务的成果目标' },
      tasks: {
        type: 'array' as const,
        required: true as const,
        description: '属于该组的 worker 名称（非空）',
        items: { type: 'string' as const },
      },
    },
  },
}

const PHASE_PARAMETER = {
  type: 'object' as const,
  additionalProperties: false as const,
  description: '可选：阶段指示，例如 { label: "调研", index: 0, total: 3 }（index 从 0 开始，必须小于 total）',
  properties: {
    label: { type: 'string' as const, required: true as const },
    index: { type: 'integer' as const, required: true as const },
    total: { type: 'integer' as const, required: true as const },
  },
}

const SCREENSHOTS_PARAMETER = {
  type: 'array' as const,
  description: '可选：附加截图（最多 10 张/次，总计 100 张）。path 为相对根会话工作目录的路径，或位于工作目录/swarm 数据目录内的绝对路径；仅支持 png/jpg/jpeg/webp 且 ≤10MB。',
  items: {
    type: 'object' as const,
    additionalProperties: false as const,
    properties: {
      path: { type: 'string' as const, required: true as const, description: '图片路径（相对根会话工作目录，或工作目录/数据目录内的绝对路径）' },
      caption: { type: 'string' as const, description: '可选：截图说明（≤200 字符）' },
    },
  },
}

const MODEL_PARAMETER = {
  type: 'object' as const,
  additionalProperties: false as const,
  description: '开启 /swarm 时忽略此字段，以 Hive 为准。普通模式可选：显式覆盖该 worker 的模型与推理档位（provider 与 model 必须同时给出；reasoningEffort 可选，省略时使用模型默认档位）。不填时依次使用：Hive 设置中的角色模型与推理档位 → 继承 lead 当前模型。provider/model/档位 id 来自 DSH 的模型目录（如 opencode-go / deepseek-v4.1-flash，档位 high/max 等）。',
  properties: {
    provider: { type: 'string' as const, required: true as const, description: 'DSH 供应商 id，例如 opencode-go（不是显示名）' },
    model: { type: 'string' as const, required: true as const, description: '该供应商下的模型 id，例如 deepseek-v4.1-flash' },
    reasoningEffort: { type: 'string' as const, description: '可选：该模型的推理档位 id（DSH 模型目录中的预设档位，如 low / high / max）；省略时使用模型默认档位' },
  },
}

/**
 * Build the seven swarm tools for one service instance.
 * Registration happens in `apply` through `ctx.effect(() => ctx.tools.register(tool))`.
 */
export function makeSwarmTools(service: SwarmService): ReturnType<typeof defineTool>[] {
  const start = defineTool({
    name: 'swarm_start',
    description: [
      '用户指名 Hive 团队模板时，用 preset 指定原名并省略 workers。开启 /swarm 时，当前会话 lead 提交 title、goal、instructions（用户要求、约束与验收标准），省略 workers，创建独立 swarm-leader。stage=delegated 只代表负责人已启动。当前会话无其他工作就结束本轮，等待自动唤醒。',
      '由 swarm-leader 自行分配角色并再次调用 swarm_start，提供 title、goal、workers，启动下属或追加返工批次，stage=dispatched。不可重用名称，不可另建团队。模型排除要求自动继承。普通成员无权派工。',
      '禁止在派工中要求完工再发 swarm_post，最终回复自动提交。使用 swarm_read 读取结果和成员状态。swarm-leader 独立初审，最后用最终回复提交初审报告给当前会话负责人终审。',
      '开启 /swarm 后只按 Hive 角色配置分配，未配置则按 Hive 的继承规则，忽略 workers[].model。替补仅用 swarm_models 核对，禁止按普通子代理白名单筛选。普通模式按「workers[].model 显式覆盖 → Hive 设置里的角色模型与推理档位（researcher/implementer/verifier/reviewer/scribe/general）→ 继承 lead」解析；模型列表、供应商与可选推理档位始终来自 DSH 自己的模型设置。',
      '用户要求避免某个模型时，先询问“替补用哪个模型？思考强度用哪一档（可选模型默认）？”已明确的项无需重复问。等用户确认后，本任务每次 swarm_start 均传 avoidModel 和 replacement，不得猜测、改角色、修改 Hive 或统一切换模型。其他角色沿用 Hive 配置。',
      '分工后没有独立工作就结束本轮输出，负责人 swarm-leader 用【待命】表示暂停，禁止靠反复查看目录、统计文件数或运行 sleep 等待。返回 JSON：swarmId、head、各 worker 的状态/sessionId/model/error，以及 started/failed 计数。启动失败的 worker 会标记为 failed 并写入系统消息，其余成员继续运行。',
    ].join('\n'),
    host: 'independent',
    parameters: {
      title: { type: 'string', required: true, description: 'swarm 标题（简短，4–8 个词为宜，≤160 字符）' },
      goal: { type: 'string', required: true, description: '一句话目标（单行，12–20 个词为宜，≤600 字符）' },
      preset: { type: 'string', description: '用户点名的 Hive 团队模板名称。仅根会话传入，整队使用该模板的角色模型和思考强度。' },
      avoidModel: { type: 'string', description: '避免的模型 ID，例如 kimi-k3.1-pro，跨供应商匹配。以 Hive 角色为准，忽略 workers[].model。' },
      replacement: {
        ...MODEL_PARAMETER,
        description: '用户确认的替补模型与思考强度，仅搭配 avoidModel 使用。',
        properties: { ...MODEL_PARAMETER.properties, reasoningEffort: { type: 'string', required: true, description: '用户选择的档位 ID，明确选择模型默认时填 default' } },
      },
      instructions: { type: 'string', description: '根会话给 swarm-leader 的完整交办说明，含目标、边界、上下文、验收标准，最多 12000 字符' },
      workers: {
        type: 'array',
        description: `根会话交办时省略；swarm-leader 派工时必填，1..maxWorkers，默认上限 8`,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string', required: true, description: 'worker 名称：^[a-z][a-z0-9-]{0,31}$，不能是 lead，且不可重复' },
            notifyOnFinish: { type: 'boolean', description: '仅当此成员完成后需要提前派发后续任务时设为 true。' },
            task: { type: 'string', required: true, description: '该 worker 的完整、自包含任务说明（目标、范围、交付物、验收标准）' },
            role: { type: 'string', description: 'swarm-leader 派工时必填角色标签。推荐角色键：researcher（检索/研究）、implementer（修改代码/实现）、verifier（验证/测试）、reviewer（评审）、scribe（记录/整理）、general；也可写自定义标签（如“调查员”“修复”），按别名匹配角色模型，未匹配时用 general 模型。默认 worker' },
            model: MODEL_PARAMETER,
          },
        },
      },
      threads: THREADS_PARAMETER,
      phase: PHASE_PARAMETER,
      channels: {
        type: 'array',
        description: '可选：除 main 外的额外频道名（小写字母/数字/下划线/连字符）',
        items: { type: 'string' },
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const result = await service.start(args, toolExec(exec, 'swarm_start'))
      return JSON.stringify(result)
    },
  })

  const post = defineTool({
    name: 'swarm_post',
    description: [
      '在当前 swarm 的看板上发布一条消息（kind=post）。lead 与当前 swarm 的 worker 都可以调用；非成员会被拒绝。',
      '收件人解析：to 可传名字或名字数组（如 "lead"、"worker-a" 或 ["lead","worker-a"]），文本中的 @lead / @worker-a / @all 也会被解析；all 或 @all 表示广播给除自己外的所有成员。未知收件人会报错并列出合法成员。',
      'text 会去除首尾空白；不能为空，也不能超过 maxMessageChars（默认 8000）；超限请精简后重试，不会被截断。channel 可选（默认 main；新频道会自动加入 swarm 的频道列表）。',
      '必须标明 intent。普通进度、回执仅入板，完工仅用最终回复。仅有决策或严重异常时联系 lead。用途：汇报进度、发现、阻塞、向 lead 提问或向同伴交代接口；保持简洁、信息密度高。此工具只能发布普通 post，不能发布系统消息或 result。',
      '返回 JSON：{ok, seq, head, to, broadcast, channel}。',
    ].join('\n'),
    host: 'independent',
    parameters: {
      intent: { type: 'string', required: true, description: 'progress 进度、ack 回执、finding 发现、milestone 里程碑、coordination 协调、blocker 阻塞、decision 决策、critical 严重告警、control 负责人控制指令。' },
      confirms: { type: 'integer', description: '仅 ack 用，确认已落实的控制消息 seq' },
      temp: { type: 'object', additionalProperties: false, properties: {
        id: { type: 'string', required: true, description: '团队内唯一登记 ID，更新时沿用' },
        action: { type: 'string', required: true, description: 'create、clean、retain 或 failed' },
        path: { type: 'string', description: '创建时必填，备注另写到 text' },
      } },
      text: { type: 'string', required: true, description: '消息正文（非空，≤maxMessageChars；建议简洁、可执行）' },
      to: {
        oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
        description: '可选：收件人名称或名称数组；也可在正文中 @lead/@成员/@all；all 表示广播',
      },
      channel: { type: 'string', description: `可选：频道名（默认 ${DEFAULT_CHANNEL}；匹配 ^[a-z][a-z0-9_-]{0,31}$）` },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const result = await service.post(args, toolExec(exec, 'swarm_post'))
      return JSON.stringify(result)
    },
  })

  const read = defineTool({
    name: 'swarm_read',
    description: [
      '读取发给当前成员的收件箱消息并推进未读游标。lead 与当前 swarm 的 worker 都可以调用；非成员会被拒绝。',
      '只返回发给你的直接消息、@你的提及以及 @all 广播（按 seq 升序），不会返回整块看板或别人的私聊；完整看板由 Web UI 展示。',
      '读取是原子的：本次返回的收件箱消息后，游标推进到最后一条已返回消息；若已没有更多发给你的消息，游标推进到当前 head。重复读取不会重复返回旧消息。',
      '建议：开始工作前、阶段之间、遇到阻塞时，或作为 lead 收集 worker 进度/结果时调用。limit 默认 50、最大 100。',
      '返回 JSON：{ok, head, readThrough, messages:[{seq,agent,to,broadcast,channel,text,time,kind}], counts:{total,returned,remaining}}。',
    ].join('\n'),
    host: 'independent',
    parameters: {
      limit: { type: 'integer', description: '可选：本次最多返回条数（默认 50，最大 100）' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const result = await service.read(args, toolExec(exec, 'swarm_read'))
      return JSON.stringify(result)
    },
  })

  const update = defineTool({
    name: 'swarm_update',
    description: [
      '更新当前 swarm 的规划与状态。仅 lead 可调用；worker 调用会被拒绝。',
      '可更新字段（至少提供一个）：title、goal（单行计划目标）、phase（{label,index,total}）、threads（按成果分组；tasks 必须引用当前 worker 名称，未知名称会报错；未分组 worker 自动归入“其他任务”）、screenshots（附加截图）、status（active 或 completed）。',
      'screenshots：path 相对根会话工作目录解析，或位于工作目录/swarm 数据目录内的绝对路径；必须是普通图片文件（png/jpg/jpeg/webp，≤10MB，魔数与扩展名一致）；数据目录外的路径会被拒绝。截图会复制进 swarm 的 shots/ 目录，看板只记录 id/caption/seq/time，不暴露原始路径。',
      '当 phase/threads 变化时同步更新计划；status=completed 表示整个 swarm 已完成（不停止仍在运行的 worker；停止请用 swarm_stop）。',
      '返回 JSON：{ok, swarmId, status, head, updated, screenshots, counts}。',
    ].join('\n'),
    host: 'independent',
    parameters: {
      title: { type: 'string', description: '可选：新的 swarm 标题（≤160 字符）' },
      goal: { type: 'string', description: '可选：新的一句话目标（单行，≤600 字符）' },
      phase: PHASE_PARAMETER,
      threads: THREADS_PARAMETER,
      screenshots: SCREENSHOTS_PARAMETER,
      status: { type: 'string', enum: ['active', 'completed'], description: "可选：'completed' 标记 swarm 完成；'active' 重新标记为进行中（停止请用 swarm_stop）" },
      finalReview: { type: 'string', description: '标记 completed 时一并填写终审结论、改动文件、验证结果、未完成项和风险，供「Swarm 成果」引用。' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const result = await service.update(args, toolExec(exec, 'swarm_update'))
      return JSON.stringify(result)
    },
  })

  const stop = defineTool({
    name: 'swarm_stop',
    description: [
      '停止当前 swarm：中断仍在运行的 worker、把未终结成员标记为 stopped、将 swarm 状态置为 stopped，并在看板追加系统消息“Swarm 已停止：<reason>”。仅 lead 可调用。',
      '已结束的成员（done/failed/stopped）不会被改写；中断调用失败会记录在 interruptErrors 中而不影响停止流程。重复调用是幂等的：若已经停止且无活动成员，不会重复追加系统消息。',
      '返回 JSON：{ok, swarmId, status, head, stopped, alreadyStopped, interruptErrors, counts}。',
    ].join('\n'),
    host: 'independent',
    parameters: {
      reason: { type: 'string', description: '可选：停止原因（≤200 字符，会出现在系统消息中）；默认“lead 请求停止”' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const result = await service.stop(args, toolExec(exec, 'swarm_stop'))
      return JSON.stringify(result)
    },
  })

  const wait = defineTool({
    name: 'swarm_wait',
    description: '仅供旧版无 swarm-leader 的团队手动阻塞等待。两级团队不要调用此工具。无独立工作时 lead 直接结束本轮，swarm-leader 只回复【待命】，定向消息和验收事件会自动唤醒。',
    host: 'independent',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      return JSON.stringify(await service.wait(toolExec(exec, 'swarm_wait')))
    },
  })
  const models = defineTool({
    name: 'swarm_models',
    description: '仅 lead 和 swarm-leader。只读查询 Hive 团队负责人和六种执行角色的模型与思考档位、继承模型、与设置页一致的可选替补及档位。Swarm 选型只使用此工具，禁止用 list_subagent_models 限制候选。目录不可用或不完整时如实告知，用户明确选择默认档才填 default。',
    host: 'independent',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      return JSON.stringify(await service.models(toolExec(exec, 'swarm_models')))
    },
  })
  const switchModel = defineTool({
    name: 'swarm_switch_model',
    description: '仅 lead 可用。按用户确认的模型和档位新开子会话接手。先引用原会话，再中断目标成员，确认退出后启动接手者。用 instructions 说明剩余工作、范围与验收要求。失败或已停止成员经确认传 retry=true；未创建过会话时仅交接任务和看板。核对返回的新名字、reference 和模型，不停止其他成员。',
    host: 'independent',
    parameters: {
      member: { type: 'string', required: true, description: '目标 worker 名称' },
      route: { ...MODEL_PARAMETER, required: true, description: '用户确认的目标模型',
        properties: { ...MODEL_PARAMETER.properties, reasoningEffort: { type: 'string', required: true, description: '目录档位或 default' } } },
      instructions: { type: 'string', description: '补充交接要求，最多 4000 字符。原任务与引用自动附带。' },
      retry: { type: 'boolean', description: '仅在用户同意重试失败或已停止成员时设为 true' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      return JSON.stringify(await service.switchModel(args, toolExec(exec, 'swarm_switch_model')))
    },
  })
  const control = defineTool({
    name: 'swarm_control',
    description: '仅两级负责人管理执行成员。初审已交付或失败且团队仍 active，lead 可用 member=swarm-leader、action=continue、instructions=返工要求恢复负责人并重新初审。不要重复发帖或调用原生 send_message。pause 暂停、resume 恢复、stop 中断并等待退出、redirect 改变执行约束、continue 复用已完成成员返工。仅 lead 可用 handoff 将工作交给同模型新会话。换模请用 swarm_switch_model。',
    host: 'independent',
    parameters: {
      member: { type: 'string', required: true, description: '执行成员短名，或 lead 重新初审时指定 swarm-leader' },
      action: { type: 'string', required: true, description: 'pause / resume / stop / redirect / continue / handoff' },
      instructions: { type: 'string', description: 'redirect、continue 必填，说明新约束或返工要求' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      return JSON.stringify(await service.control(args, toolExec(exec, 'swarm_control')))
    },
  })
  return [start, post, read, update, stop, wait, models, switchModel, control]
}
