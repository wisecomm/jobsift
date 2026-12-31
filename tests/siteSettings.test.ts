import { describe, expect, it } from 'vitest'
import { parseAdapter } from '../src/adapter/schema'
import {
  DEFAULT_KEYWORDS_BY_SITE,
  DEFAULT_MAX_ITEMS,
  defaultSiteMaxItems,
  hasOwnSiteKeywords,
  keywordsBySiteChanged,
  loadSiteSettings,
  moveSite,
  parseSiteSettings,
  scoringGuidesChanged,
  selectAdaptersForRun,
  setSiteKeywords,
  setSiteMaxItems,
  setSiteScoringGuide,
  siteKeywords,
  siteKeywordsOverride,
  siteMaxItems,
  storeSiteSettings,
  toggleSite,
} from '../src/engine/siteSettings'
import type { SiteSettings } from '../src/shared/types'
import { siteKeywordTip } from '../src/page/siteKeywordTips'
import { adapter as first } from './helpers'

const ALL = ['jobkorea', 'second', 'third']
const second = parseAdapter({ ...structuredClone(first), id: 'second', name: '세컨드' })
const third = parseAdapter({ ...structuredClone(first), id: 'third', name: '서드' })
const adapters = [first, second, third]

describe('parseSiteSettings', () => {
  it('defaults to every available site when nothing is stored', () => {
    expect(parseSiteSettings(undefined, ALL)).toEqual({ enabledSites: ALL, siteOrder: ALL })
    expect(parseSiteSettings({ enabledSites: 'jobkorea' }, ALL)).toEqual({ enabledSites: ALL, siteOrder: ALL })
  })

  it('starts LinkedIn with English keywords only when nothing is stored', () => {
    const withLinkedin = [...ALL, 'linkedin']
    expect(parseSiteSettings(undefined, withLinkedin).keywordsBySite).toEqual({
      linkedin: ['Developer', 'Software Engineer', 'Systems Engineer', 'IT Support'],
    })
    expect(parseSiteSettings({ enabledSites: withLinkedin }, withLinkedin).keywordsBySite).toBeUndefined()
  })

  it('starts ALIO and Work24 with the keywords their tips suggest, leaving saved settings alone', () => {
    const ids = [...ALL, 'alio', 'work24']
    const fresh = parseSiteSettings(undefined, ids)
    for (const id of ['alio', 'work24']) {
      expect(siteKeywords(id, ['전산'], fresh)).toEqual(DEFAULT_KEYWORDS_BY_SITE[id])
      expect(siteKeywordTip(id)?.exampleKeywords).toBe(DEFAULT_KEYWORDS_BY_SITE[id]?.join(', '))
    }
    expect(hasOwnSiteKeywords(fresh)).toBe(false)
    expect(siteKeywords('alio', ['전산'], parseSiteSettings({ enabledSites: ids }, ids))).toEqual(['전산'])
  })

  it('does not count the shipped LinkedIn keywords as the user setting up a search', () => {
    const withLinkedin = [...ALL, 'linkedin']
    const fresh = parseSiteSettings(undefined, withLinkedin)
    expect(hasOwnSiteKeywords(fresh)).toBe(false)
    expect(hasOwnSiteKeywords(setSiteKeywords(fresh, 'linkedin', ['Developer']))).toBe(true)
    expect(hasOwnSiteKeywords(setSiteKeywords(fresh, 'second', ['전자']))).toBe(true)
  })

  it('keeps the stored choice, migrates missing siteOrder, and drops unknown ids', () => {
    expect(parseSiteSettings({ enabledSites: ['second', 'unknown', 'second'] }, ALL)).toEqual({
      enabledSites: ['second'],
      siteOrder: ALL,
    })
    expect(parseSiteSettings({ enabledSites: ['third', 'jobkorea'], siteOrder: ['second', 'unknown', 'third'] }, ['jobkorea', 'second', 'third'])).toEqual({
      enabledSites: ['third', 'jobkorea'],
      siteOrder: ['second', 'third', 'jobkorea'],
    })
  })

  it('falls back to every site in siteOrder when no enabled site remains', () => {
    expect(parseSiteSettings({ enabledSites: [] }, ALL)).toEqual({ enabledSites: ALL, siteOrder: ALL })
    expect(parseSiteSettings({ enabledSites: ['unknown'], siteOrder: ['third', 'second', 'jobkorea'] }, ALL)).toEqual({
      enabledSites: ['third', 'second', 'jobkorea'],
      siteOrder: ['third', 'second', 'jobkorea'],
    })
  })
})

