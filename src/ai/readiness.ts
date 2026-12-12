import type { AiSettings, LocalSetupState } from '../shared/types'
import { aiEnabled, resolvedProvider } from './settings'

const GO_TO_SETTINGS = 'AI 설정 탭에서 AI를 연결한 뒤 다시 수집해 주세요.'

/**
 * Why collecting must not start, or null when AI scoring can run. Collection needs AI: without it nothing judges
 * the postings. A local server is probed, since a valid address alone says nothing about whether it answers;
 * a hosted provider is only checked for a key, so the check never spends the user's quota.
 */
export async function aiBlockReason(
  settings: AiSettings,
  probeLocal: (endpoint: string | undefined, model: string) => Promise<LocalSetupState>,
): Promise<string | null> {
  const provider = resolvedProvider(settings)
  if (!aiEnabled(settings)) {
    if (provider === 'local') return `로컬 AI 서버 주소가 올바르지 않아 수집할 수 없습니다. ${GO_TO_SETTINGS}`
    const name = provider === 'exaone' ? 'EXAONE' : 'Gemini'
    return `AI 채점이 설정되지 않아 수집할 수 없습니다 (${name} API 키 없음). ${GO_TO_SETTINGS}`
  }
  if (provider !== 'local') return null

  const state = await probeLocal(settings.localEndpoint, settings.model)
  switch (state.kind) {
    case 'ready':
      return state.modelInstalled
        ? null
        : `로컬 AI 모델 "${settings.model}"이 설치되어 있지 않아 수집할 수 없습니다. AI 설정 탭의 로컬 AI 도우미에서 모델을 설치해 주세요.`
    case 'offline':
      return `로컬 AI 서버에 연결할 수 없어 수집할 수 없습니다 (${state.detail}). Ollama를 실행하거나 ${GO_TO_SETTINGS}`
    case 'corsBlocked':
      return '로컬 AI 서버가 확장 프로그램 접근을 막고 있어 수집할 수 없습니다. 환경 변수 OLLAMA_ORIGINS=* 를 설정하고 Ollama를 다시 실행해 주세요.'
    case 'invalidUrl':
      return `로컬 AI 서버 주소가 올바르지 않아 수집할 수 없습니다. ${GO_TO_SETTINGS}`
  }
}
