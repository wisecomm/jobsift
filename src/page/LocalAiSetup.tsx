import { useCallback, useEffect, useRef, useState } from 'react'
import { LOCAL_DEFAULT_MODEL } from '../ai/constants'
import { buildOllamaSetupScript, setupCommandsText, type SetupOs } from '../ai/localSetup'
import type { LocalSetupState } from '../shared/types'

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
  const [copied, setCopied] = useState(false)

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

  async function copyCommands() {
    const text = setupCommandsText(os, targetModel)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2_000)
    } catch {
      // clipboard blocked
    }
  }

  const isFullyReady = status?.kind === 'ready' && status.modelInstalled
  const serverStep =
    !status
      ? { mark: '…', cls: 'pending', text: '확인 중' }
      : status.kind === 'ready'
        ? { mark: '✓', cls: 'ok', text: status.isOllama ? 'Ollama 실행 중' : '로컬 서버 실행 중' }
        : status.kind === 'corsBlocked'
          ? { mark: '✓', cls: 'ok', text: '서버 실행 중' }
          : status.kind === 'invalidUrl'
            ? { mark: '!', cls: 'err', text: '서버 주소 형식 오류' }
            : { mark: '✕', cls: 'err', text: status.detail || '서버 미실행' }

  const corsStep =
    !status
      ? { mark: '…', cls: 'pending', text: '확인 중' }
      : status.kind === 'ready'
        ? { mark: '✓', cls: 'ok', text: '확장 프로그램 허용됨' }
        : status.kind === 'corsBlocked'
          ? { mark: '!', cls: 'err', text: '차단됨 (OLLAMA_ORIGINS=* 필요)' }
          : { mark: '–', cls: 'pending', text: '서버 연결 후 확인' }

  const modelStep =
    !status || status.kind !== 'ready'
      ? { mark: '–', cls: 'pending', text: `${targetModel} 확인 대기` }
      : status.modelInstalled
        ? { mark: '✓', cls: 'ok', text: `${targetModel} 설치 완료` }
        : { mark: '!', cls: 'err', text: `${targetModel} 미설치` }

  const downloadUrl = os === 'windows' ? 'https://ollama.com/download/windows' : 'https://ollama.com/download/mac'
  const commands = setupCommandsText(os, targetModel)

  return (
    <div className="local-setup" aria-label="로컬 AI 설치 도우미">
      <div className="local-setup-head">
        <strong>로컬 AI 설치 · 연결 도우미</strong>
        <button type="button" disabled={disabled || checking || pulling} onClick={() => void checkNow()}>
          {checking ? '확인 중…' : '상태 다시 확인'}
        </button>
      </div>

      <ol className="local-checks">
        <li className={`check-item ${serverStep.cls}`}>
          <span className="check-mark" aria-hidden="true">{serverStep.mark}</span>
          <span><strong>1. 서버 실행</strong>: {serverStep.text}</span>
        </li>
        <li className={`check-item ${corsStep.cls}`}>
          <span className="check-mark" aria-hidden="true">{corsStep.mark}</span>
          <span><strong>2. 크롬 허용</strong>: {corsStep.text}</span>
        </li>
        <li className={`check-item ${modelStep.cls}`}>
          <span className="check-mark" aria-hidden="true">{modelStep.mark}</span>
          <span><strong>3. 모델 준비</strong>: {modelStep.text}</span>
        </li>
      </ol>

      {status?.kind === 'ready' && !status.modelInstalled && (
        <div className="local-action-box">
          {status.isOllama ? (
            <>
              <p>Ollama 서버는 정상 연결되었지만 <code>{targetModel}</code> 모델이 아직 설치되어 있지 않습니다.</p>
              <div className="form-actions">
                <button type="button" className="primary" disabled={disabled || pulling} onClick={() => void pullNow()}>
                  {pulling ? '모델 다운로드 중…' : `${targetModel} 모델 지금 다운로드`}
                </button>
              </div>
              {pullProgress && <p className="hint">{pullProgress}</p>}
              {pullError && <p role="alert" className="warn">{pullError}</p>}
            </>
          ) : (
            <p>로컬 서버에 <code>{targetModel}</code> 모델이 로드되어 있지 않습니다. LM Studio 또는 llama.cpp에서 모델을 불러온 뒤 다시 확인해 주세요.</p>
          )}
        </div>
      )}

      {status?.kind === 'ready' && status.models.length > 0 && (
        <div className="local-models">
          <span className="hint">이 PC에 설치된 모델 (클릭하여 선택):</span>
          <div className="local-model-chips">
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
        </div>
      )}

      {status?.kind === 'corsBlocked' && (
        <p role="alert" className="warn">
          Ollama 서버가 실행 중이지만 크롬 확장 프로그램 접근을 차단하고 있습니다(403). 아래 2단계 원클릭 설정 파일을 실행하거나 환경 변수 <code>OLLAMA_ORIGINS=*</code>를 설정한 뒤 Ollama를 다시 실행해 주세요.
        </p>
      )}

      <details className="local-guide" open={!isFullyReady}>
        <summary>{isFullyReady ? '설치 · 재설정 안내 보기 (준비 완료됨)' : '처음 설치하시나요? 2단계 설치 안내 (Windows / macOS)'}</summary>
        <div className="local-guide-body">
          <div className="os-tabs" role="group" aria-label="운영체제 선택">
            <button type="button" aria-pressed={os === 'windows'} onClick={() => setOs('windows')}>
              Windows (8GB RAM 권장)
            </button>
            <button type="button" aria-pressed={os === 'mac'} onClick={() => setOs('mac')}>
              macOS
            </button>
          </div>

          <ol className="guide-steps">
            <li>
              <strong>Ollama 설치</strong>:{' '}
              <a href={downloadUrl} target="_blank" rel="noreferrer">
                Ollama 공식 다운로드 ({os === 'windows' ? 'Windows용' : 'macOS용'}) ↗
              </a>
              를 내려받아 설치합니다.
            </li>
            <li>
              <strong>크롬 허용 + <code>{targetModel}</code> 모델 설치</strong>: 아래 원클릭 설정 파일을 내려받아 더블클릭하거나, 터미널에 명령어를 붙여넣어 실행합니다.
              <div className="form-actions">
                <button type="button" onClick={downloadScript}>
                  원클릭 설정 파일 내려받기 ({os === 'windows' ? '.bat' : '.command'})
                </button>
                <button type="button" onClick={() => void copyCommands()}>
                  {copied ? '명령어 복사됨 ✓' : '터미널 명령어 복사'}
                </button>
              </div>
              <pre className="cmd-block"><code>{commands}</code></pre>
              {os === 'mac' && (
                <small>macOS에서 <code>.command</code> 실행이 보안 차단되면 터미널을 열고 위 명령어를 복사해 붙여넣어 실행하세요.</small>
              )}
            </li>
            <li>
              <strong>연결 확인 및 저장</strong>: 설치가 끝나면 위의 <strong>상태 다시 확인</strong>을 눌러 3단계가 모두 ✓인지 확인한 뒤 아래 <strong>저장</strong>을 누릅니다.
            </li>
          </ol>
        </div>
      </details>
    </div>
  )
}
