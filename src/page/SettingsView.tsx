import { useEffect, useState } from 'react'
import type { ResumeCriteria } from '../ai/resume'
import { EMPLOYMENT_TYPE_OPTIONS } from '../shared/employment'
import type { AiSettingsView, CareerFilter, EmploymentType, SearchCriteria } from '../shared/types'
import { ResumePanel, type ResumeApi } from './ResumePanel'

interface Props {
  criteria: SearchCriteria
  ai: AiSettingsView
  /** Resolves with the user-facing result message, or throws a Korean error message. */
  onSave: (criteria: SearchCriteria) => Promise<string>
  resumeApi: ResumeApi
}

const toList = (text: string) => text.split(',').map((item) => item.trim()).filter(Boolean)
const fromList = (items: string[]) => items.join(', ')

export function SettingsView({ criteria, ai, onSave, resumeApi }: Props) {
  const [keywords, setKeywords] = useState(fromList(criteria.keywords))
  const [locations, setLocations] = useState(fromList(criteria.locations))
  const [career, setCareer] = useState<CareerFilter>(criteria.career)
  const [employmentTypes, setEmploymentTypes] = useState<EmploymentType[]>(criteria.employmentTypes)
  const [extra, setExtra] = useState(criteria.extra)
  const [description, setDescription] = useState(criteria.description)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  useEffect(() => {
    setKeywords(fromList(criteria.keywords))
    setLocations(fromList(criteria.locations))
    setCareer(criteria.career)
    setEmploymentTypes(criteria.employmentTypes)
    setExtra(criteria.extra)
    setDescription(criteria.description)
  }, [criteria])

  async function run(task: () => Promise<string | void>) {
    setPending(true)
    setMessage(null)
    try {
      const text = await task()
      if (text) setMessage({ text, error: false })
    } catch (e) {
      setMessage({ text: `오류: ${e instanceof Error ? e.message : String(e)}`, error: true })
    } finally {
      setPending(false)
    }
  }

  const toggleEmploymentType = (type: EmploymentType) =>
    setEmploymentTypes((prev) => (prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type]))

  const save = () =>
    run(() => onSave({ keywords: toList(keywords), locations: toList(locations), career, employmentTypes, extra, description }))

  function applyResume(fields: Partial<ResumeCriteria>) {
    if (fields.keywords) setKeywords(fromList(fields.keywords))
    if (fields.career) setCareer(fields.career)
    if (fields.employmentTypes) setEmploymentTypes(fields.employmentTypes)
    if (fields.description !== undefined) setDescription(fields.description)
  }

  return (
    <>
    <ResumePanel
      ai={ai}
      current={{ keywords: toList(keywords), career, employmentTypes, description }}
      api={resumeApi}
      onApply={applyResume}
    />
    <form
      className="settings"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <label>
        선호 지역
        <input value={locations} onChange={(e) => setLocations(e.target.value)} placeholder="서울, 경기" />
        <small>쉼표로 구분합니다. 비워 두면 지역은 무관으로 봅니다.</small>
      </label>
      <label>
        경력
        <select value={career} onChange={(e) => setCareer(e.target.value as CareerFilter)}>
          <option value="any">무관</option>
          <option value="new">신입</option>
          <option value="experienced">경력</option>
        </select>
      </label>

      <fieldset className="employment-fieldset">
        <legend>고용형태</legend>
        <div className="checkbox-group" role="group" aria-label="선호 고용형태">
          {EMPLOYMENT_TYPE_OPTIONS.map((opt) => (
            <label key={opt.value} className="checkbox-pill">
              <input
                type="checkbox"
                checked={employmentTypes.includes(opt.value)}
                onChange={() => toggleEmploymentType(opt.value)}
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
        <small>선택하지 않으면 고용형태는 무관으로 봅니다. 일부 사이트(나라일터)는 제목에 명시된 경우만 구분됩니다.</small>
      </fieldset>

      <label>
        선호 키워드
        <input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="전산, 회계" />
        <small>쉼표로 구분합니다. 제목이나 분야에 이 중 하나라도 들어간 공고를 모읍니다.</small>
      </label>

      <div className="description">
        <label>
          내가 원하는 일
          <textarea rows={5} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="어떤 일을 하고 싶은지, 어떤 일은 피하고 싶은지 편하게 적어 주세요. 이력서 분석하기로 채울 수 있습니다." />
          <small>AI 채점은 이 글과 아래 추가 내용을 함께 보고 공고가 나와 맞는지 점수를 매깁니다.</small>
        </label>
      </div>

      <div className="description">
        <label>
          추가 내용
          <textarea rows={4} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="위 내용에 더해 바라는 점을 적어 주세요. 예: 운영·유지보수처럼 부담이 적은 일을 우선 원합니다." />
          <small>위 글에 이어 붙여 함께 채점합니다. 이력서 분석은 이 칸을 바꾸지 않습니다.</small>
        </label>
      </div>

      <div className="form-actions">
        <button type="submit" className="primary" disabled={pending}>저장</button>
      </div>
      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'warn' : 'ok'}>{message.text}</p>}
    </form>
    </>
  )
}
