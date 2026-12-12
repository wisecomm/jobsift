import { z } from 'zod'
import type { LocalSetupState } from '../shared/types'
import { LOCAL_DEFAULT_MODEL } from './constants'
import { isValidLocalEndpoint, normalizeLocalEndpoint } from './local'
import type { FetchLike } from './parseScores'

const PROBE_TIMEOUT_MS = 5_000
const PULL_TIMEOUT_MS = 1_800_000 // 30 minutes for slow connections

const ollamaTagsSchema = z.object({
  models: z.array(z.object({ name: z.string() }).loose()).optional(),
})

const openaiModelsSchema = z.object({
  data: z.array(z.object({ id: z.string() }).loose()).optional(),
})

const pullLineSchema = z
  .object({
    status: z.string().optional(),
    total: z.number().optional(),
    completed: z.number().optional(),
    error: z.string().optional(),
  })
  .loose()

export type SetupOs = 'windows' | 'mac'

export function localBaseUrl(endpoint?: string): string {
  const normalized = normalizeLocalEndpoint(endpoint)
  return new URL(normalized).origin
}

export function modelMatches(installed: readonly string[], target: string): boolean {
  const wanted = target.trim().toLowerCase()
  if (wanted === '') return false
  const withLatest = wanted.includes(':') ? wanted : `${wanted}:latest`
  return installed.some((name) => {
    const n = name.trim().toLowerCase()
    return n === wanted || n === withLatest
  })
}

