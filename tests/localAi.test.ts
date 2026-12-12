import { describe, expect, it } from 'vitest'
import { LOCAL_DEFAULT_ENDPOINT, LOCAL_DEFAULT_MODEL } from '../src/ai/constants'
import { isValidLocalEndpoint, normalizeLocalEndpoint, scoreLocalBatch } from '../src/ai/local'
import { buildOllamaSetupScript, MAC_SCRIPT_RUN_COMMAND, modelMatches, probeLocalServer, pullOllamaModel, setupCommandsText, startServerCommand } from '../src/ai/localSetup'
import { formatAiError } from '../src/ai/parseScores'
import { checkProviderKey, scoreWithProvider } from '../src/ai/provider'
import type { ScoreItem } from '../src/ai/types'
import { scorePending } from '../src/engine/scorePending'
import type { AiSettings, PendingPosting } from '../src/shared/types'
import { freshStore, posting } from './helpers'

const localSettings = (over: Partial<AiSettings> = {}): AiSettings => ({
  provider: 'local',
  apiKey: '',
  model: LOCAL_DEFAULT_MODEL,
  localEndpoint: LOCAL_DEFAULT_ENDPOINT,
  minScore: 60,
  ...over,
})

const items: ScoreItem[] = [
  { index: 0, title: '전산 운영 담당', company: '가 기관', jobTags: ['IT'], career: '경력무관', locations: ['서울'] },
  { index: 1, title: '시스템 유지보수', company: '나 회사', jobTags: ['전산'], career: '경력 3년↑', locations: ['경기'] },
  { index: 2, title: '보험 영업', company: '다 보험', jobTags: ['영업'], career: '신입', locations: ['서울'] },
]

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const chatOk = (content: string, usage?: Record<string, number>) =>
  jsonRes({
    choices: [{ finish_reason: 'stop', message: { content } }],
    ...(usage ? { usage } : {}),
  })

describe('normalizeLocalEndpoint', () => {
  it('normalizes empty, host-only, /v1, and full chat/completions URLs', () => {
    expect(normalizeLocalEndpoint()).toBe(LOCAL_DEFAULT_ENDPOINT)
    expect(normalizeLocalEndpoint('   ')).toBe(LOCAL_DEFAULT_ENDPOINT)
    expect(normalizeLocalEndpoint('http://localhost:1234')).toBe('http://localhost:1234/v1/chat/completions')
    expect(normalizeLocalEndpoint('http://127.0.0.1:8080/v1/')).toBe('http://127.0.0.1:8080/v1/chat/completions')
    expect(normalizeLocalEndpoint('http://localhost:11434/v1/chat/completions')).toBe('http://localhost:11434/v1/chat/completions')
    expect(isValidLocalEndpoint('http://localhost:11434')).toBe(true)
    expect(isValidLocalEndpoint('not-a-url')).toBe(false)
  })
})

