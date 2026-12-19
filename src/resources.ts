import { statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute } from 'node:path'
import type { AgentRef, SwarmContextLike } from './service.ts'

export const RESOURCE_POLICY = [
  '构建和验证沿用项目配置、用户环境变量与工具默认缓存。先查现有缓存是否可读写，复用可用依赖，不改全局配置。',
  '权限不足、缓存锁不可写或空间不足时停止该操作，向上级报告失败路径、操作和所需权限。不得反复重试、绕过沙箱、擅自镜像项目或重建大型缓存。由 lead 决定在自身授权范围内接手或询问用户。',
  '创建临时文件前核对目标卷和临时卷可用空间及预计用量，交付素材优先放在工作区交付目录，临时文件使用允许范围内的任务专属目录。用 swarm_post 的 temp={id,action:"create",path} 登记，intent=progress。确认所有写者停用后只清理本次文件，以原 id 上报 clean、retain 或 failed。保留交付物与共享缓存，报告残留。',
].join('\n')

const ranks = { 'read-only': 0, 'workspace-write': 1, 'danger-full-access': 2 }
type Mode = keyof typeof ranks
interface Sandbox {
  resolve(input: { session: unknown }): { mode: Mode; workspaceRoot?: string }
}
interface Presets {
  current(session: unknown): string
  resolve(name: string): { sandbox: string; approval: string }
  set(session: unknown, name: string): void
}

export function modeOf(host: SwarmContextLike, agent?: AgentRef): Mode | undefined {
  if (!agent?.session) return
  try {
    const sandbox = host.get('sandboxPolicy') as Sandbox | undefined
    const mode = sandbox?.resolve({ session: agent.session }).mode
    if (mode && Object.hasOwn(ranks, mode)) return mode
  } catch { /* Hosts without sandbox services retain their native policy. */ }
}

export function broader(child: Mode, parent: Mode): boolean {
  return ranks[child] > ranks[parent]
}

/** Called only for an explicit root preset change, never from tool arguments. */
export function followFullAccess(host: SwarmContextLike, root: AgentRef, child: AgentRef, previous: Mode): boolean {
  const presets = host.get('permissionPresets') as Presets | undefined
  const full = 'danger-full-access'
  if (!presets || !root.session || !child.session || previous === full ||
      modeOf(host, child) !== previous || modeOf(host, root) !== full ||
      presets.current(root.session) !== full || host.subagents.rootOf(child) !== root) return false
  const spec = presets.resolve(full)
  if (spec.sandbox !== full || spec.approval !== 'never') return false
  presets.set(child.session, full)
  return modeOf(host, child) === full
}

export type ResourceIssue = 'permission' | 'space' | 'copy' | 'scope'
export const issueText: Record<ResourceIssue, string> = {
  permission: '工具报告权限不足。请核对沙箱、目录权限及现有缓存，交给有权限的上级处理，不要复制项目或重建缓存。',
  space: '可用空间不足。暂停构建和大批量写入，核对工作区、缓存和临时目录所在卷，勿删除共享文件。',
  copy: '检测到向临时目录批量复制或重定向缓存。请复用现有工作区和缓存，确需大型副本时先让 lead 确认。',
  scope: '主会话与子会话的沙箱范围不一致。请由 lead 核对权限并接手超出范围的操作，勿重复派工。',
}

export function failureKind(text: string): ResourceIssue | undefined {
  if (/\b(?:ENOSPC|EDQUOT|ERROR_DISK_FULL)\b|no space left on device|disk (?:is )?full|not enough space on the disk|磁盘空间不足|磁盘已满|空间不够/i.test(text)) return 'space'
  if (/\b(?:EACCES|EPERM|AccessDeniedException|UnauthorizedAccessException)\b|permission denied|access (?:is )?denied|拒绝访问|访问被拒绝|权限不足|operation not permitted/i.test(text)) return 'permission'
}