export async function probeLocalServer(
  rawEndpoint: string | undefined,
  targetModel: string,
  { fetch }: { fetch: FetchLike },
): Promise<LocalSetupState> {
  const endpoint = normalizeLocalEndpoint(rawEndpoint)
  if (!isValidLocalEndpoint(endpoint)) return { kind: 'invalidUrl', endpoint }
  const baseUrl = localBaseUrl(endpoint)
  const model = targetModel.trim() || LOCAL_DEFAULT_MODEL

  try {
    const tagsRes = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      credentials: 'omit',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (tagsRes.status === 403) return { kind: 'corsBlocked', endpoint }
    if (tagsRes.ok) {
      const parsed = ollamaTagsSchema.safeParse(await tagsRes.json().catch(() => null))
      const models = (parsed.success ? (parsed.data.models ?? []).map((m) => m.name) : []).filter(Boolean)
      return { kind: 'ready', endpoint, isOllama: true, models, modelInstalled: modelMatches(models, model) }
    }
    if (tagsRes.status !== 404) {
      return { kind: 'offline', endpoint, detail: `서버 응답 오류 (HTTP ${tagsRes.status})` }
    }
  } catch (error) {
    const detail = error instanceof DOMException && error.name === 'TimeoutError' ? '응답 시간 초과' : '서버가 실행 중이지 않습니다'
    return { kind: 'offline', endpoint, detail }
  }

  // Fallback for LM Studio / llama.cpp OpenAI-compatible servers that expose /v1/models without /api/tags.
  try {
    const modelsRes = await fetch(`${baseUrl}/v1/models`, {
      method: 'GET',
      credentials: 'omit',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (modelsRes.status === 403) return { kind: 'corsBlocked', endpoint }
    if (modelsRes.ok) {
      const parsed = openaiModelsSchema.safeParse(await modelsRes.json().catch(() => null))
      const models = (parsed.success ? (parsed.data.data ?? []).map((m) => m.id) : []).filter(Boolean)
      return { kind: 'ready', endpoint, isOllama: false, models, modelInstalled: modelMatches(models, model) }
    }
    return { kind: 'offline', endpoint, detail: `서버 응답 오류 (HTTP ${modelsRes.status})` }
  } catch (error) {
    const detail = error instanceof DOMException && error.name === 'TimeoutError' ? '응답 시간 초과' : '서버가 실행 중이지 않습니다'
    return { kind: 'offline', endpoint, detail }
  }
}

function formatPullProgress(line: z.infer<typeof pullLineSchema>): string | null {
  if (typeof line.total === 'number' && line.total > 0 && typeof line.completed === 'number') {
    const pct = Math.min(100, Math.round((line.completed / line.total) * 100))
    const doneMb = Math.round(line.completed / (1024 * 1024))
    const totalMb = Math.round(line.total / (1024 * 1024))
    return `모델 다운로드 중: ${pct}% (${doneMb}MB / ${totalMb}MB)`
  }
  const status = (line.status ?? '').trim()
  if (!status) return null
  if (/pulling manifest/i.test(status)) return '모델 정보 확인 중…'
  if (/verifying/i.test(status)) return '다운로드 파일 검증 중…'
  if (/writing manifest/i.test(status)) return '모델 등록 중…'
  if (/success/i.test(status)) return '모델 설치 완료!'
  return `모델 설치 중: ${status}`
}

/** Triggers Ollama's `/api/pull` endpoint directly from the extension and streams progress updates. */
export async function pullOllamaModel(
  rawEndpoint: string | undefined,
  rawModel: string,
  { fetch, signal, onProgress }: { fetch: FetchLike; signal?: AbortSignal; onProgress?: (text: string) => void },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const endpoint = normalizeLocalEndpoint(rawEndpoint)
  if (!isValidLocalEndpoint(endpoint)) return { ok: false, message: '올바른 로컬 AI 서버 주소를 입력해 주세요.' }
  const model = rawModel.trim() || LOCAL_DEFAULT_MODEL
  const baseUrl = localBaseUrl(endpoint)

  onProgress?.(`"${model}" 모델 다운로드 요청 중…`)

  let response: Response
  try {
    response = await fetch(`${baseUrl}/api/pull`, {
      method: 'POST',
      credentials: 'omit',
      signal: signal ? AbortSignal.any([AbortSignal.timeout(PULL_TIMEOUT_MS), signal]) : AbortSignal.timeout(PULL_TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model, stream: true }),
    })
  } catch {
    return { ok: false, message: '로컬 Ollama 서버에 연결하지 못했습니다. Ollama가 실행 중인지 확인해 주세요.' }
  }

  if (response.status === 403) {
    return {
      ok: false,
      message: 'Ollama가 확장 프로그램 요청을 거부했습니다 (403). 환경 변수 OLLAMA_ORIGINS=* 설정 후 Ollama를 다시 실행해 주세요.',
    }
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).trim().slice(0, 200)
    return {
      ok: false,
      message: detail ? `모델 다운로드 실패 (${response.status}): ${detail}` : `모델 다운로드 실패 (HTTP ${response.status})`,
    }
  }

  const processLine = (rawLine: string): { error?: string } => {
    const trimmed = rawLine.trim()
    if (!trimmed) return {}
    try {
      const parsed = pullLineSchema.safeParse(JSON.parse(trimmed))
      if (!parsed.success) return {}
      if (parsed.data.error) return { error: parsed.data.error }
      const text = formatPullProgress(parsed.data)
      if (text) onProgress?.(text)
    } catch {
      // ignore non-JSON progress fragment
    }
    return {}
  }

  if (response.body) {
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const res = processLine(line)
          if (res.error) return { ok: false, message: `모델 다운로드 오류: ${res.error}` }
        }
      }
      buffer += decoder.decode()
      if (buffer.trim()) {
        const res = processLine(buffer)
        if (res.error) return { ok: false, message: `모델 다운로드 오류: ${res.error}` }
      }
    } catch {
      return { ok: false, message: '모델 다운로드 중 연결이 끊어졌습니다. 잠시 후 다시 시도해 주세요.' }
    }
  } else {
    const text = await response.text().catch(() => '')
    for (const line of text.split('\n')) {
      const res = processLine(line)
      if (res.error) return { ok: false, message: `모델 다운로드 오류: ${res.error}` }
    }
  }

  return { ok: true }
}

function sanitizeModelArg(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._:/-]/g, '')
  return cleaned || LOCAL_DEFAULT_MODEL
}

