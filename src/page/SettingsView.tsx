import { useEffect, useState } from 'react'
import type { AiInput } from '../ai/settings'
import { EMPLOYMENT_TYPE_OPTIONS } from '../shared/employment'
import type { AiProvider, AiSettingsView, AiUsageRecord, CareerFilter, EmploymentType, SearchCriteria } from '../shared/types'
import { AI_PROVIDER_LABELS, DEFAULT_MODELS, LOCAL_DEFAULT_ENDPOINT } from '../ai/constants'
import type { LocalSetupState } from '../shared/types'
import { formatDateTime } from './format'
import { LocalAiSetup } from './LocalAiSetup'
import { SAMPLE_DESCRIPTIONS } from './sampleDescriptions'

interface Props {
  criteria: SearchCriteria
  ai: AiSettingsView
  aiUsage: AiUsageRecord | null
  /** Each handler resolves with the user-facing result message, or throws a Korean error message. */
  onSave: (criteria: SearchCriteria, ai: AiInput) => Promise<string>
  onCheckKey: (provider: AiProvider, apiKey: string, model: string, localEndpoint?: string) => Promise<string>
  onDeleteKey: (provider: AiProvider) => Promise<string>
  onClearAiUsage: () => Promise<string>
  onProbeLocal: (localEndpoint: string, model: string) => Promise<LocalSetupState>
  onPullLocalModel: (
    localEndpoint: string,
    model: string,
    onProgress: (text: string) => void,
  ) => Promise<{ ok: true } | { ok: false; message: string }>
}

const toList = (text: string) => text.split(',').map((item) => item.trim()).filter(Boolean)
const fromList = (items: string[]) => items.join(', ')
const fmt = (n: number) => n.toLocaleString('ko-KR')

