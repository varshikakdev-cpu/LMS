import zlib from 'node:zlib'
import { sanitizeRetrievedChunkText } from '@/lib/ai/rag/security'

export const MAX_SOURCE_DOC_BYTES = 5 * 1024 * 1024 // 5 MB
export const MAX_EXTRACTED_CHARS = 24_000

export interface ExtractedDocumentResult {
  ok: boolean
  text?: string
  fileName?: string
  charCount?: number
  errorCode?: 'UNSUPPORTED_TYPE' | 'FILE_TOO_LARGE' | 'OCR_REQUIRED' | 'EMPTY_DOCUMENT'
  error?: string
}

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
}

function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1')
  const chunks: string[] = []

  // Extract from FlateDecode streams when present
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  let match: RegExpExecArray | null
  while ((match = streamRegex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1')
    let decoded = ''
    try {
      decoded = zlib.inflateSync(streamBytes).toString('utf8')
    } catch {
      decoded = streamBytes.toString('utf8')
    }

    const textOps = decoded.match(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g) ?? []
    for (const op of textOps) {
      const inner = op.replace(/^\(/, '').replace(/\)\s*Tj$/, '')
      const cleaned = decodePdfLiteralString(inner).trim()
      if (cleaned) chunks.push(cleaned)
    }

    const tjArrayOps = decoded.match(/\[([\s\S]*?)\]\s*TJ/g) ?? []
    for (const arrOp of tjArrayOps) {
      const parts = arrOp.match(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g) ?? []
      const joined = parts
        .map((p) => decodePdfLiteralString(p.slice(1, -1)))
        .join('')
        .trim()
      if (joined) chunks.push(joined)
    }
  }

  return chunks.join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * Safely extracts and sanitizes plain text from uploaded TXT, Markdown, or
 * text-based PDF documents. Rejects scanned image-only PDFs with OCR_REQUIRED.
 */
export async function extractSourceDocumentText(file: {
  name: string
  type: string
  size: number
  arrayBuffer: () => Promise<ArrayBuffer>
}): Promise<ExtractedDocumentResult> {
  if (file.size > MAX_SOURCE_DOC_BYTES) {
    return {
      ok: false,
      errorCode: 'FILE_TOO_LARGE',
      error: 'Source document exceeds the 5 MB limit.',
    }
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const isText = ext === 'txt' || ext === 'md' || ext === 'markdown' || file.type === 'text/plain' || file.type === 'text/markdown'
  const isPdf = ext === 'pdf' || file.type === 'application/pdf'

  if (!isText && !isPdf) {
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_TYPE',
      error: 'Unsupported file type. Upload a text-based PDF, Markdown (.md), or TXT file.',
    }
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  let extracted = ''

  if (isText) {
    extracted = buffer.toString('utf8').trim()
  } else {
    extracted = extractTextFromPdfBuffer(buffer)
    if (extracted.length < 40) {
      return {
        ok: false,
        errorCode: 'OCR_REQUIRED',
        error:
          'This PDF appears to contain scanned images with no extractable text. Please upload a text-based PDF, Markdown (.md), or TXT file.',
      }
    }
  }

  if (!extracted) {
    return {
      ok: false,
      errorCode: 'EMPTY_DOCUMENT',
      error: 'The uploaded document is empty.',
    }
  }

  const sanitized = sanitizeRetrievedChunkText(extracted, MAX_EXTRACTED_CHARS)
  return {
    ok: true,
    text: sanitized,
    fileName: file.name,
    charCount: sanitized.length,
  }
}