/** One line that starts the Ollama server with extension access allowed, for a terminal the user keeps open. */
export function startServerCommand(os: SetupOs): string {
  return os === 'windows' ? 'set OLLAMA_ORIGINS=*&& ollama serve' : 'OLLAMA_ORIGINS="*" ollama serve'
}

export function setupCommandsText(os: SetupOs, rawModel: string): string {
  const model = sanitizeModelArg(rawModel)
  if (os === 'windows') {
    return [
      'setx OLLAMA_ORIGINS "*"',
      'taskkill /IM ollama.exe /F 2>nul',
      'start "" ollama serve',
      `ollama pull ${model}`,
    ].join('\n')
  }
  return [
    'launchctl setenv OLLAMA_ORIGINS "*"',
    'OLLAMA_ORIGINS="*" ollama serve &',
    `ollama pull ${model}`,
  ].join('\n')
}

/** Downloaded files lose the execute bit, so the macOS script is run through bash rather than double-clicked. */
export const MAC_SCRIPT_RUN_COMMAND = 'bash ~/Downloads/jobsift-ollama-setup.command'

export const MAC_SERVER_AGENT = 'com.jobsift.ollama'
export const MAC_ORIGINS_AGENT = 'com.jobsift.ollama-origins'

export function buildOllamaSetupScript(os: SetupOs, rawModel: string): { filename: string; content: string; mimeType: string } {
  const model = sanitizeModelArg(rawModel)
  if (os === 'windows') {
    const lines = [
      '@echo off',
      'chcp 65001 >nul',
      'echo ========================================',
      'echo  JobSift 로컬 AI (Ollama) 자동 설정',
      'echo ========================================',
      'where ollama >nul 2>&1',
      'if errorlevel 1 (',
      '  echo [안내] Ollama가 설치되어 있지 않습니다.',
      '  echo 다운로드 페이지를 엽니다. 설치 후 이 파일을 다시 실행해 주세요.',
      '  start "" "https://ollama.com/download/windows"',
      '  pause',
      '  exit /b 1',
      ')',
      'echo 1/3. 크롬 확장 프로그램 허용 환경 변수(OLLAMA_ORIGINS=*) 설정 중...',
      'setx OLLAMA_ORIGINS "*" >nul',
      'set "OLLAMA_ORIGINS=*"',
      'echo 2/3. Ollama 서버 재시작 중...',
      'taskkill /IM "ollama app.exe" /F >nul 2>&1',
      'taskkill /IM ollama.exe /F >nul 2>&1',
      'timeout /t 2 /nobreak >nul',
      // The Windows installer's tray app starts at login and reads the setx value, so restarting it is enough.
      'if exist "%LOCALAPPDATA%\\Programs\\Ollama\\ollama app.exe" (',
      '  start "" "%LOCALAPPDATA%\\Programs\\Ollama\\ollama app.exe"',
      ') else (',
      '  start "Ollama" ollama serve',
      ')',
      'timeout /t 3 /nobreak >nul',
      `echo 3/3. ${model} 모델 다운로드 중 (최초 1회, 약 1.6GB)...`,
      `ollama pull ${model}`,
      'if errorlevel 1 (',
      '  echo [오류] 모델 다운로드에 실패했습니다. 인터넷 연결을 확인해 주세요.',
      '  pause',
      '  exit /b 1',
      ')',
      'echo.',
      'echo [완료] 준비가 끝났습니다! JobSift 설정 화면에서 "다시 확인"을 눌러 주세요.',
      'pause',
    ]
    return {
      filename: 'jobsift-ollama-setup.bat',
      content: `${lines.join('\r\n')}\r\n`,
      mimeType: 'text/plain;charset=utf-8',
    }
  }

  const lines = [
    '#!/bin/bash',
    'echo "========================================"',
    'echo " JobSift 로컬 AI (Ollama) 자동 설정"',
    'echo "========================================"',
    'if ! command -v ollama >/dev/null 2>&1; then',
    '  echo "[안내] Ollama가 설치되어 있지 않습니다."',
    '  if command -v brew >/dev/null 2>&1; then',
    '    echo "Homebrew로 Ollama를 설치합니다..."',
    '    brew install ollama',
    '  else',
    '    echo "Ollama 다운로드 페이지를 엽니다. 설치 후 이 파일을 다시 실행해 주세요."',
    '    open "https://ollama.com/download/mac"',
    '    read -r -p "엔터를 누르면 창이 닫힙니다..."',
    '    exit 1',
    '  fi',
    'fi',
    'echo "1/3. 크롬 확장 프로그램 허용 환경 변수(OLLAMA_ORIGINS=*) 설정 중..."',
    'launchctl setenv OLLAMA_ORIGINS "*"',
    'export OLLAMA_ORIGINS="*"',
    'AGENTS="$HOME/Library/LaunchAgents"',
    'mkdir -p "$AGENTS"',
    'DOMAIN="gui/$(id -u)"',
    'echo "2/3. 로그인할 때 자동으로 켜지도록 등록하고 Ollama를 시작하는 중..."',
    'if [ -d "/Applications/Ollama.app" ]; then',
    '  # The app already starts at login; only the allow-list is lost on reboot, so restore it at login.',
    `  AGENT="$AGENTS/${MAC_ORIGINS_AGENT}.plist"`,
    '  cat > "$AGENT" <<PLIST',
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    `<key>Label</key><string>${MAC_ORIGINS_AGENT}</string>`,
    '<key>ProgramArguments</key><array><string>/bin/launchctl</string><string>setenv</string><string>OLLAMA_ORIGINS</string><string>*</string></array>',
    '<key>RunAtLoad</key><true/>',
    '</dict></plist>',
    'PLIST',
    '  osascript -e \'quit app "Ollama"\' >/dev/null 2>&1 || true',
    '  sleep 2',
    '  open -a Ollama',
    'else',
    '  # Homebrew and other command-line installs never start on their own: run the server as a login item.',
    '  OLLAMA_BIN="$(command -v ollama)"',
    `  AGENT="$AGENTS/${MAC_SERVER_AGENT}.plist"`,
    '  cat > "$AGENT" <<PLIST',
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    `<key>Label</key><string>${MAC_SERVER_AGENT}</string>`,
    '<key>ProgramArguments</key><array><string>$OLLAMA_BIN</string><string>serve</string></array>',
    '<key>EnvironmentVariables</key><dict><key>OLLAMA_ORIGINS</key><string>*</string></dict>',
    '<key>RunAtLoad</key><true/>',
    '<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>',
    '<key>StandardOutPath</key><string>/tmp/jobsift-ollama.log</string>',
    '<key>StandardErrorPath</key><string>/tmp/jobsift-ollama.log</string>',
    '</dict></plist>',
    'PLIST',
    '  pkill -x ollama >/dev/null 2>&1 || true',
    '  sleep 1',
    'fi',
    'launchctl bootout "$DOMAIN" "$AGENT" >/dev/null 2>&1 || true',
    'launchctl bootstrap "$DOMAIN" "$AGENT"',
    'for _ in $(seq 1 20); do curl -s -o /dev/null http://localhost:11434/api/tags && break; sleep 1; done',
    `echo "3/3. ${model} 모델 다운로드 중 (최초 1회, 약 1.6GB)..."`,
    `ollama pull "${model}"`,
    'echo ""',
    'echo "[완료] 준비가 끝났습니다! JobSift 설정 화면에서 \\"다시 확인\\"을 눌러 주세요."',
    'echo "이제 Mac에 로그인할 때마다 Ollama가 자동으로 켜집니다. 이 창은 닫아도 됩니다."',
    'echo "자동 실행을 멈추려면: launchctl bootout $DOMAIN \\"$AGENT\\" && rm \\"$AGENT\\""',
    'read -r -p "엔터를 누르면 창이 닫힙니다..."',
  ]
  return {
    filename: 'jobsift-ollama-setup.command',
    content: `${lines.join('\n')}\n`,
    mimeType: 'text/plain;charset=utf-8',
  }
}