describe('site settings storage', () => {
  it('round-trips enabledSites and siteOrder through a storage area', async () => {
    const data: Record<string, unknown> = {}
    const area = { get: async (key: string) => ({ [key]: data[key] }), set: async (items: Record<string, unknown>) => void Object.assign(data, items) }
    await storeSiteSettings(area, { enabledSites: ['third', 'second'], siteOrder: ['third', 'second', 'jobkorea'] })
    expect(await loadSiteSettings(area, ALL)).toEqual({
      enabledSites: ['third', 'second'],
      siteOrder: ['third', 'second', 'jobkorea'],
    })
  })
})

describe('toggleSite', () => {
  it('turns a site off while another stays on', () => {
    expect(toggleSite({ enabledSites: ALL, siteOrder: ALL }, 'jobkorea', false)).toEqual({
      kind: 'changed',
      settings: { enabledSites: ['second', 'third'], siteOrder: ALL },
    })
  })

  it('refuses to turn off the last enabled site', () => {
    expect(toggleSite({ enabledSites: ['second'], siteOrder: ALL }, 'second', false)).toEqual({ kind: 'last-site' })
  })

  it('turns a site back on in its siteOrder slot without duplicating it', () => {
    expect(toggleSite({ enabledSites: ['third'], siteOrder: ['third', 'jobkorea', 'second'] }, 'jobkorea', true)).toEqual({
      kind: 'changed',
      settings: { enabledSites: ['third', 'jobkorea'], siteOrder: ['third', 'jobkorea', 'second'] },
    })
    expect(toggleSite({ enabledSites: ALL, siteOrder: ALL }, 'second', true).kind).toBe('changed')
  })
})

describe('moveSite', () => {
  it('moves a site up or down and syncs enabledSites order', () => {
    const base = { enabledSites: ['jobkorea', 'third'], siteOrder: ['jobkorea', 'second', 'third'] }
    const movedUp = moveSite(base, 'third', 'up')
    expect(movedUp).toEqual({ enabledSites: ['jobkorea', 'third'], siteOrder: ['jobkorea', 'third', 'second'] })
    expect(moveSite(movedUp, 'third', 'up')).toEqual({
      enabledSites: ['third', 'jobkorea'],
      siteOrder: ['third', 'jobkorea', 'second'],
    })
    expect(moveSite(base, 'jobkorea', 'down')).toEqual({
      enabledSites: ['jobkorea', 'third'],
      siteOrder: ['second', 'jobkorea', 'third'],
    })
  })

  it('returns settings unchanged when already at the top or bottom', () => {
    const base = { enabledSites: ALL, siteOrder: ALL }
    expect(moveSite(base, 'jobkorea', 'up')).toBe(base)
    expect(moveSite(base, 'third', 'down')).toBe(base)
  })
})

describe('selectAdaptersForRun', () => {
  it('returns enabled adapters in siteOrder, or a single explicitly requested adapter', () => {
    const settings = { enabledSites: ['third', 'jobkorea'], siteOrder: ['third', 'second', 'jobkorea'] }
    expect(selectAdaptersForRun(adapters, undefined, settings).map((a) => a.id)).toEqual(['third', 'jobkorea'])
    expect(selectAdaptersForRun(adapters, 'second', settings).map((a) => a.id)).toEqual(['second'])
  })
})

