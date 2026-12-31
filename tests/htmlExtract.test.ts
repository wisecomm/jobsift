import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getAdapter } from '../src/adapter/registry'
import { evaluate } from '../src/engine/evaluate'
import { extractPage } from '../src/engine/extractPostings'
import { inferRegionFromCompany, normalizeKoreanAddress, parseCareerText, parseDeadlineDate, parsePostedAtDate } from '../src/engine/htmlExtract'
import { criteria, posting } from './helpers'

const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8')

describe('HTML field parsers', () => {
  it('parses YY/MM/DD and YYYY-MM-DD postedAt dates in KST', () => {
    expect(parsePostedAtDate('등록일 26/11/13')).toBe('2026-11-13T00:00:00+09:00')
    expect(parsePostedAtDate('수정일 26/11/13')).toBe('2026-11-13T00:00:00+09:00')
    expect(parsePostedAtDate('2026-11-13')).toBe('2026-11-13T00:00:00+09:00')
    expect(parsePostedAtDate('2026-02-30')).toBeNull()
    expect(parsePostedAtDate('날짜없음')).toBeNull()
  })

  it('parses deadlines including Dec-to-Jan year rollover and non-date labels', () => {
    expect(parseDeadlineDate('~ 11/28(토)', '2026-11-13T00:00:00+09:00')).toBe('2026-11-28T23:59:59+09:00')
    expect(parseDeadlineDate('~ 01/05(화)', '2026-12-28T00:00:00+09:00')).toBe('2027-01-05T23:59:59+09:00')
    expect(parseDeadlineDate('2026-11-25', '2026-11-13T00:00:00+09:00')).toBe('2026-11-25T23:59:59+09:00')
    expect(parseDeadlineDate('채용시', '2026-11-13T00:00:00+09:00')).toBeNull()
    expect(parseDeadlineDate('상시채용', '2026-11-13T00:00:00+09:00')).toBeNull()
    expect(parseDeadlineDate('진행예정', '2026-11-13T00:00:00+09:00')).toBeNull()
  })

  it('parses Korean career text variants', () => {
    expect(parseCareerText('경력1년↑')).toEqual({ kind: 'experienced', minYears: 1 })
    expect(parseCareerText('경력무관')).toEqual({ kind: 'any' })
    expect(parseCareerText('신입·경력')).toEqual({ kind: 'newOrExperienced', minYears: null })
    expect(parseCareerText('신입 · 경력3년↑')).toEqual({ kind: 'newOrExperienced', minYears: 3 })
    expect(parseCareerText('신입')).toEqual({ kind: 'new' })
    expect(parseCareerText('')).toEqual({ kind: 'unknown' })
  })

  it('infers canonical region from agency name prefix', () => {
    expect(inferRegionFromCompany('서울특별시 강동구')).toEqual(['서울'])
    expect(inferRegionFromCompany('강원대학교')).toEqual(['강원'])
    expect(inferRegionFromCompany('충청북도 청주시')).toEqual(['충북'])
    expect(inferRegionFromCompany('제주특별자치도')).toEqual(['제주'])
    expect(inferRegionFromCompany('병무청')).toEqual([])
  })
})

