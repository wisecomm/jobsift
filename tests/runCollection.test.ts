import { describe, expect, it } from 'vitest'
import { runCollection } from '../src/engine/runCollection'
import type { DiscardRecord, StoredPosting } from '../src/shared/types'
import { adapter, criteria, fakePage, freshStore, posting, type FakeItem } from './helpers'

const NOW = new Date('2026-11-13T20:00:00+09:00')
const hoursAgo = (h: number, from = NOW) => new Date(from.getTime() - h * 3600_000).toISOString()
const pageUrl = (keyword: string, page = 1) => `${keyword}#${page}`
const pageKey = (url: string) => {
  const { searchParams } = new URL(url)
  return pageUrl(searchParams.get('stext') ?? '', Number(searchParams.get('Page_No')))
}

function site(pages: Record<string, string>, failing: string[] = []) {
  const requested: string[] = []
  return {
    requested,
    deps: (now: Date) => ({
      now,
      aiOn: false,
      sleep: async () => {},
      fetchHtml: async (url: string) => {
        requested.push(pageKey(url))
        if (failing.some((keyword) => url.includes(encodeURIComponent(keyword)))) throw new Error('네트워크 오류')
        const page = pages[pageKey(url)]
        if (page === undefined) throw new Error(`unexpected request ${url}`)
        return page
      },
    }),
  }
}

const mixedItems: FakeItem[] = [
  { id: '1', createdAt: hoursAgo(1) },
  { id: '2', createdAt: hoursAgo(2), title: '회계 담당', tags: ',총무,' },
  { id: '3', createdAt: hoursAgo(3), areas: ['B010'] },
  { id: '4', createdAt: hoursAgo(4), deadline: '2026-11-01T00:00:00+09:00' },
  { id: '5', createdAt: hoursAgo(5), careerType: '2' },
]
const rules = criteria({ locations: ['서울'], career: 'new' })

const stored = (id: string, overrides: Partial<StoredPosting> = {}): StoredPosting => ({
  ...posting({ externalId: id }),
  status: 'new',
  memo: '',
  matchedKeywords: ['전산'],
  score: null,
  scoreReason: null,
  collectedAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  ...overrides,
})