describe('scoreLocalBatch and provider dispatch', () => {
  it('posts without Authorization header to the normalized local endpoint and parses scores + usage', async () => {
    const seen: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = []
    const fetch = async (url: string, init: RequestInit) => {
      seen.push({
        url,
        headers: init.headers as Record<string, string>,
        body: JSON.parse(String(init.body)),
      })
      return chatOk(
        JSON.stringify([
          { index: 0, score: 88, reason: '전산 운영 직무와 잘 맞습니다.' },
          { index: 1, score: 82, reason: '유지보수 업무로 적합합니다.' },
          { index: 2, score: 15, reason: '영업 직무로 희망 직무와 다릅니다.' },
        ]),
        { prompt_tokens: 200, completion_tokens: 80, total_tokens: 280 },
      )
    }

    const result = await scoreWithProvider(localSettings({ localEndpoint: 'http://localhost:11434' }), '전산 운영 희망', items, { fetch })
    expect(seen).toHaveLength(1)
    expect(seen[0]?.url).toBe('http://localhost:11434/v1/chat/completions')
    expect(seen[0]?.headers.Authorization).toBeUndefined()
    expect(seen[0]?.body).toMatchObject({ model: 'exaone3.5:2.4b', temperature: 0, stream: false })
    expect(result).toEqual({
      kind: 'ok',
      scores: [
        { index: 0, score: 88, reason: '전산 운영 직무와 잘 맞습니다.' },
        { index: 1, score: 82, reason: '유지보수 업무로 적합합니다.' },
        { index: 2, score: 15, reason: '영업 직무로 희망 직무와 다릅니다.' },
      ],
      usage: { inputTokens: 200, outputTokens: 80, thoughtTokens: 0, cachedTokens: 0, totalTokens: 280 },
    })
  })

  it('splits a batch down to single items and accepts single-object JSON when a small local model struggles', async () => {
    let calls = 0
    const fetch = async (_url: string, init: RequestInit) => {
      calls++
      const body = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> }
      const userPrompt = body.messages[1]?.content ?? ''
      // Fail on multi-item batches to force split down to 1-item requests.
      const indexMatches = [...userPrompt.matchAll(/"index":\s*(\d+)/g)]
      if (indexMatches.length > 1) return chatOk('not valid json at all')
      const idx = Number(indexMatches[0]?.[1] ?? 0)
      // Return a bare JSON object (not wrapped in an array) for single-item responses.
      return chatOk(JSON.stringify({ index: idx, score: 70 + idx, reason: `공고 ${idx} 평가` }))
    }

    const result = await scoreLocalBatch(localSettings(), '전산', items, { fetch })
    expect(calls).toBe(5) // 3 -> split (2 + 1) -> split 2 into (1 + 1)
    expect(result).toEqual({
      kind: 'ok',
      scores: [
        { index: 0, score: 70, reason: '공고 0 평가' },
        { index: 1, score: 71, reason: '공고 1 평가' },
        { index: 2, score: 72, reason: '공고 2 평가' },
      ],
    })
  })

  it('checks local server connectivity via checkProviderKey and formats actionable Korean errors', async () => {
    const okRes = await checkProviderKey(localSettings(), {
      fetch: async () => chatOk(JSON.stringify({ index: 0, score: 75, reason: '적합' })),
    })
    expect(okRes.kind).toBe('ok')

    const forbidden = await scoreLocalBatch(localSettings(), '전산', [items[0]!], {
      fetch: async () => new Response('Forbidden', { status: 403 }),
    })
    expect(forbidden.kind).toBe('error')
    if (forbidden.kind === 'error') {
      expect(formatAiError(forbidden.error, 'local')).toContain('OLLAMA_ORIGINS=*')
    }

    const notFound = await scoreLocalBatch(localSettings(), '전산', [items[0]!], {
      fetch: async () => new Response('not found', { status: 404 }),
    })
    expect(notFound.kind).toBe('error')
    if (notFound.kind === 'error') {
      expect(formatAiError(notFound.error, 'local')).toContain('ollama pull exaone3.5:2.4b')
    }

    const offline = await scoreLocalBatch(localSettings(), '전산', [items[0]!], {
      fetch: async () => Promise.reject(new TypeError('Failed to fetch')),
    })
    expect(offline.kind).toBe('error')
    if (offline.kind === 'error') {
      expect(formatAiError(offline.error, 'local')).toContain('Ollama')
    }
  })

  it('respects custom batchSize in scorePending for small local models', async () => {
    const store = await freshStore()
    for (let i = 1; i <= 7; i++) {
      const p: PendingPosting = {
        ...posting({ externalId: String(i), title: `전산 ${i}` }),
        matchedKeywords: ['전산'],
        queuedAt: `2026-11-26T00:00:0${i}Z`,
      }
      await store.putPending(p)
    }
    const batchSizes: number[] = []
    const pass = await scorePending(store, {
      minScore: 60,
      now: new Date('2026-11-26T12:00:00+09:00'),
      batchSize: 3,
      pace: async () => {},
      score: async (chunk) => {
        batchSizes.push(chunk.length)
        return { kind: 'ok', scores: chunk.map((c) => ({ index: c.index, score: 80, reason: '적합' })) }
      },
    })
    expect(batchSizes).toEqual([3, 3, 1])
    expect(pass).toMatchObject({ scored: 7, kept: 7, lowScore: 0, pendingLeft: 0, error: null })
  })
})

