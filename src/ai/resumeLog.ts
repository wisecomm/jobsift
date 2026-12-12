import { z } from 'zod'
import type { AiProvider } from '../shared/types'
import type { ResumeCriteria } from './resume'
import type { StorageArea } from './settings'

const LOG_KEY = 'resumeLog'
/** Oldest entries fall off past this, so the log never grows without bound. */
export const MAX_RESUME_LOG = 30

/** One analysis: the file's name and what the AI read from it. The resume text itself is never kept. */
export interface ResumeLogEntry {
  id: string
  fileName: string
  analyzedAt: string
  provider: AiProvider
  model: string
  criteria: ResumeCriteria
  truncated: boolean
  /** Set on the one entry most recently applied to the criteria form. */
  appliedAt?: string
}

const entrySchema = z.object({
  id: z.string(),
  fileName: z.string(),
  analyzedAt: z.string(),
  provider: z.enum(['local', 'gemini', 'exaone']),
  model: z.string(),
  criteria: z.preprocess(
    // A short-lived build kept the resume summary under `experience`.
    (v) => (v !== null && typeof v === 'object' && !('description' in v) && 'experience' in v ? { ...v, description: v.experience } : v),
    z.object({
      keywords: z.array(z.string()),
      career: z.enum(['any', 'new', 'experienced']),
      employmentTypes: z.array(z.enum(['regular', 'contract', 'intern', 'dispatch', 'freelance', 'partTime', 'other'])),
      description: z.string(),
    }),
  ),
  truncated: z.boolean(),
  appliedAt: z.string().optional(),
})

/** Newest first. Unreadable entries are dropped rather than breaking the whole log. */
export async function loadResumeLog(area: StorageArea): Promise<ResumeLogEntry[]> {
  const raw = (await area.get(LOG_KEY))[LOG_KEY]
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const parsed = entrySchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

async function store(area: StorageArea, entries: ResumeLogEntry[]): Promise<ResumeLogEntry[]> {
  await area.set({ [LOG_KEY]: entries })
  return entries
}

export async function addResumeLog(area: StorageArea, entry: Omit<ResumeLogEntry, 'id' | 'appliedAt'>): Promise<ResumeLogEntry> {
  const saved: ResumeLogEntry = { id: crypto.randomUUID(), ...entry }
  await store(area, [saved, ...(await loadResumeLog(area))].slice(0, MAX_RESUME_LOG))
  return saved
}

/** Deletes one entry, or every entry when `id` is omitted. */
export async function deleteResumeLog(area: StorageArea, id?: string): Promise<ResumeLogEntry[]> {
  return store(area, id === undefined ? [] : (await loadResumeLog(area)).filter((entry) => entry.id !== id))
}

export async function markResumeApplied(area: StorageArea, id: string, now: Date): Promise<ResumeLogEntry[]> {
  return store(
    area,
    (await loadResumeLog(area)).map(({ appliedAt: _drop, ...entry }) => (entry.id === id ? { ...entry, appliedAt: now.toISOString() } : entry)),
  )
}
