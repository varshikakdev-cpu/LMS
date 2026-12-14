'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  IconMicrophone,
  IconMicrophoneOff,
  IconPlayerStop,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  getSpeechRecognitionConstructor,
  getVoiceLangTag,
  isSpeechSynthesisSupported,
  sanitizeTextForSpeech,
  type BrowserSpeechRecognition,
} from '@/lib/ai/voice-speech'

export function useAristotleVoice(params: {
  locale?: string
  onTranscript: (text: string) => void
  disabled?: boolean
}) {
  const { locale, onTranscript, disabled = false } = params
  const [isListening, setIsListening] = useState(false)
  const [autoSpeak, setAutoSpeak] = useState(false)
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null)
  const [sttSupported, setSttSupported] = useState(false)
  const [ttsSupported, setTtsSupported] = useState(false)

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const onTranscriptRef = useRef(onTranscript)
  onTranscriptRef.current = onTranscript

  useEffect(() => {
    setSttSupported(getSpeechRecognitionConstructor() !== null)
    setTtsSupported(isSpeechSynthesisSupported())
  }, [])

  const stopSpeaking = useCallback(() => {
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel()
    }
    setSpeakingMessageId(null)
  }, [])

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null
    }
    setIsListening(false)
  }, [])

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort()
        } catch {
          // ignore cleanup errors
        }
      }
      if (isSpeechSynthesisSupported()) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  const speakText = useCallback(
    (messageId: string, markdownText: string) => {
      if (!isSpeechSynthesisSupported()) {
        toast.info('Voice playback is not supported in this browser.')
        return
      }

      if (speakingMessageId === messageId) {
        stopSpeaking()
        return
      }

      const cleaned = sanitizeTextForSpeech(markdownText)
      if (!cleaned) return

      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(cleaned)
      utterance.lang = getVoiceLangTag(locale)
      utterance.rate = 1
      utterance.onend = () => {
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr))
      }
      utterance.onerror = () => {
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr))
      }

      setSpeakingMessageId(messageId)
      window.speechSynthesis.speak(utterance)
    },
    [locale, speakingMessageId, stopSpeaking],
  )

  const toggleListening = useCallback(() => {
    if (disabled) return

    if (isListening) {
      stopListening()
      return
    }

    const Ctor = getSpeechRecognitionConstructor()
    if (!Ctor) {
      toast.info('Voice input is not supported in this browser. You can type your question instead.')
      return
    }

    stopSpeaking()

    try {
      const recognition = new Ctor()
      recognition.lang = getVoiceLangTag(locale)
      recognition.interimResults = false
      recognition.continuous = false
      recognition.maxAlternatives = 1

      recognition.onresult = (event) => {
        const result = event.results?.[0]?.[0]?.transcript?.trim()
        if (result) {
          onTranscriptRef.current(result)
        }
      }

      recognition.onerror = (event) => {
        setIsListening(false)
        recognitionRef.current = null
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          toast.error('Microphone permission is required for voice input.')
        } else if (event?.error && event.error !== 'aborted' && event.error !== 'no-speech') {
          toast.error('Could not capture voice input. Please try again.')
        }
      }

      recognition.onend = () => {
        setIsListening(false)
        recognitionRef.current = null
      }

      recognitionRef.current = recognition
      setIsListening(true)
      recognition.start()
    } catch {
      setIsListening(false)
      recognitionRef.current = null
      toast.error('Unable to start microphone.')
    }
  }, [disabled, isListening, locale, stopListening, stopSpeaking])

  return {
    isListening,
    autoSpeak,
    setAutoSpeak,
    speakingMessageId,
    sttSupported,
    ttsSupported,
    toggleListening,
    stopListening,
    speakText,
    stopSpeaking,
  }
}

export function AristotleVoiceInputButton(props: {
  isListening: boolean
  disabled?: boolean
  supported: boolean
  onToggle: () => void
}) {
  const { isListening, disabled, supported, onToggle } = props

  return (
    <Button
      type="button"
      variant={isListening ? 'destructive' : 'ghost'}
      size="icon-sm"
      disabled={disabled}
      onClick={onToggle}
      data-testid="aristotle-voice-mic"
      aria-label={isListening ? 'Stop voice input' : 'Speak question'}
      title={
        supported
          ? isListening
            ? 'Stop listening'
            : 'Ask with voice'
          : 'Voice input (browser support required)'
      }
      className={cn(
        'h-7 w-7 rounded-md',
        isListening && 'animate-pulse',
      )}
    >
      {isListening ? (
        <IconMicrophoneOff className="h-3.5 w-3.5" />
      ) : (
        <IconMicrophone className="h-3.5 w-3.5" />
      )}
    </Button>
  )
}

export function AristotleVoiceAutoReadToggle(props: {
  autoSpeak: boolean
  supported: boolean
  onToggle: () => void
}) {
  const { autoSpeak, supported, onToggle } = props
  if (!supported) return null

  return (
    <Button
      type="button"
      variant={autoSpeak ? 'secondary' : 'ghost'}
      size="sm"
      onClick={onToggle}
      data-testid="aristotle-voice-autoread"
      aria-pressed={autoSpeak}
      title={autoSpeak ? 'Auto-read responses: On' : 'Auto-read responses: Off'}
      className="h-7 gap-1 px-2 text-xs"
    >
      {autoSpeak ? (
        <IconVolume className="h-3.5 w-3.5" />
      ) : (
        <IconVolumeOff className="h-3.5 w-3.5" />
      )}
      <span className="hidden sm:inline">{autoSpeak ? 'Voice On' : 'Voice'}</span>
    </Button>
  )
}

export function AristotleSpeakMessageButton(props: {
  isSpeaking: boolean
  supported: boolean
  onClick: () => void
}) {
  const { isSpeaking, supported, onClick } = props
  if (!supported) return null

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={onClick}
      data-testid="aristotle-voice-speak-message"
      className="mt-1 h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
      aria-label={isSpeaking ? 'Stop reading response' : 'Listen to response'}
    >
      {isSpeaking ? (
        <>
          <IconPlayerStop className="h-3 w-3" />
          <span>Stop</span>
        </>
      ) : (
        <>
          <IconVolume className="h-3 w-3" />
          <span>Listen</span>
        </>
      )}
    </Button>
  )
}