describe('local AI setup probe, pull, and script generation', () => {
  it('detects Ollama ready state, installed models, CORS 403, offline, and LM Studio /v1/models fallback', async () => {
    expect(modelMatches(['exaone3.5:2.4b', 'llama3:latest'], 'exaone3.5:2.4b')).toBe(true)
    expect(modelMatches(['llama3:latest'], 'llama3')).toBe(true)
    expect(modelMatches(['gemma3:4b'], 'exaone3.5:2.4b')).toBe(false)

    const ollamaReady = await probeLocalServer('http://localhost:11434', 'exaone3.5:2.4b', {
      fetch: async (url) => {
        expect(url).toBe('http://localhost:11434/api/tags')
        return jsonRes({ models: [{ name: 'exaone3.5:2.4b' }, { name: 'gemma3:4b' }] })
      },
    })
    expect(ollamaReady).toEqual({
      kind: 'ready',
      endpoint: 'http://localhost:11434/v1/chat/completions',
      isOllama: true,
      models: ['exaone3.5:2.4b', 'gemma3:4b'],
      modelInstalled: true,
    })

    const cors = await probeLocalServer('http://localhost:11434', 'exaone3.5:2.4b', {
      fetch: async () => new Response('Forbidden', { status: 403 }),
    })
    expect(cors).toEqual({ kind: 'corsBlocked', endpoint: 'http://localhost:11434/v1/chat/completions' })

    const lmStudio = await probeLocalServer('http://localhost:1234', 'exaone-3.5-2.4b-instruct', {
      fetch: async (url) => {
        if (url.endsWith('/api/tags')) return new Response('Not Found', { status: 404 })
        expect(url).toBe('http://localhost:1234/v1/models')
        return jsonRes({ data: [{ id: 'exaone-3.5-2.4b-instruct' }] })
      },
    })
    expect(lmStudio).toEqual({
      kind: 'ready',
      endpoint: 'http://localhost:1234/v1/chat/completions',
      isOllama: false,
      models: ['exaone-3.5-2.4b-instruct'],
      modelInstalled: true,
    })

    const offline = await probeLocalServer('http://localhost:11434', 'exaone3.5:2.4b', {
      fetch: async () => Promise.reject(new TypeError('Failed to fetch')),
    })
    expect(offline.kind).toBe('offline')
  })

  it('streams Ollama /api/pull NDJSON progress and surfaces pull errors', async () => {
    const progress: string[] = []
    const ndjson = [
      JSON.stringify({ status: 'pulling manifest' }),
      JSON.stringify({ status: 'downloading', completed: 524_288_000, total: 1_048_576_000 }),
      JSON.stringify({ status: 'success' }),
    ].join('\n')

    const ok = await pullOllamaModel('http://localhost:11434', 'exaone3.5:2.4b', {
      fetch: async (url, init) => {
        expect(url).toBe('http://localhost:11434/api/pull')
        expect(JSON.parse(String(init.body))).toEqual({ name: 'exaone3.5:2.4b', stream: true })
        return new Response(ndjson, { status: 200 })
      },
      onProgress: (text) => progress.push(text),
    })
    expect(ok).toEqual({ ok: true })
    expect(progress.some((p) => p.includes('50%'))).toBe(true)
    expect(progress.some((p) => p.includes('완료'))).toBe(true)

    const err = await pullOllamaModel('http://localhost:11434', 'bad-model', {
      fetch: async () => new Response(`${JSON.stringify({ error: 'pull model manifest: file does not exist' })}\n`, { status: 200 }),
    })
    expect(err).toEqual({ ok: false, message: '모델 다운로드 오류: pull model manifest: file does not exist' })
  })

  it('generates OS-specific setup scripts and sanitizes unsafe model characters', () => {
    const win = buildOllamaSetupScript('windows', 'exaone3.5:2.4b; rm -rf /')
    expect(win.filename).toBe('jobsift-ollama-setup.bat')
    expect(win.content).toContain('setx OLLAMA_ORIGINS "*"')
    expect(win.content).toContain('ollama pull exaone3.5:2.4brm-rf/')
    expect(win.content).not.toContain(';')
    expect(win.content).toContain('\r\n')

    const mac = buildOllamaSetupScript('mac', 'exaone3.5:2.4b')
    expect(mac.filename).toBe('jobsift-ollama-setup.command')
    expect(MAC_SCRIPT_RUN_COMMAND).toBe(`bash ~/Downloads/${mac.filename}`)
    expect(mac.content).toContain('launchctl setenv OLLAMA_ORIGINS "*"')
    expect(mac.content).toContain('ollama pull "exaone3.5:2.4b"')
    expect(mac.content).toContain('<string>com.jobsift.ollama</string>')
    expect(mac.content).toContain('<key>OLLAMA_ORIGINS</key><string>*</string>')
    expect(mac.content).toContain('launchctl bootstrap "$DOMAIN" "$AGENT"')
    expect(win.content).toContain('ollama app.exe')

    expect(setupCommandsText('windows', 'exaone3.5:2.4b')).toContain('setx OLLAMA_ORIGINS "*"')
    expect(setupCommandsText('mac', 'exaone3.5:2.4b')).toContain('ollama pull exaone3.5:2.4b')
    expect(startServerCommand('mac')).toBe('OLLAMA_ORIGINS="*" ollama serve')
    expect(startServerCommand('windows')).toBe('set OLLAMA_ORIGINS=*&& ollama serve')
  })
})
