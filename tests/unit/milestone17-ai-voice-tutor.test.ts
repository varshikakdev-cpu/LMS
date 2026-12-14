import { describe, expect, it } from 'vitest'
import {
  getSpeechRecognitionConstructor,
  getVoiceLangTag,
  isSpeechSynthesisSupported,
  sanitizeTextForSpeech,
} from '@/lib/ai/voice-speech'

describe('Milestone 17 — AI Voice Tutor', () => {
  it('maps supported locales to BCP-47 speech tags with safe fallback', () => {
    expect(getVoiceLangTag('en')).toBe('en-US')
    expect(getVoiceLangTag('ta')).toBe('ta-IN')
    expect(getVoiceLangTag('es-MX')).toBe('es-ES')
    expect(getVoiceLangTag(undefined)).toBe('en-US')
    expect(getVoiceLangTag('fr')).toBe('en-US')
  })

  it('sanitizes markdown responses into clean bounded spoken text', () => {
    const markdown = [
      '## Key Concept',
      '',
      '**Photosynthesis** converts light into *chemical energy*.',
      '',
      '- Step 1: Light absorption',
      '- Step 2: [Read more](https://hottn.com/lessons/1)',
      '',
      '```ts',
      'const secret = 123',
      '```',
      '',
      'Use `chlorophyll` in https://example.com/docs.',
    ].join('\n')

    const cleaned = sanitizeTextForSpeech(markdown)
    expect(cleaned).not.toContain('##')
    expect(cleaned).not.toContain('**')
    expect(cleaned).not.toContain('https://')
    expect(cleaned).not.toContain('const secret = 123')
    expect(cleaned).toContain('Photosynthesis converts light into chemical energy.')
    expect(cleaned).toContain('Read more')
    expect(cleaned).toContain('code snippet omitted.')
    expect(cleaned).toContain('Use chlorophyll in')

    const capped = sanitizeTextForSpeech('a '.repeat(200), 50)
    expect(capped.length).toBeLessThanOrEqual(53)
    expect(capped.endsWith('...')).toBe(true)
  })

  it('detects missing browser speech APIs safely in non-browser environments', () => {
    expect(getSpeechRecognitionConstructor()).toBeNull()
    expect(isSpeechSynthesisSupported()).toBe(false)
  })
})
