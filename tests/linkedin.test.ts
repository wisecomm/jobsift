import { describe, expect, it } from 'vitest'
import { getAdapter } from '../src/adapter/registry'
import { extractPage } from '../src/engine/extractPostings'
import { normalizeLinkedinLocation } from '../src/engine/htmlExtract'

const SAMPLE_HTML = `<!DOCTYPE html>
<li>
  <div class="base-card base-search-card job-search-card" data-entity-urn="urn:li:jobPosting:4493991399">
    <div class="base-search-card__info">
      <h3 class="base-search-card__title">  Backend Software Engineer (계약직)  </h3>
      <h4 class="base-search-card__subtitle">
        <a class="hidden-nested-link" href="https://www.linkedin.com/company/lvis"> LVIS </a>
      </h4>
      <div class="base-search-card__metadata">
        <span class="job-search-card__location"> 서울, 대한민국 </span>
        <time class="job-search-card__listdate" datetime="2026-11-24">1주 전</time>
      </div>
    </div>
  </div>
</li>
<li>
  <div class="base-card base-search-card job-search-card" data-entity-urn="urn:li:jobPosting:4496095927">
    <div class="base-search-card__info">
      <h3 class="base-search-card__title">Platform Engineer</h3>
      <h4 class="base-search-card__subtitle">Example Corp</h4>
      <div class="base-search-card__metadata">
        <span class="job-search-card__location">Gangnam-gu, Seoul, South Korea</span>
        <time class="job-search-card__listdate--new" datetime="2026-12-01">2일 전</time>
      </div>
    </div>
  </div>
</li>`

describe('LinkedIn adapter extraction', () => {
  const linkedin = getAdapter('linkedin')!

  it('normalizes Korean and English LinkedIn locations into canonical regions', () => {
    expect(normalizeLinkedinLocation('서울, 대한민국')).toEqual(['서울'])
    expect(normalizeLinkedinLocation('강남구')).toEqual(['서울>강남구'])
    expect(normalizeLinkedinLocation('경기도, 대한민국')).toEqual(['경기'])
    expect(normalizeLinkedinLocation('부산 지역')).toEqual(['부산'])
    expect(normalizeLinkedinLocation('Seoul, South Korea')).toEqual(['서울'])
    expect(normalizeLinkedinLocation('Seongnam, Gyeonggi, South Korea')).toEqual(['경기>Seongnam'])
    expect(normalizeLinkedinLocation('South Korea')).toEqual([])
    expect(normalizeLinkedinLocation('대한민국')).toEqual([])
  })

  it('extracts postings from LinkedIn guest HTML cards', () => {
    const page = extractPage(linkedin, SAMPLE_HTML)
    expect(page.totalPages).toBeNull()
    expect(page.postings).toEqual([
      {
        site: 'linkedin',
        externalId: '4493991399',
        title: 'Backend Software Engineer (계약직)',
        company: 'LVIS',
        locations: ['서울'],
        career: { kind: 'unknown' },
        employmentTypes: ['contract'],
        jobTags: [],
        postedAt: '2026-11-24T00:00:00+09:00',
        deadline: null,
        url: 'https://www.linkedin.com/jobs/view/4493991399',
      },
      {
        site: 'linkedin',
        externalId: '4496095927',
        title: 'Platform Engineer',
        company: 'Example Corp',
        locations: ['서울>Gangnam-gu'],
        career: { kind: 'unknown' },
        employmentTypes: [],
        jobTags: [],
        postedAt: '2026-12-01T00:00:00+09:00',
        deadline: null,
        url: 'https://www.linkedin.com/jobs/view/4496095927',
      },
    ])
  })

  it('returns empty postings for LinkedIn end-of-results fragments and throws on unexpected HTML', () => {
    expect(extractPage(linkedin, '<!DOCTYPE html>\n\n<!---->').postings).toEqual([])
    expect(() => extractPage(linkedin, '<html><body><form>sign in</form></body></html>')).toThrow(/목록 영역/)
  })
})