export function SettingsView({
  criteria,
  ai,
  aiUsage,
  onSave,
  onCheckKey,
  onDeleteKey,
  onClearAiUsage,
  onProbeLocal,
  onPullLocalModel,
}: Props) {
  const [keywords, setKeywords] = useState(fromList(criteria.keywords))
  const [locations, setLocations] = useState(fromList(criteria.locations))
  const [career, setCareer] = useState<CareerFilter>(criteria.career)
  const [employmentTypes, setEmploymentTypes] = useState<EmploymentType[]>(criteria.employmentTypes)
  const [description, setDescription] = useState(criteria.description)
  const [provider, setProvider] = useState<AiProvider>(ai.provider)
  const [draftKeys, setDraftKeys] = useState<Record<AiProvider, string>>({ local: '', gemini: '', exaone: '' })
  const [draftModels, setDraftModels] = useState<Record<AiProvider, string>>(() => ({
    local: ai.modelsByProvider.local || DEFAULT_MODELS.local,
    gemini: ai.modelsByProvider.gemini || DEFAULT_MODELS.gemini,
    exaone: ai.modelsByProvider.exaone || DEFAULT_MODELS.exaone,
  }))
  const [localEndpoint, setLocalEndpoint] = useState(ai.localEndpoint || LOCAL_DEFAULT_ENDPOINT)
  const [minScore, setMinScore] = useState(String(ai.minScore))
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  useEffect(() => {
    setKeywords(fromList(criteria.keywords))
    setLocations(fromList(criteria.locations))
    setCareer(criteria.career)
    setEmploymentTypes(criteria.employmentTypes)
    setDescription(criteria.description)
  }, [criteria])

  useEffect(() => {
    setProvider(ai.provider)
    setDraftModels({
      local: ai.modelsByProvider.local || DEFAULT_MODELS.local,
      gemini: ai.modelsByProvider.gemini || DEFAULT_MODELS.gemini,
      exaone: ai.modelsByProvider.exaone || DEFAULT_MODELS.exaone,
    })
    setLocalEndpoint(ai.localEndpoint || LOCAL_DEFAULT_ENDPOINT)
    setMinScore(String(ai.minScore))
  }, [ai])

  const isLocal = provider === 'local'
  const currentKey = draftKeys[provider]
  const currentModel = draftModels[provider]
  const providerHasKey = ai.hasKeyByProvider[provider]
  const hostName = provider === 'exaone' ? 'LG AI연구원(EXAONE)' : 'Google'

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
    run(async () => {
      const text = await onSave(
        { keywords: toList(keywords), locations: toList(locations), career, employmentTypes, description },
        { provider, apiKey: isLocal ? '' : currentKey, model: currentModel, localEndpoint, minScore: Number(minScore) },
      )
      setDraftKeys((prev) => ({ ...prev, [provider]: '' }))
      return text
    })

  const deleteKey = () => {
    const label = provider === 'exaone' ? 'EXAONE' : 'Gemini'
    const isDefault = provider === ai.provider
    const confirmText = isDefault
      ? `저장된 ${label} API 키를 지웁니다. AI 채점이 꺼지고 키워드 규칙만 쓰게 됩니다. 계속할까요?`
      : `저장된 ${label} API 키를 지웁니다. 계속할까요?`
    return window.confirm(confirmText)
      ? run(async () => {
          const text = await onDeleteKey(provider)
          setDraftKeys((prev) => ({ ...prev, [provider]: '' }))
          return text
        })
      : undefined
  }

  const clearUsage = () =>
    window.confirm('저장된 AI 토큰 사용량 누적을 0으로 초기화할까요?') ? run(onClearAiUsage) : undefined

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
          <small>AI 채점을 켜면 이 글을 기준으로 공고가 나와 맞는지 점수를 매깁니다. API 키가 없으면 쓰이지 않습니다.</small>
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

      <fieldset className="ai">
        <legend>AI 채점</legend>
        <p className="ai-state">
          {ai.hasKey ? (
            <span className="ok">기본 사용: {AI_PROVIDER_LABELS[ai.provider]} · AI 채점 켜짐</span>
          ) : (
            <span className="hint">{AI_PROVIDER_LABELS[ai.provider]} 키가 없으면 키워드 규칙만 사용합니다.</span>
          )}
          <small>
            {' '}
            (로컬 AI: 키 불필요 / 저장된 키 · Gemini: {ai.hasKeyByProvider.gemini ? '있음' : '없음'} / EXAONE: {ai.hasKeyByProvider.exaone ? '있음' : '없음'})
          </small>
        </p>
        <label>
          AI 제공자 (기본 사용)
          <select value={provider} onChange={(e) => setProvider(e.target.value as AiProvider)}>
            <option value="local">{AI_PROVIDER_LABELS.local}</option>
            <option value="gemini">{AI_PROVIDER_LABELS.gemini}</option>
            <option value="exaone">{AI_PROVIDER_LABELS.exaone}</option>
          </select>
          <small>로컬 AI는 API 키 없이 내 PC에서 바로 채점하며, Gemini·EXAONE 키도 각각 따로 보관됩니다.</small>
        </label>
        {isLocal ? (
          <label>
            로컬 AI 서버 주소 (OpenAI 호환)
            <input
              value={localEndpoint}
              onChange={(e) => setLocalEndpoint(e.target.value)}
              placeholder={LOCAL_DEFAULT_ENDPOINT}
            />
            <small>Ollama(기본 11434), LM Studio(1234), llama.cpp 서버 주소를 입력합니다. API 키는 필요 없습니다.</small>
          </label>
        ) : (
          <label>
            {provider === 'exaone' ? 'EXAONE API 키' : 'Gemini API 키'}
            <input
              type="password"
              autoComplete="off"
              value={currentKey}
              onChange={(e) => setDraftKeys((prev) => ({ ...prev, [provider]: e.target.value }))}
              placeholder={
                providerHasKey
                  ? '키 저장됨 (바꾸려면 새 키를 입력)'
                  : provider === 'exaone'
                    ? 'EXAONE API Platform (docs.exaone.ai)에서 받은 키'
                    : 'Google AI Studio에서 받은 키'
              }
            />
          </label>
        )}
        <div className="row">
          <label>
            모델
            <input
              value={currentModel}
              onChange={(e) => setDraftModels((prev) => ({ ...prev, [provider]: e.target.value }))}
              placeholder={DEFAULT_MODELS[provider]}
            />
            {isLocal && <small>Windows 8GB RAM 권장: exaone3.5:2.4b (LG EXAONE 3.5 2.4B · 한국어 특화, 약 1.6GB)</small>}
          </label>
          <label>
            기준 점수 (0~100)
            <input type="number" min={0} max={100} value={minScore} onChange={(e) => setMinScore(e.target.value)} />
            <small>이 점수 이상인 공고만 목록에 남깁니다.</small>
          </label>
        </div>
        <div className="form-actions">
          <button
            type="button"
            disabled={pending || (!isLocal && !providerHasKey && currentKey.trim() === '')}
            onClick={() => void run(() => onCheckKey(provider, isLocal ? '' : currentKey, currentModel, isLocal ? localEndpoint : undefined))}
          >
            {isLocal ? '연결 확인' : '키 확인'}
          </button>
          {!isLocal && (
            <button type="button" disabled={pending || !providerHasKey} onClick={() => void deleteKey()}>
              키 삭제
            </button>
          )}
        </div>
        {isLocal && (
          <LocalAiSetup
            endpoint={localEndpoint}
            model={currentModel}
            disabled={pending}
            onSelectModel={(selected) => setDraftModels((prev) => ({ ...prev, local: selected }))}
            onProbe={onProbeLocal}
            onPullModel={onPullLocalModel}
          />
        )}
        {aiUsage && (
          <div className="ai-usage">
            <div className="ai-usage-head">
              <strong>누적 토큰 사용량</strong>
              {aiUsage.requests > 0 && (
                <button type="button" disabled={pending} onClick={() => void clearUsage()}>
                  사용량 초기화
                </button>
              )}
            </div>
            {aiUsage.requests === 0 ? (
              <p className="hint">아직 기록된 AI 채점 토큰 사용량이 없습니다.</p>
            ) : (
              <>
                <p>
                  요청 {fmt(aiUsage.requests)}회 · 채점 {fmt(aiUsage.scoredPostings)}건 · 총 {fmt(aiUsage.totals.totalTokens)}토큰 (입력{' '}
                  {fmt(aiUsage.totals.inputTokens)} · 출력 {fmt(aiUsage.totals.outputTokens)}
                  {aiUsage.totals.thoughtTokens > 0 ? ` · 사고 ${fmt(aiUsage.totals.thoughtTokens)}` : ''}
                  {aiUsage.totals.cachedTokens > 0 ? ` · 캐시 ${fmt(aiUsage.totals.cachedTokens)}` : ''})
                </p>
                {Object.keys(aiUsage.byModel).length > 0 && (
                  <ul className="ai-notes">
                    {Object.entries(aiUsage.byModel).map(([name, m]) => (
                      <li key={name}>
                        {name}: {fmt(m.requests)}회 · {fmt(m.totalTokens)}토큰 (입력 {fmt(m.inputTokens)} / 출력 {fmt(m.outputTokens)}
                        {m.thoughtTokens > 0 ? ` / 사고 ${fmt(m.thoughtTokens)}` : ''})
                      </li>
                    ))}
                  </ul>
                )}
                {aiUsage.updatedAt && <small>마지막 기록: {formatDateTime(aiUsage.updatedAt)}</small>}
              </>
            )}
          </div>
        )}
        {isLocal ? (
          <ul className="ai-notes">
            <li>모든 채점은 내 PC의 로컬 서버에서만 처리되며, API 키나 외부 서버 전송이 필요 없습니다.</li>
            <li>Windows 8GB RAM 권장 설정: Ollama 설치 후 터미널에서 <code>ollama pull exaone3.5:2.4b</code> 를 실행하세요 (LG EXAONE 3.5 2.4B Q4_K_M, 한국어 특화).</li>
            <li>Ollama 사용 시 크롬 확장 프로그램 접속 허용을 위해 Windows 환경 변수에 <code>OLLAMA_ORIGINS=*</code> 를 추가한 뒤 Ollama를 다시 실행해 주세요.</li>
          </ul>
        ) : (
          <ul className="ai-notes">
            <li>키는 이 브라우저 프로필에 암호화 없이 저장되며, {hostName} 외에는 어디로도 보내지 않습니다.</li>
            <li>채점할 때 공고의 제목, 회사, 직무 태그, 경력, 고용형태, 지역과 위의 "내가 원하는 일" 글이 {hostName}(으)로 전송됩니다.</li>
            <li>사용량 제한이나 요금은 내 키를 기준으로 {hostName}이(가) 정합니다.</li>
          </ul>
        )}
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="primary" disabled={pending}>저장</button>
      </div>
      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'warn' : 'ok'}>{message.text}</p>}
    </form>
  )
}
