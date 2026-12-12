import { useEffect, useRef, useState } from 'react'
import type { ResumeCriteria } from '../ai/resume'
import type { ResumeLogEntry } from '../ai/resumeLog'
import { EMPLOYMENT_TYPE_LABELS, EMPLOYMENT_TYPE_OPTIONS } from '../shared/employment'
import type { AiProvider, AiSettingsView, CareerFilter, EmploymentType } from '../shared/types'
import { formatDateTime } from './format'
import { readResumeFile, RESUME_ACCEPT } from './resumeText'

export interface ResumeApi {
  /** Each resolves with the result, or throws a Korean error message. */
  extract: (text: string, fileName: string) => Promise<ResumeLogEntry>
  list: () => Promise<ResumeLogEntry[]>
  remove: (id?: string) => Promise<ResumeLogEntry[]>
  markApplied: (id: string) => Promise<ResumeLogEntry[]>
}

interface Props {
  ai: AiSettingsView
  /** What the criteria form holds right now, to compare against. */
  current: ResumeCriteria
  api: ResumeApi
  onApply: (fields: Partial<ResumeCriteria>) => void
}

type Field = keyof ResumeCriteria

const PROVIDER_NAMES: Record<AiProvider, string> = { local: '로컬 AI', gemini: 'Gemini', exaone: 'EXAONE' }
const CAREER_LABELS: Record<CareerFilter, string> = { any: '무관', new: '신입', experienced: '경력' }
const FIELD_LABELS: Record<Field, string> = { keywords: '선호 키워드', career: '경력', employmentTypes: '고용형태', description: '내가 원하는 일' }

const toList = (text: string) => text.split(',').map((item) => item.trim()).filter(Boolean)
const typesLabel = (types: readonly EmploymentType[]) => (types.length > 0 ? types.map((t) => EMPLOYMENT_TYPE_LABELS[t]).join(', ') : '무관')
const fileIcon = (name: string) => (name.toLowerCase().endsWith('.pdf') ? 'PDF' : name.toLowerCase().endsWith('.docx') ? 'DOCX' : 'TXT')

