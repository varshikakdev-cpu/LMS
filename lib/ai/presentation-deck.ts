import { z } from 'zod'

export const presentationSlideSchema = z.object({
  slideNumber: z.number().int().min(1).max(12),
  title: z.string().min(3).max(120),
  bulletPoints: z.array(z.string().min(2).max(200)).min(2).max(5),
  visualCue: z.string().min(5).max(240),
  narrationScript: z.string().min(20).max(1200),
  durationSeconds: z.number().int().min(15).max(300),
})

export const presentationDeckSchema = z.object({
  deckTitle: z.string().min(3).max(140),
  targetAudience: z.string().min(2).max(120),
  language: z.enum(['en', 'es', 'ta']),
  totalMinutes: z.number().int().min(1).max(90),
  slides: z.array(presentationSlideSchema).min(3).max(10),
})

export type PresentationSlide = z.infer<typeof presentationSlideSchema>
export type PresentationDeck = z.infer<typeof presentationDeckSchema>

export function buildFallbackPresentationDeck(input: {
  topic: string
  audience: string
  language: 'en' | 'es' | 'ta'
  slideCount: number
}): PresentationDeck {
  const count = Math.min(8, Math.max(4, input.slideCount))
  const topic = input.topic.trim()
  const slides: PresentationSlide[] = Array.from({ length: count }, (_, idx) => {
    const num = idx + 1
    if (num === 1) {
      return {
        slideNumber: 1,
        title: `${topic} — Introduction`,
        bulletPoints: [
          `What ${topic} covers and why it matters`,
          `Audience: ${input.audience}`,
          'Key learning outcomes for this session',
        ],
        visualCue: 'Title card with course topic badge and 3 learning objective icons',
        narrationScript: `Welcome to this lesson on ${topic}. In the next few minutes, we will break down the core concepts clearly for ${input.audience} and walk through practical examples you can apply right away.`,
        durationSeconds: 45,
      }
    }
    if (num === count) {
      return {
        slideNumber: num,
        title: 'Summary & Next Practice Steps',
        bulletPoints: [
          `Review the core principles of ${topic}`,
          'Apply the concept in a short guided exercise',
          'Check your understanding with Aristotle AI Tutor',
        ],
        visualCue: 'Recap checklist graphic with call-to-action to complete lesson practice',
        narrationScript: `To wrap up ${topic}, review the main takeaways on this slide and try the practice exercise next. If anything feels unclear, ask Aristotle for a step-by-step example.`,
        durationSeconds: 45,
      }
    }
    return {
      slideNumber: num,
      title: `${topic} — Core Concept ${num - 1}`,
      bulletPoints: [
        `Key principle #${num - 1} explained simply`,
        'Common mistake to avoid',
        'Real-world classroom or workplace example',
      ],
      visualCue: `Split diagram showing concept ${num - 1} workflow on left and example on right`,
      narrationScript: `Now let us examine core concept ${num - 1} of ${topic}. Focus on how each step connects to the overall goal, and pay attention to the practical example highlighted on screen.`,
      durationSeconds: 60,
    }
  })

  const totalSeconds = slides.reduce((sum, s) => sum + s.durationSeconds, 0)
  return {
    deckTitle: `${topic} — Educational Slide & Video Deck`,
    targetAudience: input.audience,
    language: input.language,
    totalMinutes: Math.max(1, Math.round(totalSeconds / 60)),
    slides,
  }
}

/**
 * Formats an approved slide deck + narrator script into clean Markdown
 * suitable for saving into a draft lesson or downloading as `.md`.
 */
export function formatPresentationDeckAsMarkdown(deck: PresentationDeck): string {
  const lines: string[] = [
    `# ${deck.deckTitle}`,
    '',
    `**Audience:** ${deck.targetAudience} | **Estimated Video Duration:** ~${deck.totalMinutes} min | **Language:** ${deck.language.toUpperCase()}`,
    '',
  ]

  for (const slide of deck.slides) {
    lines.push(`## Slide ${slide.slideNumber}: ${slide.title} (${slide.durationSeconds}s)`)
    lines.push('')
    for (const bullet of slide.bulletPoints) {
      lines.push(`- ${bullet}`)
    }
    lines.push('')
    lines.push(`**Visual Cue:** ${slide.visualCue}`)
    lines.push('')
    lines.push(`> **Narrator Script:** ${slide.narrationScript}`)
    lines.push('')
  }

  return lines.join('\n').trim()
}
