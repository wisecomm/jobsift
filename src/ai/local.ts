import { z } from 'zod'
import type { AiSettings, TokenUsage } from '../shared/types'
import { LOCAL_DEFAULT_ENDPOINT, REQUEST_TIMEOUT_MS } from './constants'
import {
  badResponseResult,
  classifyHttpError,
  errorDetail,
  errResult,
  networkError,
  nonNegInt,
  readJsonBody,
  validateScoresText,
  type FetchLike,
} from './parseScores'
import { buildPrompt, SYSTEM_INSTRUCTION } from './prompt'
import type { ScoreItem, ScoreResult, TextRequest, TextResult } from './types'
import { addTokenUsage } from './usage'

const LOCAL_JSON_SUFFIX =
  '\n다른 설명이나 마크다운 코드블록 없이 반드시 JSON 배열만 출력하세요. 형식: [{"index":0,"score":85,"reason":"한국어 한 문장 근거"}]'
const LOCAL_MAX_OUTPUT_TOKENS = 1024

const usageSchema = z
  .object({
    prompt_tokens: z.number().nullish(),
    completion_tokens: z.number().nullish(),
    total_tokens: z.number().nullish(),
  })
  .loose()

const chatEnvelopeSchema = z
  .object({
    choices: z
      .array(
        z
          .object({
            finish_reason: z.string().nullish(),
            message: z.object({ content: z.string().nullish() }).loose().nullish(),
          })
          .loose(),
      )
      .nullish(),
    error: z.object({ message: z.string().nullish() }).loose().nullish(),
    usage: usageSchema.nullish(),
  })
  .loose()

function toTokenUsage(raw: z.infer<typeof usageSchema>): TokenUsage {
  const inputTokens = nonNegInt(raw.prompt_tokens ?? undefined)
  const outputTokens = nonNegInt(raw.completion_tokens ?? undefined)
  const totalTokens = raw.total_tokens != null ? nonNegInt(raw.total_tokens) : inputTokens + outputTokens
  return { inputTokens, outputTokens, thoughtTokens: 0, cachedTokens: 0, totalTokens }
}

/** Normalizes a user-supplied base URL (e.g. `http://localhost:11434`) to an OpenAI-compatible chat completions URL. */
export function normalizeLocalEndpoint(raw?: string): string {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '') return LOCAL_DEFAULT_ENDPOINT
  const withoutTrailing = trimmed.replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(withoutTrailing)) return withoutTrailing
  if (/\/v1$/i.test(withoutTrailing)) return `${withoutTrailing}/chat/completions`
  return `${withoutTrailing}/v1/chat/completions`
}

export function isValidLocalEndpoint(raw?: string): boolean {
  try {
    const parsed = new URL(normalizeLocalEndpoint(raw))
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/** Calls a local OpenAI-compatible server (Ollama / LM Studio / llama.cpp) with no API key required. */
export async function completeLocal(
  settings: AiSettings,
  { system, user }: TextRequest,
  { fetch, signal }: { fetch: FetchLike; signal?: AbortSignal },
): Promise<TextResult> {
  const endpoint = normalizeLocalEndpoint(settings.localEndpoint)
  if (!isValidLocalEndpoint(endpoint)) {
    return errResult({ kind: 'badRequest', status: 400, detail: `올바른 로컬 서버 주소가 아닙니다 (${endpoint})` })
  }
  let response: Response
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (settings.apiKey.trim() !== '') headers.Authorization = `Bearer ${settings.apiKey.trim()}`
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'omit',
      signal: signal ? AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), signal]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers,
      body: JSON.stringify({
        model: settings.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0,
        max_tokens: LOCAL_MAX_OUTPUT_TOKENS,
        stream: false,
      }),
    })
  } catch (error) {
    return errResult(networkError(error))
  }
  if (!response.ok) return errResult(await classifyHttpError(response, settings))

  const parsedBody = await readJsonBody(response, settings.apiKey)
  if (parsedBody.kind === 'error') return parsedBody
  const envelope = chatEnvelopeSchema.safeParse(parsedBody.body)
  if (!envelope.success) return badResponseResult('응답 형식을 알아볼 수 없습니다')
  if (envelope.data.error?.message) {
    return badResponseResult(`모델이 응답에 실패했습니다 (${errorDetail(envelope.data.error.message, settings.apiKey)})`)
  }
  const firstChoice = envelope.data.choices?.[0]
  if (!firstChoice) return badResponseResult('응답에 choices가 없습니다')
  if (firstChoice.finish_reason === 'length') return errResult({ kind: 'incomplete', status: 'length' })
  const text = firstChoice.message?.content ?? ''
  return envelope.data.usage ? { kind: 'ok', text, usage: toTokenUsage(envelope.data.usage) } : { kind: 'ok', text }
}

export async function scoreLocalBatch(
  settings: AiSettings,
  instruction: string,
  items: readonly ScoreItem[],
  { fetch, signal }: { fetch: FetchLike; signal?: AbortSignal },
): Promise<ScoreResult> {
  const sendOnce = async (chunk: readonly ScoreItem[]): Promise<ScoreResult> => {
    const result = await completeLocal(
      settings,
      { system: `${SYSTEM_INSTRUCTION}${LOCAL_JSON_SUFFIX}`, user: buildPrompt(instruction, chunk) },
      { fetch, signal },
    )
    return result.kind === 'ok' ? validateScoresText(result.text, chunk, result.usage) : result
  }

  const scoreSplit = async (chunk: readonly ScoreItem[]): Promise<ScoreResult> => {
    const first = await sendOnce(chunk)
    const splittable =
      first.kind === 'error' &&
      (first.error.kind === 'badResponse' || first.error.kind === 'incomplete') &&
      chunk.length > 1
    if (!splittable || signal?.aborted) return first

    const mid = Math.ceil(chunk.length / 2)
    const left = await scoreSplit(chunk.slice(0, mid))
    if (left.kind === 'error' || signal?.aborted) return left
    const right = await scoreSplit(chunk.slice(mid))
    if (right.kind === 'error') return right

    const scores = [...left.scores, ...right.scores].sort((a, b) => a.index - b.index)
    const usage = left.usage && right.usage ? addTokenUsage(left.usage, right.usage) : (left.usage ?? right.usage)
    return usage ? { kind: 'ok', scores, usage } : { kind: 'ok', scores }
  }

  return scoreSplit(items)
}
