import { describe, expect, it } from 'vitest'
import { LOCAL_DEFAULT_ENDPOINT, LOCAL_DEFAULT_MODEL } from '../src/ai/constants'
import { aiBlockReason } from '../src/ai/readiness'
import type { AiSettings, LocalSetupState } from '../src/shared/types'

const local = (over: Partial<AiSettings> = {}): AiSettings => ({
  provider: 'local',
  apiKey: '',
  model: LOCAL_DEFAULT_MODEL,
  localEndpoint: LOCAL_DEFAULT_ENDPOINT,
  minScore: 60,
  ...over,
})

const probe = (state: LocalSetupState) => {
  const calls: string[] = []
  return { calls, fn: async (_endpoint: string | undefined, model: string) => (calls.push(model), state) }
}

const ready = (modelInstalled: boolean): LocalSetupState => ({ kind: 'ready', endpoint: LOCAL_DEFAULT_ENDPOINT, isOllama: true, models: [], modelInstalled })

describe('aiBlockReason', () => {
  it('lets collecting start once the local model is installed and answering', async () => {
    const p = probe(ready(true))
    expect(await aiBlockReason(local(), p.fn)).toBeNull()
    expect(p.calls).toEqual([LOCAL_DEFAULT_MODEL])
  })

  it('refuses when the local server is down, blocks the extension, or lacks the model', async () => {
    expect(await aiBlockReason(local(), probe({ kind: 'offline', endpoint: '', detail: '서버가 실행 중이지 않습니다' }).fn)).toContain('연결할 수 없어 수집할 수 없습니다')
    expect(await aiBlockReason(local(), probe({ kind: 'corsBlocked', endpoint: '' }).fn)).toContain('OLLAMA_ORIGINS')
    expect(await aiBlockReason(local(), probe(ready(false)).fn)).toContain(`"${LOCAL_DEFAULT_MODEL}"이 설치되어 있지 않아`)
  })

  it('refuses a hosted provider without a key, and never probes or calls it with one', async () => {
    const p = probe(ready(true))
    expect(await aiBlockReason(local({ provider: 'gemini', apiKey: '' }), p.fn)).toContain('Gemini API 키 없음')
    expect(await aiBlockReason(local({ provider: 'exaone', apiKey: '' }), p.fn)).toContain('EXAONE API 키 없음')
    expect(await aiBlockReason(local({ provider: 'exaone', apiKey: 'key' }), p.fn)).toBeNull()
    expect(p.calls).toEqual([])
  })
})
