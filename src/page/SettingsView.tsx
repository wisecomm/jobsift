import { useEffect, useState } from 'react'
import { EMPLOYMENT_TYPE_OPTIONS } from '../shared/employment'
import type { CareerFilter, EmploymentType, SearchCriteria } from '../shared/types'
import { SAMPLE_DESCRIPTIONS } from './sampleDescriptions'

interface Props {
  criteria: SearchCriteria
  /** Resolves with the user-facing result message, or throws a Korean error message. */
  onSave: (criteria: SearchCriteria) => Promise<string>
}

const toList = (text: string) => text.split(',').map((item) => item.trim()).filter(Boolean)
const fromList = (items: string[]) => items.join(', ')

export function SettingsView({ criteria, onSave }: Props) {
  const [keywords, setKeywords] = useState(fromList(criteria.keywords))
  const [locations, setLocations] = useState(fromList(criteria.locations))
  const [career, setCareer] = useState<CareerFilter>(criteria.career)
  const [employmentTypes, setEmploymentTypes] = useState<EmploymentType[]>(criteria.employmentTypes)
  const [description, setDescription] = useState(criteria.description)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  useEffect(() => {
    setKeywords(fromList(criteria.keywords))
    setLocations(fromList(criteria.locations))
    setCareer(criteria.career)
    setEmploymentTypes(criteria.employmentTypes)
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
    run(() => onSave({ keywords: toList(keywords), locations: toList(locations), career, employmentTypes, description }))

  function useSample(text: string) {
    if (description.trim() !== '' && description !== text && !window.confirm('지금 적은 내용이 예시로 바뀝니다. 계속할까요?')) return
    setDescription(text)
  }

  return (
    <form
      className="settings"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <label>
        선호 키워드
        <input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="전산, 회계" />
        <small>쉼표로 구분합니다. 제목이나 분야에 이 중 하나라도 들어간 공고를 모읍니다.</small>
      </label>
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

      <div className="description">
        <label>
          내가 원하는 일
          <textarea rows={7} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="어떤 일을 하고 싶은지, 어떤 일은 피하고 싶은지 편하게 적어 주세요." />
          <small>AI 채점이 켜져 있으면 이 글을 기준으로 공고가 나와 맞는지 점수를 매깁니다. AI 채점이 꺼져 있으면 쓰이지 않습니다.</small>
        </label>
        <div className="samples" role="group" aria-label="예시">
          <span>예시로 채우기</span>
          {SAMPLE_DESCRIPTIONS.map((s) => (
            <button key={s.label} type="button" onClick={() => useSample(s.text)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="form-actions">
        <button type="submit" className="primary" disabled={pending}>저장</button>
      </div>
      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'warn' : 'ok'}>{message.text}</p>}
    </form>
  )
}