describe('runCollection', () => {
  it('saves passes, discards rejects, and counts every outcome', async () => {
    const store = await freshStore()
    const s = site({ [pageUrl('전산')]: fakePage(mixedItems, 1) })
    const summary = await runCollection(adapter, rules, store, s.deps(NOW))

    expect(summary).toMatchObject({
      scanned: 5,
      saved: 1,
      discarded: 4,
      discardedByGate: { expired: 1, keywordMismatch: 1, location: 1, career: 1 },
      expiredMarked: 0,
      stopReasons: { 전산: 'exhausted' },
    })
    const kept = await store.listPostings('jobkorea')
    expect(kept.map((p) => [p.externalId, p.status, p.matchedKeywords])).toEqual([['1', 'new', ['전산']]])
    expect((await store.listDiscards('jobkorea')).map((d) => d.externalId).sort()).toEqual(['2', '3', '4', '5'])
    expect(await store.getCollectState('jobkorea', '전산')).toMatchObject({ lastCollectedAt: NOW.toISOString() })
  })

  it('a second run with the same pages fetches one page and changes nothing', async () => {
    const store = await freshStore()
    const s = site({
      [pageUrl('전산')]: fakePage(mixedItems, 2),
      [pageUrl('전산', 2)]: fakePage([{ id: '8', createdAt: hoursAgo(24 * 10) }], 2),
    })
    await runCollection(adapter, rules, store, s.deps(NOW))
    expect(s.requested).toHaveLength(2)
    const before = { postings: await store.listPostings('jobkorea'), discards: await store.listDiscards('jobkorea') }
    s.requested.length = 0

    const later = new Date(NOW.getTime() + 3600_000)
    const summary = await runCollection(adapter, rules, store, s.deps(later))

    expect(s.requested).toEqual([pageUrl('전산')])
    expect(summary).toMatchObject({ scanned: 0, saved: 0, discarded: 0, expiredMarked: 0 })
    expect(await store.listPostings('jobkorea')).toEqual(before.postings)
    // The expired posting's discard is pruned because its deadline has passed; the rest stay.
    expect(await store.listDiscards('jobkorea')).toEqual(before.discards.filter((d) => d.externalId !== '4'))
  })

  it('scans past known postings for a keyword with no collect state, as after a criteria change', async () => {
    const store = await freshStore()
    await store.putPosting(stored('1'))
    const s = site({
      [pageUrl('전산')]: fakePage([{ id: '1', createdAt: hoursAgo(1) }, { id: '2', createdAt: hoursAgo(2) }], 2),
      [pageUrl('전산', 2)]: fakePage([{ id: '3', createdAt: hoursAgo(3) }], 2),
    })
    const summary = await runCollection(adapter, criteria(), store, s.deps(NOW))
    expect(s.requested).toEqual([pageUrl('전산'), pageUrl('전산', 2)])
    expect(summary.saved).toBe(2)
    s.requested.length = 0
    await runCollection(adapter, criteria(), store, s.deps(new Date(NOW.getTime() + 3600_000)))
    expect(s.requested).toEqual([pageUrl('전산')])
  })

  it('keeps a user-set status and memo when the posting is collected again', async () => {
    const store = await freshStore()
    await store.putPosting(stored('1', { status: 'applied', memo: '지원 완료' }))
    const s = site({ [pageUrl('전산')]: fakePage([{ id: '1', createdAt: hoursAgo(1) }, { id: '7', createdAt: hoursAgo(2) }], 1) })

    const summary = await runCollection(adapter, criteria(), store, s.deps(NOW))

    expect(summary.saved).toBe(1)
    expect(await store.getPosting({ site: 'jobkorea', externalId: '1' })).toMatchObject({ status: 'applied', memo: '지원 완료' })
  })

  it('leaves lastCollectedAt unset for a keyword whose fetch failed, and withholds its postings', async () => {
    const store = await freshStore()
    const s = site(
      {
        [pageUrl('전산')]: fakePage([{ id: '1', createdAt: hoursAgo(1) }], 1),
        [pageUrl('회계')]: fakePage([{ id: '2', createdAt: hoursAgo(1), title: '회계 담당' }], 1),
      },
      ['회계'],
    )
    const summary = await runCollection(adapter, criteria({ keywords: ['전산', '회계'] }), store, s.deps(NOW))

    expect(summary.stopReasons).toEqual({ 전산: 'exhausted', 회계: 'error' })
    expect(summary.errors).toEqual({ 회계: '네트워크 오류' })
    expect(await store.getCollectState('jobkorea', '전산')).toBeDefined()
    expect(await store.getCollectState('jobkorea', '회계')).toBeUndefined()
    expect((await store.listPostings('jobkorea')).map((p) => p.externalId)).toEqual(['1'])
  })

  it('uses each keyword\'s own lastCollectedAt as its cutoff', async () => {
    const store = await freshStore()
    await store.putCollectState({ site: 'jobkorea', keyword: '전산', lastCollectedAt: hoursAgo(2) })
    const s = site({
      [pageUrl('전산')]: fakePage([{ id: '1', createdAt: hoursAgo(1) }, { id: '2', createdAt: hoursAgo(3) }], 9),
      [pageUrl('회계')]: fakePage(
        [{ id: '3', createdAt: hoursAgo(1), title: '회계' }, { id: '4', createdAt: hoursAgo(24 * 5), title: '회계' }],
        1,
      ),
    })
    const summary = await runCollection(adapter, criteria({ keywords: ['전산', '회계'] }), store, s.deps(NOW))
    expect(summary.stopReasons).toEqual({ 전산: 'cutoff', 회계: 'exhausted' })
    expect((await store.listPostings('jobkorea')).map((p) => p.externalId).sort()).toEqual(['1', '3', '4'])
  })

  it('moves expired new postings to dismissed, keeps saved/applied, and prunes dismissed older than 7 days', async () => {
    const store = await freshStore()
    const past = '2026-11-10T00:00:00+09:00'
    const recentUpdated = new Date(NOW.getTime() - 3 * 86_400_000).toISOString()
    const oldUpdated = new Date(NOW.getTime() - 8 * 86_400_000).toISOString()
    await store.putPosting(stored('1', { deadline: past }))
    await store.putPosting(stored('2', { deadline: past, status: 'saved' }))
    await store.putPosting(stored('3', { deadline: past, status: 'applied' }))
    await store.putPosting(stored('4', { deadline: past, status: 'dismissed', updatedAt: recentUpdated }))
    await store.putPosting(stored('5', { deadline: null }))
    await store.putPosting(stored('6', { deadline: past, status: 'dismissed', updatedAt: oldUpdated }))
    const s = site({ [pageUrl('전산')]: fakePage([], 1) })

    const summary = await runCollection(adapter, criteria(), store, s.deps(NOW))

    expect(summary.expiredMarked).toBe(1)
    const statuses = Object.fromEntries((await store.listPostings('jobkorea')).map((p) => [p.externalId, p.status]))
    expect(statuses).toEqual({ 1: 'dismissed', 2: 'saved', 3: 'applied', 4: 'dismissed', 5: 'new' })
  })

  it('prunes discards past their deadline and deadline-less ones older than 60 days', async () => {
    const store = await freshStore()
    const record = (id: string, deadline: string | null, discardedAt: string): DiscardRecord => ({
      site: 'jobkorea',
      externalId: id,
      reason: { gate: 'location' },
      discardedAt,
      deadline,
    })
    await store.putDiscard(record('past', '2026-11-10T00:00:00+09:00', '2026-11-01T00:00:00Z'))
    await store.putDiscard(record('future', '2026-12-01T00:00:00+09:00', '2026-06-01T00:00:00Z'))
    await store.putDiscard(record('old', null, '2026-09-01T00:00:00Z'))
    await store.putDiscard(record('recent', null, '2026-11-01T00:00:00Z'))
    const s = site({ [pageUrl('전산')]: fakePage([], 1) })

    await runCollection(adapter, criteria(), store, s.deps(NOW))

    expect((await store.listDiscards('jobkorea')).map((d) => d.externalId).sort()).toEqual(['future', 'recent'])
  })
})

