import { describe, expect, it } from 'vitest'
import { adapters } from '../src/adapter/registry'
import { orderedSiteList } from '../src/page/sites'

describe('orderedSiteList', () => {
  it('lists the link-only Cleaneye after every collectable site, even if a saved order names it', () => {
    const ids = adapters.map((a) => a.id)
    const list = orderedSiteList(['cleaneye', ...ids])

    expect(list.map((site) => site.id)).toEqual([...ids, 'cleaneye'])
    expect(list.at(-1)).toMatchObject({ availability: 'link', homeUrl: 'https://job.cleaneye.go.kr/user/ypRecruitment.do' })
    expect(ids).not.toContain('cleaneye')
  })
})
