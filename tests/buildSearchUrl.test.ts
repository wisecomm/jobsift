import { describe, expect, it } from 'vitest'
import { getAdapter } from '../src/adapter/registry'
import { buildSearchUrl } from '../src/engine/buildSearchUrl'
import { adapter, criteria } from './helpers'

describe('buildSearchUrl', () => {
  it('percent-encodes a Korean keyword and fills the page number', () => {
    const url = new URL(buildSearchUrl(adapter, criteria(), '전산 관리', 3))
    expect(url.searchParams.get('stext')).toBe('전산 관리')
    expect(url.searchParams.get('Page_No')).toBe('3')
    expect(url.searchParams.get('ord')).toBe('RegDtDesc')
    expect(buildSearchUrl(adapter, criteria(), '전산', 1)).toContain('stext=%EC%A0%84%EC%82%B0')
  })

  it('maps the career criterion to the site code and omits it for any', () => {
    expect(buildSearchUrl(adapter, criteria({ career: 'new' }), '전산', 1)).toContain('careerType=1,4')
    expect(buildSearchUrl(adapter, criteria({ career: 'experienced' }), '전산', 1)).toContain('careerType=2,4')
    expect(buildSearchUrl(adapter, criteria({ career: 'any' }), '전산', 1)).not.toContain('careerType')
  })

  it('builds saramin search URLs with dual career parameters', () => {
    const saramin = getAdapter('saramin')!
    const urlNew = new URL(buildSearchUrl(saramin, criteria({ career: 'new' }), '전산', 2))
    expect(urlNew.searchParams.get('searchword')).toBe('전산')
    expect(urlNew.searchParams.get('recruitPage')).toBe('2')
    expect(urlNew.searchParams.get('exp_cd')).toBe('1')
    expect(urlNew.searchParams.get('exp_none')).toBe('y')

    const urlAny = new URL(buildSearchUrl(saramin, criteria({ career: 'any' }), '전산', 1))
    expect(urlAny.searchParams.has('exp_cd')).toBe(false)
    expect(urlAny.searchParams.has('exp_none')).toBe(false)
  })

  it('builds gojobs search URLs with searchKeyword and pageIndex', () => {
    const gojobs = getAdapter('gojobs')!
    const url = new URL(buildSearchUrl(gojobs, criteria(), '전산', 3))
    expect(url.searchParams.get('searchKeyword')).toBe('전산')
    expect(url.searchParams.get('pageIndex')).toBe('3')
  })

  it('asks alio for open postings and work24 for its own postings, both by title', () => {
    const alio = new URL(buildSearchUrl(getAdapter('alio')!, criteria(), '전산', 2))
    expect(Object.fromEntries(alio.searchParams)).toMatchObject({ keyword: '전산', search_type: 'title', ing: '2', pageNo: '2' })

    const work24 = new URL(buildSearchUrl(getAdapter('work24')!, criteria(), '전산', 2))
    expect(Object.fromEntries(work24.searchParams)).toMatchObject({ srcKeyword: '전산', keywordWantedTitle: 'Y', siteClcd: 'WORK', pageIndex: '2' })
  })

  it('builds linkedin search URLs with zero-based offset pagination and career filter', () => {
    const linkedin = getAdapter('linkedin')!
    const page0 = new URL(buildSearchUrl(linkedin, criteria({ career: 'any' }), '개발', 0))
    expect(page0.searchParams.get('keywords')).toBe('개발')
    expect(page0.searchParams.get('f_TPR')).toBe('r604800')
    expect(page0.searchParams.get('start')).toBe('0')
    expect(page0.searchParams.has('f_E')).toBe(false)

    const page2Exp = new URL(buildSearchUrl(linkedin, criteria({ career: 'experienced' }), '개발', 2))
    expect(page2Exp.searchParams.get('start')).toBe('20')
    expect(page2Exp.searchParams.get('f_E')).toBe('3,4,5,6')

    const page1New = new URL(buildSearchUrl(linkedin, criteria({ career: 'new' }), '개발', 1))
    expect(page1New.searchParams.get('start')).toBe('10')
    expect(page1New.searchParams.get('f_E')).toBe('1,2')
  })
})