describe('per-site maxItems', () => {
  it('defaults to 2000 and allows overriding per site', () => {
    const base = { enabledSites: ALL, siteOrder: ALL }
    expect(DEFAULT_MAX_ITEMS).toBe(2000)
    expect(defaultSiteMaxItems(first)).toBe(2000)
    expect(siteMaxItems(first, base)).toBe(2000)

    const updated = setSiteMaxItems(base, 'jobkorea', 250)
    expect(siteMaxItems(first, updated)).toBe(250)
    expect(siteMaxItems(second, updated)).toBe(2000)

    expect(parseSiteSettings({ enabledSites: ALL, maxItemsBySite: { jobkorea: 250.4, unknown: 100, second: 0 } }, ALL)).toEqual({
      enabledSites: ALL,
      siteOrder: ALL,
      maxItemsBySite: { jobkorea: 250 },
    })
  })
})

describe('per-site keywords override', () => {
  it('falls back to base keywords when unset and overrides per site when configured', () => {
    const base: SiteSettings = { enabledSites: ALL, siteOrder: ALL }
    expect(siteKeywordsOverride(first, base)).toEqual([])
    expect(siteKeywords(first, ['임베디드', '펌웨어'], base)).toEqual(['임베디드', '펌웨어'])

    const updated = setSiteKeywords(base, 'second', [' 전자 ', '연구원', '전자', ''])
    expect(siteKeywordsOverride(second, updated)).toEqual(['전자', '연구원'])
    expect(siteKeywords(second, ['임베디드', '펌웨어'], updated)).toEqual(['전자', '연구원'])
    expect(siteKeywords(first, ['임베디드', '펌웨어'], updated)).toEqual(['임베디드', '펌웨어'])

    const cleared = setSiteKeywords(updated, 'second', [])
    expect(cleared).toEqual(base)
    expect(siteKeywords(second, ['임베디드', '펌웨어'], cleared)).toEqual(['임베디드', '펌웨어'])
  })

  it('normalizes keywordsBySite in parseSiteSettings and detects real changes', () => {
    const parsed = parseSiteSettings(
      {
        enabledSites: ALL,
        keywordsBySite: { second: [' 전자 ', '연구원', '전자'], third: ['  '], unknown: ['전산'] },
      },
      ALL,
    )
    expect(parsed).toEqual({
      enabledSites: ALL,
      siteOrder: ALL,
      keywordsBySite: { second: ['전자', '연구원'] },
    })

    expect(keywordsBySiteChanged(parsed, { keywordsBySite: { second: ['연구원', ' 전자 '] } })).toBe(false)
    expect(keywordsBySiteChanged(parsed, { keywordsBySite: { second: ['전자'] } })).toBe(true)
    expect(keywordsBySiteChanged(parsed, {})).toBe(true)
  })

  it('keeps a trimmed scoring guide per site and drops it once emptied', () => {
    const plain = parseSiteSettings({ enabledSites: ALL }, ALL)
    const guided = setSiteScoringGuide(plain, 'second', '  비정규직을 원합니다.  ')
    expect(guided.scoringGuideBySite).toEqual({ second: '비정규직을 원합니다.' })
    expect(parseSiteSettings(guided, ALL)).toEqual(guided)
    expect(scoringGuidesChanged(plain, guided)).toBe(true)
    expect(scoringGuidesChanged(guided, setSiteScoringGuide(guided, 'second', '비정규직을 원합니다.'))).toBe(false)
    expect(setSiteScoringGuide(guided, 'second', ' ')).toEqual(plain)
  })

  it('provides README keyword tips only for sites whose search needs them', () => {
    const gojobsTip = siteKeywordTip('gojobs')
    expect(gojobsTip?.title).toContain('나라일터')
    expect(gojobsTip?.steps.length).toBe(4)
    expect(gojobsTip?.exampleKeywords).toContain('정보통신')

    const linkedinTip = siteKeywordTip('linkedin')
    expect(linkedinTip?.title).toContain('링크드인')
    expect(linkedinTip?.exampleKeywords).toContain('Software Engineer')

    expect(siteKeywordTip('alio')?.title).toContain('잡알리오')
    expect(siteKeywordTip('work24')?.title).toContain('고용24')

    expect(siteKeywordTip('jobkorea')).toBeUndefined()
    expect(siteKeywordTip('saramin')).toBeUndefined()
  })
})
