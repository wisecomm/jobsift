import type { AiSettings } from '../shared/types'
import { completeExaone, scoreExaoneBatch } from './exaone'
import { completeGemini, scoreBatch as scoreGeminiBatch } from './gemini'
import { completeLocal, scoreLocalBatch } from './local'
import type { FetchLike } from './parseScores'
import { resolvedProvider } from './settings'
import type { ScoreItem, ScoreResult, TextRequest, TextResult } from './types'

export function scoreWithProvider(
  settings: AiSettings,
  instruction: string,
  items: readonly ScoreItem[],
  deps: { fetch: FetchLike; signal?: AbortSignal },
): Promise<ScoreResult> {
  const provider = resolvedProvider(settings)
  if (provider === 'local') return scoreLocalBatch(settings, instruction, items, deps)
  if (provider === 'exaone') return scoreExaoneBatch(settings, instruction, items, deps)
  return scoreGeminiBatch(settings, instruction, items, deps)
}

export function checkProviderKey(settings: AiSettings, deps: { fetch: FetchLike }): Promise<ScoreResult> {
  const probe: ScoreItem = { index: 0, title: '사무 보조', company: '테스트', jobTags: [], career: '경력무관', locations: [] }
  return scoreWithProvider(settings, '사무직을 찾고 있습니다.', [probe], deps)
}

export function completeWithProvider(settings: AiSettings, request: TextRequest, deps: { fetch: FetchLike; signal?: AbortSignal }): Promise<TextResult> {
  const provider = resolvedProvider(settings)
  if (provider === 'local') return completeLocal(settings, request, deps)
  if (provider === 'exaone') return completeExaone(settings, request, deps)
  return completeGemini(settings, request, deps)
}
