import { unzipSync } from 'fflate'

export const RESUME_ACCEPT = '.txt,.docx,.pdf'
export const UNSUPPORTED_RESUME_MESSAGE = 'TXT, DOCX, PDF 파일만 읽을 수 있습니다. 한글(HWP)이나 DOC 파일은 PDF나 DOCX로 저장한 뒤 다시 골라 주세요.'

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return XML_ENTITIES[entity.toLowerCase()] ?? match
  })
}

/** Reads the body text of `word/document.xml`: one line per paragraph, table cells included. */
export function docxXmlToText(xml: string): string {
  return xml
    .split(/<\/w:p>/)
    .map((paragraph) =>
      paragraph
        .replace(/<w:tab\/>/g, '\t')
        .replace(/<w:(?:br|cr)\/>/g, '\n')
        .match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>|\t|\n/g)
        ?.map((part) => (part === '\t' ? ' ' : part === '\n' ? '\n' : decodeXml(part.replace(/<[^>]+>/g, ''))))
        .join('') ?? '',
    )
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
}

export function docxToText(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: (file) => file.name === 'word/document.xml' })
  } catch {
    throw new Error('DOCX 파일을 열 수 없습니다. 파일이 손상되지 않았는지 확인해 주세요.')
  }
  const xml = files['word/document.xml']
  if (!xml) throw new Error('DOCX 파일에서 본문을 찾지 못했습니다.')
  return docxXmlToText(new TextDecoder().decode(xml))
}

async function pdfToText(bytes: Uint8Array): Promise<string> {
  // Loaded only when a PDF is picked: pdf.js is far larger than the rest of the page.
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data: bytes, cMapUrl: new URL('/cmaps/', location.href).href, cMapPacked: true })
  try {
    const doc = await task.promise
    const pages: string[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent()
      pages.push(
        content.items
          .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
          .join(''),
      )
    }
    return pages.join('\n')
  } finally {
    void task.destroy()
  }
}

/** Returns the resume's plain text, or throws a Korean message the page can show as is. */
export async function readResumeFile(file: File): Promise<string> {
  const ext = file.name.toLowerCase().split('.').pop()
  let text: string
  if (ext === 'txt') text = await file.text()
  else if (ext === 'docx') text = docxToText(new Uint8Array(await file.arrayBuffer()))
  else if (ext === 'pdf') {
    try {
      text = await pdfToText(new Uint8Array(await file.arrayBuffer()))
    } catch {
      throw new Error('PDF 파일을 읽을 수 없습니다. 암호가 걸려 있거나 손상된 파일인지 확인해 주세요.')
    }
  } else throw new Error(UNSUPPORTED_RESUME_MESSAGE)
  if (text.replace(/\s/g, '') === '') {
    throw new Error(
      ext === 'pdf'
        ? 'PDF에서 글자를 찾지 못했습니다. 스캔한 이미지 PDF는 읽을 수 없으니, 글자가 들어 있는 PDF나 DOCX로 저장해 주세요.'
        : '파일에 읽을 글자가 없습니다.',
    )
  }
  return text
}
