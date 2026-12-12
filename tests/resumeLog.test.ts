import { describe, expect, it } from 'vitest'
import { addResumeLog, deleteResumeLog, loadResumeLog, markResumeApplied, MAX_RESUME_LOG, type ResumeLogEntry } from '../src/ai/resumeLog'
import type { StorageArea } from '../src/ai/settings'

function memoryArea(): StorageArea & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {}
  return {
    data,
    get: async (key) => (key in data ? { [key]: data[key] } : {}),
    set: async (items) => void Object.assign(data, items),
  }
}

const analysis = (fileName: string, analyzedAt = '2026-12-12T12:00:00.000Z'): Omit<ResumeLogEntry, 'id' | 'appliedAt'> => ({
  fileName,
  analyzedAt,
  provider: 'local',
  model: 'exaone3.5:2.4b',
  criteria: { keywords: ['전산'], career: 'experienced', employmentTypes: [], description: '전산 운영을 원합니다.' },
  truncated: false,
})

describe('resume analysis log', () => {
  it('keeps entries newest first and stores only the analysis, never resume text', async () => {
    const area = memoryArea()
    await addResumeLog(area, analysis('a.pdf'))
    await addResumeLog(area, analysis('b.docx'))
    const entries = await loadResumeLog(area)
    expect(entries.map((e) => e.fileName)).toEqual(['b.docx', 'a.pdf'])
    expect(new Set(entries.map((e) => e.id)).size).toBe(2)
    expect(Object.keys(entries[0]!).sort()).toEqual(['analyzedAt', 'criteria', 'fileName', 'id', 'model', 'provider', 'truncated'])
  })

  it(`drops the oldest past ${MAX_RESUME_LOG} entries`, async () => {
    const area = memoryArea()
    for (let n = 0; n <= MAX_RESUME_LOG; n++) await addResumeLog(area, analysis(`${n}.txt`))
    const entries = await loadResumeLog(area)
    expect(entries).toHaveLength(MAX_RESUME_LOG)
    expect(entries.at(-1)?.fileName).toBe('1.txt')
  })

  it('marks only the latest applied entry', async () => {
    const area = memoryArea()
    const a = await addResumeLog(area, analysis('a.pdf'))
    const b = await addResumeLog(area, analysis('b.pdf'))
    await markResumeApplied(area, a.id, new Date('2026-12-12T13:00:00Z'))
    const entries = await markResumeApplied(area, b.id, new Date('2026-12-12T14:00:00Z'))
    expect(entries.find((e) => e.id === b.id)?.appliedAt).toBe('2026-12-12T14:00:00.000Z')
    expect(entries.find((e) => e.id === a.id)?.appliedAt).toBeUndefined()
  })

  it('deletes one entry or all of them, and skips unreadable ones', async () => {
    const area = memoryArea()
    const a = await addResumeLog(area, analysis('a.pdf'))
    await addResumeLog(area, analysis('b.pdf'))
    expect((await deleteResumeLog(area, a.id)).map((e) => e.fileName)).toEqual(['b.pdf'])
    area.data.resumeLog = [...(area.data.resumeLog as unknown[]), { id: 'broken' }]
    expect(await loadResumeLog(area)).toHaveLength(1)
    expect(await deleteResumeLog(area)).toEqual([])
    expect(await loadResumeLog(area)).toEqual([])
  })

  it('reads entries a short-lived build saved under experience', async () => {
    const area = memoryArea()
    const { criteria: c, ...rest } = analysis('old.pdf')
    const { description, ...withoutDescription } = c
    await area.set({ resumeLog: [{ id: 'x', ...rest, criteria: { ...withoutDescription, experience: description } }] })
    const [entry] = await loadResumeLog(area)
    expect(entry?.criteria.description).toBe(description)
  })
})
