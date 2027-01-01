import { adapters } from '../adapter/registry'
import { defaultSiteMaxItems } from '../engine/siteSettings'

export const SITES_TAB_LABEL = '사이트 설정'

export type SiteInfo =
  | { availability: 'available'; id: string; name: string; homeUrl: string; requiresLogin: boolean; defaultMaxItems: number }
  | { availability: 'link'; id: string; name: string; homeUrl: string; note: string }

// Link-only sites have no adapter, so they are display data only and never reach the worker.
// Cleaneye's robots.txt disallows every path, so the user opens it instead of JobSift collecting from it.
const LINK_ONLY: SiteInfo[] = [
  {
    availability: 'link',
    id: 'cleaneye',
    name: '클린아이',
    homeUrl: 'https://job.cleaneye.go.kr/user/ypRecruitment.do',
    note: '지방공기업과 지방 출자·출연기관의 채용 공고입니다. 자동 접근을 허용하지 않는 사이트라 수집하지 않으니, 링크를 눌러 직접 확인해 주세요.',
  },
]

export const SITE_LIST: SiteInfo[] = [
  ...adapters.map(
    (adapter): SiteInfo => ({
      availability: 'available',
      id: adapter.id,
      name: adapter.name,
      homeUrl: adapter.homeUrl,
      requiresLogin: adapter.requiresLogin,
      defaultMaxItems: defaultSiteMaxItems(adapter),
    }),
  ),
  ...LINK_ONLY,
]

export function orderedSiteList(siteOrder: readonly string[]): SiteInfo[] {
  const byId = new Map<string, SiteInfo>(SITE_LIST.filter((s) => s.availability === 'available').map((s) => [s.id, s]))
  const ordered = siteOrder.map((id) => byId.get(id)).filter((s): s is SiteInfo => s !== undefined)
  const seen = new Set(ordered.map((s) => s.id))
  for (const site of SITE_LIST) {
    if (!seen.has(site.id)) ordered.push(site)
  }
  return ordered
}

export const siteName = (id: string): string => SITE_LIST.find((site) => site.id === id)?.name ?? id
