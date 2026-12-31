import { z } from 'zod'
import type { SiteAdapter } from '../adapter/schema'
import type { StorageArea } from '../ai/settings'
import type { SiteSettings } from '../shared/types'

const SETTINGS_KEY = 'siteSettings'

const rawSchema = z.object({
  enabledSites: z.array(z.string()),
  siteOrder: z.array(z.string()).optional(),
  maxItemsBySite: z.record(z.string(), z.number()).optional(),
  keywordsBySite: z.record(z.string(), z.array(z.string())).optional(),
  scoringGuideBySite: z.record(z.string(), z.string()).optional(),
})

function normalizeOrder(rawOrder: readonly string[], availableIds: readonly string[]): string[] {
  const known = new Set(availableIds)
  const seen = new Set<string>()
  const ordered: string[] = []
  for (const id of rawOrder) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id)
      ordered.push(id)
    }
  }
  for (const id of availableIds) {
    if (!seen.has(id)) {
      seen.add(id)
      ordered.push(id)
    }
  }
  return ordered
}

function normalizeMaxItems(raw: Record<string, number> | undefined, availableIds: readonly string[]): Record<string, number> | undefined {
  if (!raw) return undefined
  const known = new Set(availableIds)
  const cleaned: Record<string, number> = {}
  for (const [id, value] of Object.entries(raw)) {
    if (!known.has(id) || !Number.isFinite(value)) continue
    const count = Math.round(value)
    if (count >= 1) cleaned[id] = count
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined
}

export const cleanKeywordList = (items: readonly string[]): string[] => [...new Set(items.map((item) => item.trim()).filter(Boolean))]

function normalizeKeywordsBySite(
  raw: Record<string, readonly string[]> | undefined,
  availableIds: readonly string[],
): Record<string, string[]> | undefined {
  if (!raw) return undefined
  const known = new Set(availableIds)
  const cleaned: Record<string, string[]> = {}
  for (const [id, list] of Object.entries(raw)) {
    if (!known.has(id)) continue
    const keywords = cleanKeywordList(list)
    if (keywords.length > 0) cleaned[id] = keywords
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined
}

function normalizeScoringGuides(raw: Record<string, string> | undefined, availableIds: readonly string[]): Record<string, string> | undefined {
  const known = new Set(availableIds)
  const entries = Object.entries(raw ?? {})
    .map(([id, text]) => [id, text.trim()] as const)
    .filter(([id, text]) => known.has(id) && text !== '')
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

export const DEFAULT_MAX_ITEMS = 2000

/**
 * Search words a site starts with before the user has saved any site settings.
 * LinkedIn Korea lists mostly English titles, so the Korean shared keywords find little there.
 * ALIO titles name the employment type more often than the job, and Work24 needs job names to avoid clerical postings.
 */
export const DEFAULT_KEYWORDS_BY_SITE: Readonly<Record<string, readonly string[]>> = {
  linkedin: ['Developer', 'Software Engineer', 'Systems Engineer', 'IT Support'],
  alio: ['기간제', '계약직', '비정규직', '대체인력', '임시직', '위촉', '촉탁'],
  work24: ['개발자', '소프트웨어', '시스템 엔지니어', '서버', '정보보안'],
}

/** Only for a profile that has never saved site settings: once saved, an emptied keyword box stays empty. */
export const defaultSiteSettings = (availableIds: readonly string[]): SiteSettings => {
  const keywordsBySite = normalizeKeywordsBySite(DEFAULT_KEYWORDS_BY_SITE, availableIds)
  return {
    enabledSites: [...availableIds],
    siteOrder: [...availableIds],
    ...(keywordsBySite ? { keywordsBySite } : {}),
  }
}

/** Whether some enabled site has search words the user typed, as opposed to none or the shipped defaults. */
export const hasOwnSiteKeywords = (settings: Pick<SiteSettings, 'enabledSites' | 'keywordsBySite'>): boolean =>
  settings.enabledSites.some((id) => {
    const list = settings.keywordsBySite?.[id] ?? []
    const preset = DEFAULT_KEYWORDS_BY_SITE[id] ?? []
    return list.length > 0 && list.join('\n') !== preset.join('\n')
  })

export const defaultSiteMaxItems = (_adapter?: Pick<SiteAdapter, 'search'>): number => DEFAULT_MAX_ITEMS

export const siteMaxItems = (adapter: Pick<SiteAdapter, 'id'> | string, settings: SiteSettings): number => {
  const id = typeof adapter === 'string' ? adapter : adapter.id
  return settings.maxItemsBySite?.[id] ?? DEFAULT_MAX_ITEMS
}

export const siteKeywordsOverride = (
  adapter: Pick<SiteAdapter, 'id'> | string,
  settings?: Pick<SiteSettings, 'keywordsBySite'>,
): string[] => {
  const id = typeof adapter === 'string' ? adapter : adapter.id
  return [...(settings?.keywordsBySite?.[id] ?? [])]
}

export const siteKeywords = (
  adapter: Pick<SiteAdapter, 'id'> | string,
  baseKeywords: readonly string[],
  settings?: Pick<SiteSettings, 'keywordsBySite'>,
): string[] => {
  const override = siteKeywordsOverride(adapter, settings)
  return override.length > 0 ? override : cleanKeywordList(baseKeywords)
}

/** Ids that no adapter owns are dropped, and an empty result falls back to every site, so collection never has nothing to run. */
export function parseSiteSettings(raw: unknown, availableIds: readonly string[]): SiteSettings {
  const parsed = rawSchema.safeParse(raw)
  if (!parsed.success) return defaultSiteSettings(availableIds)
  const siteOrder = normalizeOrder(parsed.data.siteOrder ?? [], availableIds)
  const enabledSet = new Set(parsed.data.enabledSites)
  const enabledSites = siteOrder.filter((id) => enabledSet.has(id))
  const maxItemsBySite = normalizeMaxItems(parsed.data.maxItemsBySite, availableIds)
  const keywordsBySite = normalizeKeywordsBySite(parsed.data.keywordsBySite, availableIds)
  const scoringGuideBySite = normalizeScoringGuides(parsed.data.scoringGuideBySite, availableIds)
  const base: SiteSettings =
    enabledSites.length > 0 ? { enabledSites, siteOrder } : { enabledSites: [...siteOrder], siteOrder }
  return {
    ...base,
    ...(maxItemsBySite ? { maxItemsBySite } : {}),
    ...(keywordsBySite ? { keywordsBySite } : {}),
    ...(scoringGuideBySite ? { scoringGuideBySite } : {}),
  }
}

export async function loadSiteSettings(area: StorageArea, availableIds: readonly string[]): Promise<SiteSettings> {
  return parseSiteSettings((await area.get(SETTINGS_KEY))[SETTINGS_KEY], availableIds)
}

export async function storeSiteSettings(area: StorageArea, settings: SiteSettings): Promise<void> {
  await area.set({ [SETTINGS_KEY]: settings })
}

export type ToggleResult = { kind: 'changed'; settings: SiteSettings } | { kind: 'last-site' }

export function toggleSite(settings: SiteSettings, id: string, on: boolean): ToggleResult {
  const enabledSet = new Set(settings.enabledSites)
  if (on) enabledSet.add(id)
  else enabledSet.delete(id)
  if (enabledSet.size === 0) return { kind: 'last-site' }
  const enabledSites = settings.siteOrder.filter((siteId) => enabledSet.has(siteId))
  return enabledSites.length === 0 ? { kind: 'last-site' } : { kind: 'changed', settings: { ...settings, enabledSites, siteOrder: [...settings.siteOrder] } }
}

export function moveSite(settings: SiteSettings, id: string, direction: 'up' | 'down'): SiteSettings {
  const index = settings.siteOrder.indexOf(id)
  if (index === -1) return settings
  const target = direction === 'up' ? index - 1 : index + 1
  if (target < 0 || target >= settings.siteOrder.length) return settings
  const siteOrder = [...settings.siteOrder]
  ;[siteOrder[index], siteOrder[target]] = [siteOrder[target]!, siteOrder[index]!]
  const enabledSet = new Set(settings.enabledSites)
  return { ...settings, siteOrder, enabledSites: siteOrder.filter((siteId) => enabledSet.has(siteId)) }
}

export function setSiteMaxItems(settings: SiteSettings, id: string, maxItems: number): SiteSettings {
  const count = Math.max(1, Math.round(maxItems))
  if (!Number.isFinite(count)) return settings
  return {
    ...settings,
    maxItemsBySite: { ...(settings.maxItemsBySite ?? {}), [id]: count },
  }
}

export function setSiteKeywords(settings: SiteSettings, id: string, keywords: readonly string[]): SiteSettings {
  const cleaned = cleanKeywordList(keywords)
  const nextMap: Record<string, string[]> = { ...(settings.keywordsBySite ?? {}) }
  if (cleaned.length > 0) nextMap[id] = cleaned
  else delete nextMap[id]
  const { keywordsBySite: _dropped, ...rest } = settings
  return Object.keys(nextMap).length > 0 ? { ...rest, keywordsBySite: nextMap } : rest
}

export function setSiteScoringGuide(settings: SiteSettings, id: string, guide: string): SiteSettings {
  const { scoringGuideBySite, ...rest } = settings
  const next = normalizeScoringGuides({ ...scoringGuideBySite, [id]: guide }, settings.siteOrder)
  return next ? { ...rest, scoringGuideBySite: next } : rest
}

export const scoringGuidesChanged = (
  before: Pick<SiteSettings, 'siteOrder' | 'scoringGuideBySite'>,
  after: Pick<SiteSettings, 'siteOrder' | 'scoringGuideBySite'>,
): boolean =>
  [...new Set([...before.siteOrder, ...after.siteOrder])].some(
    (id) => (before.scoringGuideBySite?.[id] ?? '') !== (after.scoringGuideBySite?.[id] ?? ''),
  )

const canonicalKeywordsBySite = (settings: Pick<SiteSettings, 'keywordsBySite'>): string =>
  JSON.stringify(
    Object.entries(settings.keywordsBySite ?? {})
      .map(([id, list]) => [id, [...new Set(cleanKeywordList(list))].sort()] as const)
      .filter(([, list]) => list.length > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  )

export const keywordsBySiteChanged = (
  before: Pick<SiteSettings, 'keywordsBySite'>,
  after: Pick<SiteSettings, 'keywordsBySite'>,
): boolean => canonicalKeywordsBySite(before) !== canonicalKeywordsBySite(after)

export function selectAdaptersForRun(adapters: readonly SiteAdapter[], site: string | undefined, settings: SiteSettings): SiteAdapter[] {
  const byId = new Map(adapters.map((a) => [a.id, a]))
  if (site !== undefined) {
    const adapter = byId.get(site)
    if (!adapter) throw new Error(`알 수 없는 사이트입니다: ${site}`)
    return [adapter]
  }
  const enabledSet = new Set(settings.enabledSites)
  return settings.siteOrder
    .filter((id) => enabledSet.has(id))
    .map((id) => byId.get(id))
    .filter((a): a is SiteAdapter => a !== undefined)
}

export const LAST_SITE_MESSAGE = '최소 한 곳은 켜 두어야 합니다. 다른 사이트를 먼저 켜 주세요.'
