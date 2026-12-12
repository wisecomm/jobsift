import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { LOCAL_DEFAULT_ENDPOINT, LOCAL_DEFAULT_MODEL } from '../src/ai/constants'
import { extractResumeCriteria, parseResumeAnswer, prepareResumeText, redactResume } from '../src/ai/resume'
import { docxToText, docxXmlToText } from '../src/page/resumeText'
import type { AiSettings } from '../src/shared/types'

const settings = (over: Partial<AiSettings> = {}): AiSettings => ({
  provider: 'local',
  apiKey: '',
  model: LOCAL_DEFAULT_MODEL,
  localEndpoint: LOCAL_DEFAULT_ENDPOINT,
  minScore: 60,
  ...over,
})

const jsonRes = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

function capture(respond: () => Response) {
  const bodies: Record<string, unknown>[] = []
  return {
    bodies,
    fetch: async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
      return respond()
    },
  }
}

const answer = JSON.stringify({
  keywords: ['전산', '정보시스템', '전산'],
  career: 'experienced',
  employmentTypes: ['contract', 'other', 'weekly'],
  description: '정보시스템 운영과 유지보수를 하고 싶습니다.',
})

describe('redactResume', () => {
  it('masks e-mail, phone and resident registration numbers but keeps years and dates', () => {
    const text = '홍길동 hong.gd@example.co.kr 010-1234-5678 (02) 123-4567 +82 10 9876 5432 900101-1234567 2019.03~2023.02 경력 4년'
    const redacted = redactResume(text)
    expect(redacted).not.toMatch(/example|1234-5678|123-4567|9876|1234567/)
    expect(redacted).toContain('[이메일]')
    expect(redacted).toContain('[주민번호]')
    expect(redacted).toContain('2019.03~2023.02 경력 4년')
  })
})

describe('prepareResumeText', () => {
  it('gives the local model a shorter slice than the hosted providers', () => {
    const long = '가'.repeat(30_000)
    expect(prepareResumeText(long, 'local')).toEqual({ text: '가'.repeat(4_000), truncated: true })
    expect(prepareResumeText(long, 'gemini').text).toHaveLength(20_000)
    expect(prepareResumeText('  짧은\n\n  이력서  ', 'local')).toEqual({ text: '짧은\n이력서', truncated: false })
  })
})

describe('parseResumeAnswer', () => {
  it('reads a fenced object, drops duplicate keywords and unknown employment types', () => {
    const result = parseResumeAnswer(`설명입니다\n\`\`\`json\n${answer}\n\`\`\``)
    expect(result).toEqual({
      kind: 'ok',
      criteria: { keywords: ['전산', '정보시스템'], career: 'experienced', employmentTypes: ['contract'], description: '정보시스템 운영과 유지보수를 하고 싶습니다.' },
    })
  })

  it('falls back to "any" for an unknown career and rejects an answer with nothing usable', () => {
    const ok = parseResumeAnswer('{"keywords":["회계"],"career":"senior","employmentTypes":[],"description":""}')
    expect(ok.kind === 'ok' && ok.criteria.career).toBe('any')
    expect(parseResumeAnswer('{"keywords":[],"career":"new","employmentTypes":[],"description":" "}').kind).toBe('error')
    expect(parseResumeAnswer('JSON이 아닙니다').kind).toBe('error')
  })
})

describe('extractResumeCriteria', () => {
  it('sends the redacted resume to the local model and returns the criteria', async () => {
    const fake = capture(() => jsonRes({ choices: [{ finish_reason: 'stop', message: { content: answer } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    const result = await extractResumeCriteria(settings(), '연락처 010-1111-2222\n전산 경력 5년', { fetch: fake.fetch })

    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.criteria.keywords).toEqual(['전산', '정보시스템'])
    expect(result.truncated).toBe(false)
    expect(result.usage?.totalTokens).toBe(15)
    const sent = JSON.stringify(fake.bodies[0])
    expect(sent).toContain('전산 경력 5년')
    expect(sent).not.toContain('1111-2222')
  })

  it('asks Gemini for the answer shape with a JSON schema', async () => {
    const fake = capture(() =>
      jsonRes({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: answer }] }] }),
    )
    const result = await extractResumeCriteria(settings({ provider: 'gemini', apiKey: 'k', model: 'gemini-x' }), '전산 경력', { fetch: fake.fetch })
    expect(result.kind).toBe('ok')
    expect(fake.bodies[0]).toMatchObject({ response_format: { mime_type: 'application/json', schema: { type: 'object' } } })
  })
})

describe('DOCX text', () => {
  const xml =
    '<w:document><w:body>' +
    '<w:p><w:r><w:t>경력 요약</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t xml:space="preserve">전산 </w:t></w:r><w:r><w:t>&amp; 정보시스템</w:t></w:r><w:r><w:tab/><w:t>5년</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>표 안의 글</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
    '<w:p></w:p>' +
    '</w:body></w:document>'

  it('keeps one line per paragraph, table cells included', () => {
    expect(docxXmlToText(xml)).toBe('경력 요약\n전산 & 정보시스템 5년\n표 안의 글')
  })

  it('reads word/document.xml out of the zip and refuses a file that is not one', () => {
    const docx = zipSync({ 'word/document.xml': strToU8(xml), '[Content_Types].xml': strToU8('<Types/>') })
    expect(docxToText(docx)).toBe('경력 요약\n전산 & 정보시스템 5년\n표 안의 글')
    expect(() => docxToText(strToU8('not a zip'))).toThrow('DOCX 파일을 열 수 없습니다')
  })
})
