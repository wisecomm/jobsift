import { describe, expect, it } from 'vitest'
import { NAV_PAGE_WINDOW, clampPage, pageWindow } from '../src/page/Pager'
import { INITIAL_VIEW, PAGE_SIZE, selectPostings, type ListView } from '../src/page/selectPostings'
import type { Career, PostingStatus, StoredPosting } from '../src/shared/types'
import { posting } from './helpers'

function stored(id: string, o: Partial<StoredPosting> = {}): StoredPosting {
  return {
    ...posting({ externalId: id, postedAt: '2026-11-13T10:00:00+09:00' }),
    status: 'new',
    memo: '',
    matchedKeywords: ['전산'],
    score: null,
    scoreReason: null,
    collectedAt: '2026-11-13T00:00:00Z',
    updatedAt: '2026-11-13T00:00:00Z',
    ...o,
  }
}

const view = (o: Partial<ListView> = {}): ListView => ({ ...INITIAL_VIEW, ...o })
const ids = (rows: StoredPosting[]) => rows.map((p) => p.externalId)
const withCareer = (id: string, career: Career) => stored(id, { career })

describe('selectPostings status tabs and counts', () => {
  const all: PostingStatus[] = ['new', 'new', 'saved', 'applied', 'dismissed']
  const data = all.map((status, i) => stored(String(i), { status }))

  it('lists only the chosen tab including active', () => {
    expect(ids(selectPostings(data, view({ status: 'new' })).rows).sort()).toEqual(['0', '1'])
    expect(ids(selectPostings(data, view({ status: 'active' })).rows).sort()).toEqual(['0', '1', '2', '3'])
    expect(ids(selectPostings(data, view({ status: 'saved' })).rows)).toEqual(['2'])
    expect(ids(selectPostings(data, view({ status: 'dismissed' })).rows)).toEqual(['4'])
    expect(selectPostings(data, view({ status: 'all' })).rows).toHaveLength(5)
    expect(selectPostings(data, view({ status: 'active' })).activeCount).toBe(4)
  })

  it('counts every tab whatever tab is open', () => {
    expect(selectPostings(data, view({ status: 'saved' })).counts).toEqual({ new: 2, saved: 1, applied: 1, dismissed: 1, all: 5 })
  })

  it('counts follow the other filters', () => {
    const mixed = [stored('a', { title: '전산 운영' }), stored('b', { title: '회계', status: 'saved', matchedKeywords: ['회계'] })]
    expect(selectPostings(mixed, view({ query: '전산' })).counts).toMatchObject({ new: 1, saved: 0, all: 1 })
  })
})

