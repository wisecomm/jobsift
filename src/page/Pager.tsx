import { useEffect, useState } from 'react'
import { PAGE_SIZE } from './selectPostings'

interface Props {
  page: number
  totalPages: number
  totalItems: number
  pageSize?: number
  sortLabel?: string
  onPage: (page: number) => void
}

export const NAV_PAGE_WINDOW = 5

/** Returns up to `size` consecutive page numbers centered around `page`. */
export function pageWindow(page: number, totalPages: number, size = NAV_PAGE_WINDOW): number[] {
  if (totalPages <= 0) return []
  const count = Math.min(totalPages, size)
  const start = Math.max(1, Math.min(page - Math.floor(count / 2), totalPages - count + 1))
  return Array.from({ length: count }, (_, i) => start + i)
}

/** Clamps a user-entered page number into `[1, totalPages]`. */
export function clampPage(raw: string | number, totalPages: number): number {
  const max = Math.max(1, Math.trunc(totalPages) || 1)
  const parsed = typeof raw === 'number' ? raw : Number(raw.trim())
  if (!Number.isFinite(parsed)) return 1
  return Math.min(max, Math.max(1, Math.trunc(parsed)))
}

export function Pager({ page, totalPages, totalItems, pageSize = PAGE_SIZE, sortLabel = '최신 수집일 순', onPage }: Props) {
  const [jumpInput, setJumpInput] = useState(String(page))

  useEffect(() => {
    setJumpInput(String(page))
  }, [page])

  if (totalItems <= 0) return null
  const startItem = (page - 1) * pageSize + 1
  const endItem = Math.min(page * pageSize, totalItems)
  const pages = pageWindow(page, totalPages, NAV_PAGE_WINDOW)

  const handleJump = (e: React.FormEvent) => {
    e.preventDefault()
    const target = clampPage(jumpInput, totalPages)
    setJumpInput(String(target))
    onPage(target)
  }

  return (
    <div className="pager-bar">
      <p className="pager-summary">
        전체 <strong>{totalItems.toLocaleString('ko-KR')}</strong>건 중{' '}
        <strong>
          {startItem}–{endItem}
        </strong>
        번째 ({sortLabel})
      </p>
      <div className="pager-controls">
        <nav className="pager" aria-label="페이지 이동">
          <button type="button" onClick={() => onPage(1)} disabled={page <= 1} aria-label="첫 페이지" title="첫 페이지">
            &lt;&lt;
          </button>
          <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1}>
            이전
          </button>
          {pages.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onPage(n)}
              aria-current={n === page ? 'page' : undefined}
              aria-label={`${n}페이지`}
              className={n === page ? 'current' : undefined}
            >
              {n}
            </button>
          ))}
          <button type="button" onClick={() => onPage(page + 1)} disabled={page >= totalPages}>
            다음
          </button>
          <button
            type="button"
            onClick={() => onPage(totalPages)}
            disabled={page >= totalPages}
            aria-label="마지막 페이지"
            title="마지막 페이지"
          >
            &gt;&gt;
          </button>
        </nav>
        <span className="pager-divider" aria-hidden="true" />
        <form className="pager-jump" onSubmit={handleJump}>
          <input
            type="number"
            min={1}
            max={totalPages}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            aria-label="이동할 페이지 번호"
          />
          <span className="pager-total">
            / <strong>{totalPages.toLocaleString('ko-KR')}</strong>
          </span>
          <button type="submit">이동</button>
        </form>
      </div>
    </div>
  )
}