describe('extractPage for saramin fixture', () => {
  const saramin = getAdapter('saramin')!

  it('extracts 40 postings, 11 modifiedIds, careers, locations, tags, and totalPages', () => {
    const page = extractPage(saramin, fixture('saramin-search-p1.html'))

    expect(page.postings).toHaveLength(40)
    expect(page.totalPages).toBe(252)
    expect(page.modifiedIds?.size).toBe(11)
    expect(page.postings[0]).toEqual({
      site: 'saramin',
      externalId: '55570661',
      title: '[글로벌 향수·코스메틱 3PL] 브랜드 물류 운영담당자',
      company: '업사이드',
      locations: ['경기>김포시'],
      career: { kind: 'experienced', minYears: 1 },
      jobTags: ['물류관리', '재고관리', '물류업'],
      postedAt: '2026-11-13T00:00:00+09:00',
      deadline: '2026-11-28T23:59:59+09:00',
      employmentTypes: ['regular'],
      url: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55570661',
    })
    expect(page.postings.filter((p) => p.deadline === null)).toHaveLength(5)
    expect(page.postings.some((p) => p.career.kind === 'new')).toBe(true)
    expect(page.postings.some((p) => p.career.kind === 'newOrExperienced')).toBe(true)
    expect(page.postings.some((p) => p.career.kind === 'any')).toBe(true)
  })

  it('returns empty postings when .info_no_result is shown alongside popular .item_recruit cards', () => {
    const html = `
      <div class="info_no_result">검색 결과가 없습니다.</div>
      <div class="not_found"><div class="section_search">
        <div class="item_recruit" value="999"><div class="job_tit"><a>인기 공고</a></div><div class="corp_name">회사</div><div class="job_day">등록일 26/11/13</div></div>
      </div></div>
    `
    const page = extractPage(saramin, html)
    expect(page.postings).toEqual([])
  })

  it('throws on unexpected HTML missing the ready container', () => {
    expect(() => extractPage(saramin, '<html><body>blocked</body></html>')).toThrow(/saramin/)
  })
})

describe('extractPage for gojobs fixtures', () => {
  const gojobs = getAdapter('gojobs')!

  it('extracts gojobs-list-p1 with inferred regions and totalPages', () => {
    const page = extractPage(gojobs, fixture('gojobs-list-p1.html'))

    expect(page.postings).toHaveLength(10)
    expect(page.totalPages).toBe(20078)
    expect(page.postings[0]).toEqual({
      site: 'gojobs',
      externalId: '308586',
      title: '서울특별시 강동구 시간선택제임기제공무원 라급 채용 공고 (상담전문요원)',
      company: '서울특별시 강동구',
      locations: ['서울'],
      career: { kind: 'unknown' },
      jobTags: [],
      postedAt: '2026-11-13T00:00:00+09:00',
      deadline: '2026-11-25T23:59:59+09:00',
      employmentTypes: ['contract'],
      url: 'https://www.gojobs.go.kr/apmView.do?menuNo=401&mngrMenuYn=N&selMenuNo=400&upperMenuNo=&empmnsn=308586',
    })
  })

  it('extracts gojobs-search-p2 with central agencies ([]) and regional universities ([강원])', () => {
    const page = extractPage(gojobs, fixture('gojobs-search-p2.html'))

    expect(page.postings).toHaveLength(10)
    expect(page.totalPages).toBe(147)
    expect(page.postings[0]).toMatchObject({
      externalId: '306552',
      company: '병무청',
      locations: [],
      postedAt: '2026-10-23T00:00:00+09:00',
      deadline: '2026-11-03T23:59:59+09:00',
    })
    expect(page.postings[1]).toMatchObject({
      externalId: '306518',
      company: '강원대학교',
      locations: ['강원'],
    })
  })

  it('returns empty postings for td.emptyRow and throws when #apmTbl is missing', () => {
    const emptyHtml = '<table id="apmTbl"><tbody><tr><td class="emptyRow">자료가 없습니다.</td></tr></tbody></table>'
    expect(extractPage(gojobs, emptyHtml).postings).toEqual([])
    expect(() => extractPage(gojobs, '<html><body>error</body></html>')).toThrow(/gojobs/)
  })
})