describe('runCollection with AI on', () => {
  const posts = (ids: number[]): FakeItem[] =>
    ids.map((n) => ({ id: String(n), createdAt: hoursAgo(n), title: n % 2 === 0 ? `공고 ${n}` : `전산 공고 ${n}` }))
  const aiDeps = (s: ReturnType<typeof site>, now = NOW) => ({ ...s.deps(now), aiOn: true })

  it('turns the keyword gate off and queues passes without storing or scoring them', async () => {
    const store = await freshStore()
    const s = site({ [pageUrl('전산')]: fakePage(posts([1, 2, 3, 4, 5, 6, 7, 8]), 1) })

    const summary = await runCollection(adapter, criteria({ locations: ['서울'] }), store, aiDeps(s))

    expect(summary).toMatchObject({ scanned: 8, saved: 0, queued: 8, discarded: 0, aiOn: true })
    expect(await store.listPostings('jobkorea')).toEqual([])
    expect(await store.listPending('jobkorea')).toHaveLength(8)
  })

  it('still applies the non-keyword rules before queueing', async () => {
    const store = await freshStore()
    const s = site({ [pageUrl('전산')]: fakePage(mixedItems, 1) })
    const summary = await runCollection(adapter, rules, store, aiDeps(s))
    expect(summary.discardedByGate).toMatchObject({ keywordMismatch: 0, location: 1, career: 1, expired: 1 })
    expect(summary.queued).toBe(2)
  })

  it('does not fetch or evaluate a queued posting twice', async () => {
    const store = await freshStore()
    const s = site({ [pageUrl('전산')]: fakePage(posts([10]), 1) })
    await runCollection(adapter, criteria(), store, aiDeps(s))
    const again = await runCollection(adapter, criteria(), store, aiDeps(s, new Date(NOW.getTime() + 60_000)))
    expect(again.scanned).toBe(0)
    expect(await store.listPending('jobkorea')).toHaveLength(1)
  })

  it('rules-only mode queues nothing', async () => {
    const store = await freshStore()
    const s = site({ [pageUrl('전산')]: fakePage(mixedItems, 1) })
    const summary = await runCollection(adapter, rules, store, s.deps(NOW))
    expect(summary).toMatchObject({ aiOn: false, queued: 0, saved: 1 })
    expect(await store.listPending('jobkorea')).toEqual([])
  })

  it('continues collecting past maxItems on subsequent continueFromCap passes until exhausted', async () => {
    const store = await freshStore()
    const all25: FakeItem[] = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1), createdAt: hoursAgo(i + 1) }))
    const s = site({
      [pageUrl('전산', 1)]: fakePage(all25.slice(0, 20), 2),
      [pageUrl('전산', 2)]: fakePage(all25.slice(20, 25), 2),
    })

    const first = await runCollection(adapter, criteria(), store, { ...s.deps(NOW), maxItems: 10 })
    expect(first.scanned).toBe(10)
    expect(first.stopReasons).toEqual({ 전산: 'page-cap' })
    const expectedSevenDayCutoff = new Date(NOW.getTime() - 7 * 86_400_000).toISOString()
    expect((await store.getCollectState('jobkorea', '전산'))?.resume).toEqual({ nextPage: 1, cutoff: expectedSevenDayCutoff })

    const second = await runCollection(adapter, criteria(), store, {
      ...s.deps(new Date(NOW.getTime() + 60_000)),
      maxItems: 10,
      keywords: ['전산'],
      continueFromCap: true,
    })
    expect(second.scanned).toBe(10)
    expect(second.stopReasons).toEqual({ 전산: 'page-cap' })
    expect((await store.getCollectState('jobkorea', '전산'))?.resume).toEqual({ nextPage: 2, cutoff: expectedSevenDayCutoff })

    const third = await runCollection(adapter, criteria(), store, {
      ...s.deps(new Date(NOW.getTime() + 120_000)),
      maxItems: 10,
      keywords: ['전산'],
      continueFromCap: true,
    })
    expect(third.scanned).toBe(5)
    expect(third.stopReasons).toEqual({ 전산: 'exhausted' })
    expect((await store.getCollectState('jobkorea', '전산'))?.resume).toBeUndefined()
    expect(await store.listPostings('jobkorea')).toHaveLength(25)
  })

  it('caps initial collection to 7 days and counts only unexpired postings toward maxItems', async () => {
    const store = await freshStore()
    const pastDeadline = '2026-11-10T00:00:00+09:00'
    const openDeadline = '2026-12-01T00:00:00+09:00'
    const s = site({
      [pageUrl('전산', 1)]: fakePage(
        [
          { id: '1', createdAt: hoursAgo(1), deadline: pastDeadline },
          { id: '2', createdAt: hoursAgo(2), deadline: pastDeadline },
          { id: '3', createdAt: hoursAgo(3), deadline: openDeadline },
          { id: '4', createdAt: hoursAgo(24 * 8), deadline: openDeadline },
        ],
        3,
      ),
    })

    const summary = await runCollection(adapter, criteria(), store, { ...s.deps(NOW), maxItems: 2 })
    expect(summary.stopReasons).toEqual({ 전산: 'cutoff' })
    expect(summary.saved).toBe(1)
    expect(summary.discardedByGate.expired).toBe(2)
    expect((await store.getCollectState('jobkorea', '전산'))?.resume).toBeUndefined()
  })

  it('reaches further back on the first collection of a site with a longer lookback', async () => {
    const pages = { [pageUrl('전산', 1)]: fakePage([{ id: 'old', createdAt: hoursAgo(24 * 20) }, { id: 'older', createdAt: hoursAgo(24 * 40) }], 1) }

    expect((await runCollection(adapter, criteria(), await freshStore(), site(pages).deps(NOW))).saved).toBe(0)
    const store = await freshStore()
    await runCollection({ ...adapter, initialLookbackDays: 30 }, criteria(), store, site(pages).deps(NOW))
    expect((await store.listPostings()).map((p) => p.externalId)).toEqual(['old'])
  })

  it('rescans past the postings an aborted run saved, so the pages it never reached are not lost', async () => {
    const store = await freshStore()
    const earlier = new Date(NOW.getTime() - 72 * 3600_000)
    await runCollection(adapter, criteria(), store, site({ [pageUrl('전산', 1)]: fakePage([], 1) }).deps(earlier))

    const p1 = fakePage([{ id: 'a', createdAt: hoursAgo(1) }, { id: 'b', createdAt: hoursAgo(2) }], 2)
    const p2 = fakePage([{ id: 'c', createdAt: hoursAgo(10) }, { id: 'd', createdAt: hoursAgo(11) }], 2)
    const ac = new AbortController()
    const aborted = site({ [pageUrl('전산', 1)]: p1, [pageUrl('전산', 2)]: p2 })
    await runCollection(adapter, criteria(), store, {
      ...aborted.deps(NOW),
      signal: ac.signal,
      fetchHtml: async (url) => {
        if (url.includes('Page_No=2')) {
          ac.abort()
          throw new Error('수집이 중단되었습니다.')
        }
        return p1
      },
    })
    expect((await store.listPostings()).map((p) => p.externalId).sort()).toEqual(['a', 'b'])

    const later = new Date(NOW.getTime() + 60_000)
    const summary = await runCollection(adapter, criteria(), store, aborted.deps(later))
    expect(summary.stopReasons).toEqual({ 전산: 'exhausted' })
    expect((await store.listPostings()).map((p) => p.externalId).sort()).toEqual(['a', 'b', 'c', 'd'])

    // A completed run clears the mark, so the run after it stops at known postings again.
    expect((await store.getCollectState('jobkorea', '전산'))?.interrupted).toBeUndefined()
  })
})
