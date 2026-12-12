import type { ReactNode } from 'react'

export type StepState = 'todo' | 'done' | 'error'

export interface GuideStep {
  title: string
  state: StepState
  body: ReactNode
}

interface Props {
  title: string
  intro: string
  badge: { text: string; ok: boolean }
  steps: readonly GuideStep[]
}

/** The numbered "설치 방법" block at the bottom of the AI settings tab. */
export function SetupGuide({ title, intro, badge, steps }: Props) {
  return (
    <section className="setup-guide" aria-label={title}>
      <div className="setup-guide-head">
        <strong>{title}</strong>
        <span className={badge.ok ? 'guide-badge ok' : 'guide-badge'}>{badge.text}</span>
      </div>
      <p className="hint">{intro}</p>
      <ol className="setup-steps">
        {steps.map((step, i) => (
          <li key={step.title} className={`setup-step ${step.state}`}>
            <span className="step-num" aria-label={step.state === 'done' ? '완료' : step.state === 'error' ? '확인 필요' : `${i + 1}단계`}>
              {step.state === 'done' ? '✓' : step.state === 'error' ? '!' : i + 1}
            </span>
            <div className="step-body">
              <strong>{step.title}</strong>
              {step.body}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function doneBadge(steps: readonly GuideStep[]): { text: string; ok: boolean } {
  const done = steps.filter((s) => s.state === 'done').length
  return done === steps.length ? { text: '준비 완료', ok: true } : { text: `${steps.length}단계 중 ${done}단계 완료`, ok: false }
}

const KEY_SITES = {
  gemini: {
    name: 'Google Gemini',
    host: 'Google',
    siteLabel: 'Google AI Studio 열기',
    url: 'https://aistudio.google.com/apikey',
    signup: { title: 'Google AI Studio 열기', text: 'Google 계정으로 로그인합니다.' },
    issue: { title: 'API 키 만들기', text: '"Create API key"를 누르고 만들어진 키를 복사합니다.' },
    limit: '무료 사용량을 넘으면 Google이 요청을 막을 수 있습니다.',
  },
  exaone: {
    name: 'LG EXAONE',
    host: 'LG AI연구원',
    siteLabel: 'EXAONE API 사이트 열기',
    url: 'https://docs.exaone.ai',
    signup: { title: 'EXAONE API 사이트 가입', text: 'LG AI연구원의 EXAONE API 사이트에 가입합니다.' },
    issue: { title: 'API 키 발급', text: '사이트에서 새 API 키를 만들고 복사합니다.' },
    limit: '사용자가 많으면 응답을 기다릴 수 있습니다.',
  },
} as const

/** Steps for a hosted provider: there is nothing to install, only a key to fetch and paste. */
export function KeySetupGuide({ provider, hasKey, canCheck, onCheck }: { provider: 'gemini' | 'exaone'; hasKey: boolean; canCheck: boolean; onCheck: () => void }) {
  const site = KEY_SITES[provider]
  const keyStep: GuideStep['state'] = hasKey ? 'done' : 'todo'
  const steps: GuideStep[] = [
    {
      title: site.signup.title,
      state: keyStep,
      body: (
        <>
          <p>{site.signup.text}</p>
          <div className="step-actions">
            <a className="button-link" href={site.url} target="_blank" rel="noreferrer">
              {site.siteLabel} ↗
            </a>
          </div>
        </>
      ),
    },
    { title: site.issue.title, state: keyStep, body: <p>{site.issue.text}</p> },
    { title: '키 붙여 넣기', state: keyStep, body: <p>위의 "{provider === 'exaone' ? 'EXAONE' : 'Gemini'} API 키" 칸에 붙여 넣습니다. 키는 이 브라우저에만 저장됩니다.</p> },
    {
      title: '키 확인 후 저장',
      state: keyStep,
      body: (
        <>
          <p>"키 확인"이 성공하면 아래의 저장을 누르세요. {site.limit}</p>
          <div className="step-actions">
            <button type="button" disabled={!canCheck} onClick={onCheck}>
              키 확인
            </button>
          </div>
        </>
      ),
    },
  ]
  return (
    <SetupGuide
      title={`설치 방법 · ${site.name}`}
      intro={`설치는 필요 없고 API 키만 받으면 됩니다. 채점할 때 공고 정보와 조건 설정의 "내가 원하는 일"·"추가 내용"이 ${site.host}(으)로 전송됩니다.`}
      badge={hasKey ? { text: '키 저장됨', ok: true } : { text: '키 없음', ok: false }}
      steps={steps}
    />
  )
}