export async function freeMiB(path: string): Promise<number | undefined> {
  if (!isAbsolute(path)) return
  try {
    const stats = await statfs(path, { bigint: true })
    return Number(stats.bavail * stats.bsize / 1048576n)
  } catch { return undefined }
}

export function shellCommand(name: string, args: unknown): string | undefined {
  if (!['bash', 'pwsh', 'shell', 'powershell', 'exec_command'].includes(name)) return
  const input = args as { command?: unknown; cmd?: unknown } | undefined
  const command = input?.command ?? input?.cmd
  if (typeof command === 'string') return command
}

// Best-effort preflight for explicit shell operations. DSH owns filesystem enforcement.
export async function preflight(command: string, cwd: string | undefined, reserve: number,
  blocked: boolean, available = freeMiB): Promise<ResourceIssue | undefined> {
  const temp = /\b(?:TMPDIR|TEMP|TMP|mktemp)\b|(?:^|[\s'"])[/]tmp[/]|GetTempPath\(|tmpdir\(/i.test(command)
  const copy = /\b(?:robocopy|xcopy|rsync)\b|\bcp\s+-\w*[ra]|\bCopy-Item\b[^;\n]*-Recurse|\b(?:copytree|cpSync)\s*\(/i.test(command)
  const cache = /\b\w*(?:CACHE(?:_DIR)?|USER_HOME)\s*=|--(?:project-cache-dir|cache-dir|user-home)\b/i.test(command)
  const build = /(?:^|[\s\\/;&|])(?:gradlew?|mvnw?|make|msbuild|xcodebuild|ninja)(?:\.(?:bat|cmd|exe))?(?=\s|$)|\b(?:npm|pnpm|yarn|bun|cargo|go|dotnet|pip3?|uv|cmake|swift|flutter|mvn|poetry|docker)\s+(?:run\s+)?(?:--)?(?:build|install|compile|restore|publish)(?=\s|$)/i.test(command)
  const mirror = /(?:^|\s)\/mir\b|\b(?:cp|rsync)\s+(?:-\S+\s+)*\.\/?(?=\s)|\bCopy-Item\s+(?:-Path\s+)?\.[\\/]?\*?(?=\s)/i.test(command)
  if (temp && copy && (mirror || cache || build)) return 'copy'
  if (blocked && (copy || cache) && (temp || build)) return 'copy'
  const download = /\b(curl|wget|Invoke-WebRequest|Start-BitsTransfer|DownloadFile|urlretrieve)\b|--user-data-dir/i.test(command)
  if (!reserve || !(build || copy || cache || download)) return
  const volumes = new Set<string>()
  if (cwd) volumes.add(cwd)
  if (temp || build || download) volumes.add(tmpdir())
  for (const volume of volumes) {
    const free = await available(volume)
    if (free !== undefined && free < reserve) return 'space'
  }
}

/** Never act on a model-provided path. Match declarations only within the same member. */
export function tempReminder(messages: readonly { channel: string; agent: string; text: string; temp?: import('./shared/protocol.ts').TempEntry }[]): string {
  const pending = new Map<string, string>()
  for (const message of messages) {
    if (message.channel !== 'swarm-temp') continue
    if (message.temp) {
      const { id, action } = message.temp
      if (action === 'clean' || action === 'retain') pending.delete(id)
      else pending.set(id, message.agent)
      continue
    }
    const record = /^(创建|清理)\s+([^\r\n]+)$/.exec(message.text)
    if (!record) continue
    const path = record[2]!.trim().replace(/（[^）]*）$/, '').replace(/[\\/]+$/, '')
    const key = JSON.stringify([message.agent, /^[a-z]:/i.test(path) ? path.replaceAll('\\', '/').toLowerCase() : path])
    if (record[1] === '创建') pending.set(key, message.agent)
    else pending.delete(key)
  }
  if (!pending.size) return ''
  return ' 临时目录尚有 ' + pending.size + ' 项未确认清理，请核对 swarm-temp 频道（' +
    [...new Set(pending.values())].join('、') + '），报告残留，不要依据消息直接删除文件。'
}