describe('normalizeKoreanAddress', () => {
  it('shortens the province and keeps the city, county, or district', () => {
    expect(normalizeKoreanAddress('충청북도 청주시 흥덕구 오송읍')).toEqual(['충북>청주시 흥덕구'])
    expect(normalizeKoreanAddress('경기도 광주시 오포로')).toEqual(['경기>광주시'])
    expect(normalizeKoreanAddress('세종특별자치시 한누리대로')).toEqual(['세종'])
    expect(normalizeKoreanAddress('경남')).toEqual(['경남'])
  })

  it('lists both former regions for 전남광주통합특별시', () => {
    expect(normalizeKoreanAddress('전남광주통합특별시 무안군 삼일로')).toEqual(['전남>무안군', '광주'])
    expect(normalizeKoreanAddress('전남광주통합특별시 서구 상무대로')).toEqual(['광주>서구', '전남'])
  })

  it('passes the preferred-region filter under the short region names', () => {
    const passes = (address: string, preferred: string) =>
      evaluate(posting({ locations: normalizeKoreanAddress(address) }), criteria({ locations: [preferred] }), new Date('2026-11-14T00:00:00+09:00')).kind === 'pass'
    expect(passes('충청북도 청주시 흥덕구', '충북')).toBe(true)
    expect(passes('전남광주통합특별시 무안군', '광주')).toBe(true)
    expect(passes('전남광주통합특별시 무안군', '전남')).toBe(true)
    expect(passes('충청북도 청주시 흥덕구', '서울')).toBe(false)
  })

  it('treats a nationwide or missing place as unknown and keeps a place abroad', () => {
    expect(normalizeKoreanAddress('전국')).toEqual([])
    expect(normalizeKoreanAddress('')).toEqual([])
    expect(normalizeKoreanAddress('해외')).toEqual(['해외'])
  })
})

describe('extractPage for alio fixtures', () => {
  const alio = getAdapter('alio')!

  it('extracts every row with its title, region, and employment type', () => {
    const page = extractPage(alio, fixture('alio-search-p2.html'))

    expect(page.postings).toHaveLength(10)
    expect(page.postings[1]).toEqual({
      site: 'alio',
      externalId: '308110',
      title: '2026년 12월 기간제근로자 모집공고(간호직, 보건직, 사무직, 약무직, 기능직)',
      company: '국민건강보험공단 일산병원',
      locations: ['경기'],
      career: { kind: 'unknown' },
      jobTags: [],
      postedAt: '2026-12-21T00:00:00+09:00',
      deadline: '2027-01-04T23:59:59+09:00',
      employmentTypes: ['contract'],
      url: 'https://job.alio.go.kr/recruitview.do?idx=308110',
    })
  })

  it('keeps an abbreviated region or employment type as unknown', () => {
    const { postings } = extractPage(alio, fixture('alio-search-p2.html'))
    expect(postings.find((p) => p.externalId === '308231')).toMatchObject({ locations: [], employmentTypes: ['contract'] })
    expect(postings.find((p) => p.externalId === '308156')).toMatchObject({ locations: ['서울'], employmentTypes: [] })
  })

  it('returns no postings for the empty-result row and throws when the list is missing', () => {
    expect(extractPage(alio, fixture('alio-search-empty.html')).postings).toEqual([])
    expect(() => extractPage(alio, '<html><body>error</body></html>')).toThrow(/alio/)
  })
})

describe('extractPage for work24 fixtures', () => {
  const work24 = getAdapter('work24')!

  it('extracts every row with its region, career, dates, and a complete detail link', () => {
    const page = extractPage(work24, fixture('work24-search-p1.html'))

    expect(page.postings).toHaveLength(10)
    expect(page.totalPages).toBe(3)
    expect(page.postings[0]).toEqual({
      site: 'work24',
      externalId: 'K180032612310012',
      title: '사무행정/전산입력/사무보조 직원 모집',
      company: '케이디피 주식회사',
      locations: ['경기>화성시 만세구'],
      career: { kind: 'any' },
      jobTags: [],
      postedAt: '2026-12-31T00:00:00+09:00',
      deadline: '2027-02-27T23:59:59+09:00',
      employmentTypes: [],
      url: 'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180032612310012&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet',
    })
    expect(page.postings.find((p) => p.externalId === 'K120252612290011')?.career).toEqual({ kind: 'experienced', minYears: 1 })
  })

  it('returns no postings for an empty result and throws when the list is missing', () => {
    expect(extractPage(work24, fixture('work24-search-empty.html')).postings).toEqual([])
    expect(() => extractPage(work24, '<html><body>error</body></html>')).toThrow(/work24/)
  })
})
