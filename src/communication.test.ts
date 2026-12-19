import { describe, expect, it } from 'vitest'
import { namedPreset, shouldNotify } from './communication.ts'
import { tempReminder } from './resources.ts'

describe('team selection and communication', () => {
  const presets = ['轻量', '轻量组', 'QA Team'].map(name => ({ name, roles: {} }))
  it('recognizes explicit, short and quoted requests but ignores incidental mentions', () => {
    expect(namedPreset('/swarm 轻量组 复核测试', presets)).toBe('轻量组')
    expect(namedPreset('/swarm --preset "qa team" Review docs', presets)).toBe('qa team')
    expect(namedPreset('请用轻量组模板检查文档', presets)).toBe('轻量组')
    expect(namedPreset('用未知组模板修复问题', presets)).toBe('未知组')
    expect(namedPreset('比较轻量组和普通组的差异', presets)).toBeUndefined()
    expect(namedPreset('轻量级重构', presets)).toBeUndefined()
  })
  it('limits progress to the board and keeps urgent decisions immediate', () => {
    expect(shouldNotify('ack', 'main')).toBe(false)
    expect(shouldNotify('milestone','main','balanced')).toBe(true)
    expect(shouldNotify('ack','main','realtime')).toBe(true)
    expect(shouldNotify(undefined,'main')).toBe(true)
    expect(shouldNotify(undefined,'swarm-temp')).toBe(false)
    expect(shouldNotify('critical','swarm-temp')).toBe(true)
  })
  it('reconciles structured temp records by id and normalizes legacy Windows paths', () => {
    const create = { agent:'a', text:'note', channel:'swarm-temp', temp:{ id:'docs', action:'create' as const, path:'temp' } }
    expect(tempReminder([create])).toContain('1 项')
    expect(tempReminder([create, { ...create, agent:'b', temp:{ id:'docs', action:'retain' } }])).toBe('')
    expect(tempReminder([{ ...create, temp:undefined, text:'创建 C:\\Work（说明）' },
      { ...create, temp:undefined, text:'清理 c:/work/' }])).toBe('')
  })
})
