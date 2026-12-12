import { useCallback, useEffect, useRef, useState } from 'react'
import { LOCAL_DEFAULT_MODEL } from '../ai/constants'
import { buildOllamaSetupScript, MAC_SCRIPT_RUN_COMMAND, setupCommandsText, startServerCommand, type SetupOs } from '../ai/localSetup'
import type { LocalSetupState } from '../shared/types'
import { doneBadge, SetupGuide, type GuideStep } from './SetupGuide'

interface Props {
  endpoint: string
  model: string
  disabled?: boolean
  onSelectModel: (model: string) => void
  onProbe: (endpoint: string, model: string) => Promise<LocalSetupState>
  onPullModel: (endpoint: string, model: string, onProgress: (text: string) => void) => Promise<{ ok: true } | { ok: false; message: string }>
}

function detectOs(): SetupOs {
  if (typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent)) return 'mac'
  return 'windows'
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function LocalAiSetup({ endpoint, model, disabled = false, onSelectModel, onProbe, onPullModel }: Props) {
  const [os, setOs] = useState<SetupOs>(detectOs)
  const [status, setStatus] = useState<LocalSetupState | null>(null)
  const [checking, setChecking] = useState(false)
  const [pulling, setPulling] = useState(false)
  const [pullProgress, setPullProgress] = useState<string | null>(null)
  const [pullError, setPullError] = useState<string | null>(null)
  const [copied, setCopied] = useState<'setup' | 'start' | 'run' | null>(null)

  const targetModel = model.trim() || LOCAL_DEFAULT_MODEL
  const probeRef = useRef(onProbe)
  probeRef.current = onProbe

  const checkNow = useCallback(async (ep = endpoint, mdl = targetModel) => {
    setChecking(true)
    setPullError(null)
    try {
      setStatus(await probeRef.current(ep, mdl))
    } catch (e) {
      setStatus({ kind: 'offline', endpoint: ep, detail: e instanceof Error ? e.message : String(e) })
    } finally {
      setChecking(false)
    }
  }, [endpoint, targetModel])

  useEffect(() => {
    void checkNow(endpoint, targetModel)
    // Auto-probe once when the local setup panel mounts; re-check explicitly via the button to avoid probing on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pullNow() {
    setPulling(true)
    setPullError(null)
    setPullProgress(`"${targetModel}" 모델 다운로드 시작…`)
    try {
      const res = await onPullModel(endpoint, targetModel, setPullProgress)
      if (!res.ok) {
        setPullError(res.message)
      } else {
        setPullProgress('모델 설치가 완료되었습니다.')
        await checkNow()
      }
    } catch (e) {
      setPullError(e instanceof Error ? e.message : String(e))
    } finally {
      setPulling(false)
    }
  }

  function downloadScript() {
    const script = buildOllamaSetupScript(os, targetModel)
    downloadTextFile(script.filename, script.content, script.mimeType)
  }

  async function copyText(which: 'setup' | 'start' | 'run') {
    const text = which === 'setup' ? setupCommandsText(os, targetModel) : which === 'start' ? startServerCommand(os) : MAC_SCRIPT_RUN_COMMAND
    try {
      await navigator.clipboard.writeText(text)
      setCopied(which)
      setTimeout(() => setCopied(null), 2_000)
    } catch {
      // clipboard blocked
    }
  }

  const serverUp = status?.kind === 'ready' || status?.kind === 'corsBlocked'
  const allowed = status?.kind === 'ready'
  const modelReady = status?.kind === 'ready' && status.modelInstalled
  const downloadUrl = os === 'windows' ? 'https://ollama.com/download/windows' : 'https://ollama.com/download/mac'
  const commands = setupCommandsText(os, targetModel)
  const busy = disabled || checking || pulling

  const steps: GuideStep[] = [
    {
      title: 'Ollama 설치·실행',
      state: serverUp ? 'done' : status && !checking ? 'error' : 'todo',
      body: (
        <>
          <p>AI를 내 PC에서 돌려 주는 무료 프로그램입니다. 앱으로 설치하면 자동으로 켜지고, PC를 다시 켠 뒤에는 꺼져 있을 수 있습니다.</p>
          {status?.kind === 'offline' && (
            <>
              <p className="warn">Ollama가 꺼져 있거나 설치되지 않았습니다 ({status.detail}).</p>
              <p>
                이미 설치했다면 Ollama 앱을 실행하거나, {os === 'windows' ? '명령 프롬프트' : '터미널'}에 아래 명령을 붙여 넣고 창을 열어 둔 채 "다시
                확인"을 누르세요. 창을 닫으면 Ollama도 꺼집니다.
              </p>
              <p>매번 켜기 번거로우면 2단계의 설정 파일을 한 번 실행하세요. PC에 로그인할 때마다 자동으로 켜집니다.</p>
              <pre className="cmd-block"><code>{startServerCommand(os)}</code></pre>
              <div className="step-actions">
                <button type="button" onClick={() => void copyText('start')}>
                  {copied === 'start' ? '실행 명령 복사됨 ✓' : '실행 명령 복사'}
                </button>
                <button type="button" disabled={busy} onClick={() => void checkNow()}>
                  {checking ? '확인 중…' : '다시 확인'}
                </button>
              </div>
            </>
          )}
          {status?.kind === 'invalidUrl' && <p className="warn">위의 로컬 AI 서버 주소 형식이 올바르지 않습니다.</p>}
          <div className="step-actions">
            <a className="button-link" href={downloadUrl} target="_blank" rel="noreferrer">
              Ollama 내려받기 ({os === 'windows' ? 'Windows' : 'macOS'}) ↗
            </a>
          </div>
        </>
      ),
    },
    {
      title: '확장 프로그램 접속 허용',
      state: allowed ? 'done' : status?.kind === 'corsBlocked' ? 'error' : 'todo',
      body: (
        <>
          <p>
            Ollama가 jobsift의 요청을 받도록 허용합니다. 설정 파일을 받아 한 번 실행하면 허용, 로그인할 때 자동 실행, 모델 설치까지 함께
            합니다.
          </p>
          {status?.kind === 'corsBlocked' && <p className="warn">Ollama가 확장 프로그램 접속을 막고 있습니다(403). 이 단계를 진행해 주세요.</p>}
          <div className="step-actions">
            <button type="button" onClick={downloadScript}>
              {os === 'windows' ? 'Windows' : 'macOS'}용 설정 파일 받기 ({os === 'windows' ? '.bat' : '.command'})
            </button>
            <button type="button" onClick={() => void copyText('setup')}>
              {copied === 'setup' ? '명령어 복사됨 ✓' : '명령어 복사'}
            </button>
            <button type="button" className="link-button" onClick={() => setOs(os === 'windows' ? 'mac' : 'windows')}>
              {os === 'windows' ? 'macOS' : 'Windows'}를 쓰시나요?
            </button>
          </div>
          {os === 'mac' && (
            <>
              <p>
                받은 파일은 macOS가 바로 실행하지 못하게 막습니다("permission denied"). 터미널에 아래 명령을 붙여 넣어 실행하세요. 같은 파일을 여러 번
                받아 이름이 바뀌었다면(예: "… (1).command") 그 이름으로 바꿔 주세요.
              </p>
              <pre className="cmd-block"><code>{MAC_SCRIPT_RUN_COMMAND}</code></pre>
              <div className="step-actions">
                <button type="button" onClick={() => void copyText('run')}>
                  {copied === 'run' ? '실행 명령 복사됨 ✓' : '실행 명령 복사'}
                </button>
              </div>
            </>
          )}
          <details className="cmd-details">
            <summary>실행되는 명령어 보기</summary>
            <pre className="cmd-block"><code>{commands}</code></pre>
          </details>
        </>
      ),
    },
    {
      title: 'AI 모델 받기',
      state: modelReady ? 'done' : status?.kind === 'ready' ? 'error' : 'todo',
      body: (
        <>
          <p>
            <code>{targetModel}</code> 한국어 모델입니다{targetModel === LOCAL_DEFAULT_MODEL ? ' (약 1.6GB)' : ''}. 인터넷 속도에 따라 몇 분 걸립니다.
          </p>
          {status?.kind === 'ready' && !status.modelInstalled && !status.isOllama && (
            <p className="warn">로컬 서버에 이 모델이 없습니다. LM Studio나 llama.cpp에서 모델을 불러온 뒤 다시 확인해 주세요.</p>
          )}
          {status?.kind === 'ready' && !status.modelInstalled && status.isOllama && (
            <div className="step-actions">
              <button type="button" className="primary" disabled={busy} onClick={() => void pullNow()}>
                {pulling ? '모델 받는 중…' : '모델 설치'}
              </button>
            </div>
          )}
          {pullProgress && <p className="hint">{pullProgress}</p>}
          {pullError && <p role="alert" className="warn">{pullError}</p>}
          {status?.kind === 'ready' && status.models.length > 0 && (
            <div className="local-model-chips">
              <span className="hint">이 PC에 있는 모델 (눌러서 선택):</span>
              {status.models.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={name.toLowerCase() === targetModel.toLowerCase() ? 'model-chip active' : 'model-chip'}
                  onClick={() => onSelectModel(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </>
      ),
    },
    {
      title: '연결 확인 후 저장',
      state: modelReady ? 'done' : 'todo',
      body: (
        <>
          <p>위 단계가 모두 체크되면 아래의 저장을 누르세요. 그다음부터는 수집할 때마다 자동으로 채점합니다.</p>
          <div className="step-actions">
            <button type="button" disabled={busy} onClick={() => void checkNow()}>
              {checking ? '확인 중…' : '다시 확인'}
            </button>
          </div>
        </>
      ),
    },
  ]

  return (
    <SetupGuide
      title="설치 방법 · 로컬 AI"
      intro="내 PC에서 AI를 돌립니다. API 키가 필요 없고, 공고와 이력서 내용이 내 PC 밖으로 나가지 않습니다. 처음 한 번만 하면 됩니다."
      badge={status ? doneBadge(steps) : { text: '확인 중…', ok: false }}
      steps={steps}
    />
  )
}