describe('selectPostings filters', () => {
  const data = [
    withCareer('new', { kind: 'new' }),
    withCareer('both', { kind: 'newOrExperienced', minYears: null }),
    withCareer('any', { kind: 'any' }),
    withCareer('exp', { kind: 'experienced', minYears: 3 }),
    withCareer('unk', { kind: 'unknown' }),
  ]
  const pick = (career: ListView['career']) => ids(selectPostings(data, view({ career })).rows).sort()

  it('maps each career option to its kinds', () => {
    expect(pick('all')).toEqual(['any', 'both', 'exp', 'new', 'unk'])
    expect(pick('newOk')).toEqual(['any', 'both', 'new'])
    expect(pick('experienced')).toEqual(['both', 'exp'])
    expect(pick('any')).toEqual(['any'])
  })

  it('filters by site including alsoOn sources', () => {
    const sites = [
      stored('1'),
      stored('2', { site: 'saramin' }),
      stored('3', { site: 'jobkorea', alsoOn: [{ site: 'saramin', externalId: 's3', url: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=s3' }] }),
    ]
    expect(ids(selectPostings(sites, view({ site: 'saramin' })).rows)).toEqual(['3', '2'])
    expect(ids(selectPostings(sites, view({ site: 'jobkorea' })).rows)).toEqual(['3', '1'])
  })

  it('searches title, company, locations and matched keywords, ignoring case and surrounding space', () => {
    const data2 = [
      stored('1', { title: 'Java 개발', company: '가나다', locations: ['서울>강남구'], matchedKeywords: ['백엔드'] }),
      stored('2', { title: '회계', company: 'JAVA 컴퍼니', locations: ['경기>성남시'], matchedKeywords: ['세무'] }),
      stored('3', { title: '영업', locations: ['대전'], matchedKeywords: ['전자'] }),
    ]
    expect(ids(selectPostings(data2, view({ query: ' java ' })).rows).sort()).toEqual(['1', '2'])
    expect(ids(selectPostings(data2, view({ query: '가나' })).rows)).toEqual(['1'])
    expect(ids(selectPostings(data2, view({ query: '성남' })).rows)).toEqual(['2'])
    expect(ids(selectPostings(data2, view({ query: '전자' })).rows)).toEqual(['3'])
  })

  it('filters by employmentType', () => {
    const emp = [
      stored('1', { employmentTypes: ['regular'] }),
      stored('2', { employmentTypes: ['regular', 'contract'] }),
      stored('3', {}),
    ]
    expect(ids(selectPostings(emp, view({ employmentType: 'contract' })).rows)).toEqual(['2'])
    expect(ids(selectPostings(emp, view({ employmentType: 'all' })).rows)).toEqual(['3', '2', '1'])
  })
})

describe('selectPostings order', () => {
  it('orders by newest collectedAt first, then newest numeric externalId regardless of score or postedAt', () => {
    const data = [
      stored('2', { collectedAt: '2026-11-12T00:00:00Z', score: 95 }),
      stored('10', { collectedAt: '2026-11-13T00:00:00Z', postedAt: '2026-11-01T00:00:00Z', score: 40 }),
      stored('100', { collectedAt: '2026-11-13T00:00:00Z', postedAt: '2026-10-01T00:00:00Z', score: null }),
      stored('20', { collectedAt: '2026-11-13T00:00:00Z', postedAt: '2026-11-12T00:00:00Z', score: 80 }),
      stored('5', { collectedAt: '2026-11-14T00:00:00Z', postedAt: '2026-10-01T00:00:00Z', score: 10 }),
    ]
    expect(ids(selectPostings(data, view()).rows)).toEqual(['5', '100', '20', '10', '2'])
  })
})

describe('selectPostings paging and 5-page navigation', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => stored(String(i), { postedAt: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString() }))

  it('uses 10 items per page and cuts pages at the page size boundary', () => {
    expect(PAGE_SIZE).toBe(10)
    expect(selectPostings(many(PAGE_SIZE), view()).totalPages).toBe(1)
    const eleven = selectPostings(many(PAGE_SIZE + 1), view({ page: 2 }))
    expect(eleven.totalPages).toBe(2)
    expect(eleven.totalItems).toBe(11)
    expect(ids(eleven.rows)).toEqual(['0'])
  })

  it('returns one empty page for no postings', () => {
    expect(selectPostings([], view())).toMatchObject({ rows: [], page: 1, totalPages: 1, totalItems: 0 })
  })

  it('clamps a page that no longer exists after the result shrinks', () => {
    const result = selectPostings(many(12), view({ page: 3 }))
    expect(result.page).toBe(2)
    expect(result.rows).toHaveLength(2)
    expect(selectPostings(many(12), view({ page: 0 })).page).toBe(1)
  })

  it('shows up to 5 consecutive page numbers centered on current page', () => {
    expect(NAV_PAGE_WINDOW).toBe(5)
    expect(pageWindow(1, 1)).toEqual([1])
    expect(pageWindow(2, 3)).toEqual([1, 2, 3])
    expect(pageWindow(1, 12)).toEqual([1, 2, 3, 4, 5])
    expect(pageWindow(4, 12)).toEqual([2, 3, 4, 5, 6])
    expect(pageWindow(12, 12)).toEqual([8, 9, 10, 11, 12])
  })

  it('clamps direct page jump input into [1, totalPages]', () => {
    expect(clampPage('14', 32)).toBe(14)
    expect(clampPage(' 1 ', 32)).toBe(1)
    expect(clampPage('0', 32)).toBe(1)
    expect(clampPage('-5', 32)).toBe(1)
    expect(clampPage('999', 32)).toBe(32)
    expect(clampPage('12.9', 32)).toBe(12)
    expect(clampPage('', 32)).toBe(1)
    expect(clampPage('abc', 32)).toBe(1)
  })
})
