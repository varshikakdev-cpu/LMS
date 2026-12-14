export const MAX_SPEECH_CHARS = 1800

const LOCALE_TO_BCP47: Record<string, string> = {
  en: 'en-US',
  ta: 'ta-IN',
  es: 'es-ES',
}

/**
 * Maps an application locale to a BCP-47 speech synthesis / recognition tag.
 */
export function getVoiceLangTag(locale?: string | null): string {
  if (!locale) return 'en-US'
  const normalized = locale.trim().toLowerCase().split('-')[0]
  return LOCALE_TO_BCP47[normalized] ?? 'en-US'
}

/**
 * Converts Markdown tutor responses into clean, bounded plain text suitable
 * for Web Speech API synthesis without reading raw syntax, code blocks, or URLs.
 */
export function sanitizeTextForSpeech(
  markdown: string,
  maxChars: number = MAX_SPEECH_CHARS,
): string {
  if (!markdown) return ''

  let text = markdown
    // Replace fenced code blocks with a brief spoken note
    .replace(/```[\s\S]*?```/g, ' code snippet omitted. ')
    // Inline code -> keep inner text
    .replace(/`([^`]+)`/g, '$1')
    // Markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    // Raw URLs
    .replace(/https?:\/\/\S+/g, '')
    // Headings, blockquotes, list bullets
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    // Emphasis / strikethrough
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    // Collapse whitespace
    .replace(/\s+/g, ' ')
    .trim()

  if (text.length > maxChars) {
    text = `${text.slice(0, maxChars).trimEnd()}...`
  }
  return text
}

export interface BrowserSpeechRecognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

export type SpeechRecognitionCtor = new () => BrowserSpeechRecognition

/**
 * Returns the browser SpeechRecognition constructor when available, or null.
 */
export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

/**
 * Returns true when browser SpeechSynthesis is available.
 */
export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function'
  )
}