export function ResumePanel({ ai, current, api, onApply }: Props) {
  const [entries, setEntries] = useState<ResumeLogEntry[]>([])
  const [reading, setReading] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const [open, setOpen] = useState<ResumeLogEntry | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.list().then(setEntries, () => undefined)
  }, [api])

  async function act(task: () => Promise<string | void>) {
    setMessage(null)
    try {
      const text = await task()
      if (text) setMessage({ text, error: false })
    } catch (e) {
      setMessage({ text: `오류: ${e instanceof Error ? e.message : String(e)}`, error: true })
    }
  }

  function pick() {
    if (!ai.hasKey) {
      setMessage({ text: '오류: 이력서를 분석하려면 AI가 필요합니다. AI 설정 탭에서 로컬 AI를 연결하거나 API 키를 저장해 주세요.', error: true })
      return
    }
    fileInput.current?.click()
  }

  const analyze = (file: File) =>
    act(async () => {
      if (ai.provider !== 'local') {
        const host = ai.provider === 'exaone' ? 'LG AI연구원(EXAONE)' : 'Google'
        if (!window.confirm(`이력서 내용이 ${host}(으)로 전송됩니다. 이메일, 전화번호, 주민번호는 가린 뒤 보냅니다.\n계속할까요?`)) return
      }
      setReading(true)
      try {
        const entry = await api.extract(await readResumeFile(file), file.name)
        setEntries(await api.list())
        setOpen(entry)
      } finally {
        setReading(false)
      }
    })

  const remove = (entry?: ResumeLogEntry) =>
    act(async () => {
      const question = entry ? `"${entry.fileName}" 분석 기록을 지울까요?` : `이력서 분석 기록 ${entries.length}건을 모두 지울까요?`
      if (!window.confirm(question)) return
      setEntries(await api.remove(entry?.id))
      return entry ? '분석 기록을 지웠습니다.' : '분석 기록을 모두 지웠습니다.'
    })

  const apply = (entry: ResumeLogEntry, fields: Partial<ResumeCriteria>) =>
    act(async () => {
      onApply(fields)
      setOpen(null)
      setEntries(await api.markApplied(entry.id))
      return `${Object.keys(fields).length}개 항목을 조건에 넣었습니다. 확인한 뒤 저장을 눌러야 반영됩니다.`
    })

  return (
    <section className="resume-panel" aria-label="이력서 분석">
      <div className="resume-fill">
        <button type="button" disabled={reading} onClick={pick}>
          {reading ? '이력서 분석 중…' : '이력서 분석하기'}
        </button>
        <small>TXT, DOCX, PDF · 분석 결과는 적용 화면에서 골라서 넣습니다. 이력서 원문은 저장하지 않습니다.</small>
        <input
          ref={fileInput}
          type="file"
          accept={RESUME_ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void analyze(file)
          }}
        />
      </div>

      {entries.length > 0 && (
        <div className="resume-log">
          <div className="resume-log-head">
            <strong>이력서 분석 기록 ({entries.length})</strong>
            <button type="button" className="link" onClick={() => void remove()}>
              전체 삭제
            </button>
          </div>
          <ul>
            {entries.map((entry) => (
              <li key={entry.id}>
                <span className="resume-log-name">
                  <span className="file-kind">{fileIcon(entry.fileName)}</span>
                  <span className="resume-log-file" title={entry.fileName}>{entry.fileName}</span>
                  {entry.appliedAt && <span className="applied">적용됨</span>}
                </span>
                <span className="resume-log-meta">{formatDateTime(entry.analyzedAt)}</span>
                <span className="resume-log-meta">{PROVIDER_NAMES[entry.provider]}</span>
                <span className="resume-log-actions">
                  <button type="button" onClick={() => setOpen(entry)}>
                    적용 화면
                  </button>
                  <button type="button" aria-label={`${entry.fileName} 기록 삭제`} onClick={() => void remove(entry)}>
                    삭제
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'warn' : 'ok'}>{message.text}</p>}

      {open && <ApplyDialog key={open.id} entry={open} current={current} onClose={() => setOpen(null)} onApply={(fields) => void apply(open, fields)} />}
    </section>
  )
}

function ApplyDialog({
  entry,
  current,
  onClose,
  onApply,
}: {
  entry: ResumeLogEntry
  current: ResumeCriteria
  onClose: () => void
  onApply: (fields: Partial<ResumeCriteria>) => void
}) {
  const read = entry.criteria
  const ref = useRef<HTMLDialogElement>(null)
  const [keywords, setKeywords] = useState(read.keywords.join(', '))
  const [career, setCareer] = useState<CareerFilter>(read.career)
  const [types, setTypes] = useState<EmploymentType[]>(read.employmentTypes)
  const [description, setDescription] = useState(read.description)
  const [checked, setChecked] = useState<Record<Field, boolean>>({
    keywords: read.keywords.length > 0,
    career: read.career !== 'any',
    employmentTypes: read.employmentTypes.length > 0,
    description: read.description.trim() !== '',
  })

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  const toggle = (field: Field) => setChecked((prev) => ({ ...prev, [field]: !prev[field] }))
  const count = Object.values(checked).filter(Boolean).length

  function submit() {
    const fields: Partial<ResumeCriteria> = {}
    if (checked.keywords) fields.keywords = toList(keywords)
    if (checked.career) fields.career = career
    if (checked.employmentTypes) fields.employmentTypes = types
    if (checked.description) fields.description = description.trim()
    onApply(fields)
  }

  const row = (field: Field, now: string, edit: React.ReactNode) => (
    <div className="apply-row" key={field}>
      <input type="checkbox" checked={checked[field]} onChange={() => toggle(field)} aria-label={`${FIELD_LABELS[field]} 적용`} />
      <span className="apply-label">{FIELD_LABELS[field]}</span>
      <span className="apply-now">{now || '비어 있음'}</span>
      <div className="apply-edit">{edit}</div>
    </div>
  )

  return (
    <dialog ref={ref} className="apply-dialog" onClose={onClose} aria-label="이력서 분석 결과 적용">
      <div className="apply-head">
        <div>
          <strong>이력서 분석 결과 적용</strong>
          <small>
            {entry.fileName} · {formatDateTime(entry.analyzedAt)} · {PROVIDER_NAMES[entry.provider]} ({entry.model})
          </small>
        </div>
        <button type="button" aria-label="닫기" onClick={() => ref.current?.close()}>
          ✕
        </button>
      </div>
      {entry.truncated && <p className="hint">이력서가 길어 앞부분만 분석했습니다.</p>}
      <div className="apply-row apply-cols">
        <span />
        <span>항목</span>
        <span>지금 값</span>
        <span>분석 결과 (고칠 수 있음)</span>
      </div>
      {row('keywords', current.keywords.join(', '), <input value={keywords} onChange={(e) => setKeywords(e.target.value)} />)}
      {row(
        'career',
        CAREER_LABELS[current.career],
        <select value={career} onChange={(e) => setCareer(e.target.value as CareerFilter)}>
          <option value="any">무관</option>
          <option value="new">신입</option>
          <option value="experienced">경력</option>
        </select>,
      )}
      {row(
        'employmentTypes',
        typesLabel(current.employmentTypes),
        <>
          {read.employmentTypes.length === 0 && <small>이력서에 희망 고용형태가 없습니다.</small>}
          <div className="checkbox-group">
            {EMPLOYMENT_TYPE_OPTIONS.map((opt) => (
              <label key={opt.value} className="checkbox-pill">
                <input
                  type="checkbox"
                  checked={types.includes(opt.value)}
                  onChange={() => setTypes((prev) => (prev.includes(opt.value) ? prev.filter((t) => t !== opt.value) : [...prev, opt.value]))}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </>,
      )}
      {row('description', current.description, <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />)}
      <div className="apply-foot">
        <small>선호 지역과 추가 내용은 바꾸지 않습니다. 적용한 뒤 저장을 눌러야 반영됩니다.</small>
        <div className="form-actions">
          <button type="button" onClick={() => ref.current?.close()}>
            닫기
          </button>
          <button type="button" className="primary" disabled={count === 0} onClick={submit}>
            선택한 {count}개 항목 적용
          </button>
        </div>
      </div>
    </dialog>
  )
}
