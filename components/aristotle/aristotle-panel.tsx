'use client'

import { useAristotle, useAristotleOptional } from './aristotle-provider'
import type { ComponentProps } from 'react'
import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { IconX, IconRotateClockwise2, IconHistory, IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
    Conversation,
    ConversationContent,
    ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import {
    Message,
    MessageContent,
    MessageResponse,
} from '@/components/ai-elements/message'
import {
    PromptInput,
    PromptInputBody,
    PromptInputFooter,
    PromptInputSubmit,
    PromptInputTextarea,
    PromptInputProvider,
    PromptInputTools,
    usePromptInputController,
} from '@/components/ai-elements/prompt-input'
import {
    ChatAttachButton,
    ChatAttachmentsPreview,
    useChatAttachmentInputProps,
} from '@/components/ai/chat-attachments'
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { useLocale, useTranslations } from 'next-intl'
import type { AristotleGuidedAction } from '@/lib/ai/aristotle-modes'
import {
    AristotleCitationList,
    AristotleGuidedActions,
    AristotleModeSelector,
    AristotlePrivacyNotice,
    AristotleSimulatedBanner,
    AristotleTurnControls,
} from './aristotle-tutor-controls'
import { useAristotleGuardedChat } from './use-aristotle-guarded-chat'
import {
    AristotleSpeakMessageButton,
    AristotleVoiceAutoReadToggle,
    AristotleVoiceInputButton,
    useAristotleVoice,
} from './aristotle-voice-controls'

function InnerAristotlePanel() {
    const { isOpen, close, courseId, contextPage, contextLabel, personaName } = useAristotle()
    const [isRestarting, setIsRestarting] = useState(false)
    const [showHistory, setShowHistory] = useState(false)
    const { textInput } = usePromptInputController()
    const locale = useLocale()
    const t = useTranslations('aristotle')

    // Close on Escape
    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (e.key === 'Escape' && isOpen) close()
    }, [isOpen, close])

    useEffect(() => {
        document.addEventListener('keydown', handleKeyDown)
        return () => document.removeEventListener('keydown', handleKeyDown)
    }, [handleKeyDown])

    // Prevent body scroll when panel is open on mobile
    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = 'hidden'
        } else {
            document.body.style.overflow = ''
        }
        return () => { document.body.style.overflow = '' }
    }, [isOpen])

    const contextSuggestions = contextPage?.includes('/lessons/')
        ? [t('suggestions.explainConcept'), t('suggestions.practiceThis'), t('suggestions.connectCourse')]
        : contextPage?.includes('/exercises/')
            ? [t('suggestions.guideMe'), t('suggestions.explainApproach'), t('suggestions.whatConcept')]
            : [t('suggestions.studyNext'), t('suggestions.practiceQuiz'), t('suggestions.summarizeLearned')]

    const {
        mode,
        setMode,
        hintLevel,
        sessions,
        messages,
        isLoading,
        isSimulated,
        budgetNotice,
        canRetry,
        sendTurn,
        cancel,
        retryLastTurn,
        resetSession,
        refreshSessions,
        loadSession,
        deleteSession,
    } = useAristotleGuardedChat({ courseId, contextPage })

    const displayName = personaName || t('name')
    const attachmentInputProps = useChatAttachmentInputProps()
    const lastAutoSpokenIdRef = useRef<string | null>(null)

    const voice = useAristotleVoice({
        locale,
        disabled: isLoading,
        onTranscript: (spoken) => {
            void sendTurn(spoken)
        },
    })

    useEffect(() => {
        if (!isOpen) {
            voice.stopSpeaking()
            voice.stopListening()
        }
    }, [isOpen, voice.stopListening, voice.stopSpeaking])

    useEffect(() => {
        if (!voice.autoSpeak || isLoading) return
        const latest = messages[messages.length - 1]
        if (
            latest &&
            latest.role === 'assistant' &&
            latest.text &&
            lastAutoSpokenIdRef.current !== latest.id
        ) {
            lastAutoSpokenIdRef.current = latest.id
            voice.speakText(latest.id, latest.text)
        }
    }, [isLoading, messages, voice.autoSpeak, voice.speakText])

    const handleFormSubmit = async (payload: { text?: string }) => {
        const query = payload?.text?.trim() || ''
        if (!query) return
        textInput.clear()
        await sendTurn(query)
    }

    const handleSuggestionClick = (suggestion: string) => {
        void sendTurn(suggestion)
    }

    const handleGuidedAction = (action: AristotleGuidedAction) => {
        void sendTurn(t(`guidedActions.${action}`), { guidedAction: action })
    }

    const handleNewSession = async () => {
        setIsRestarting(true)
        try {
            const res = await fetch('/api/chat/aristotle/restart', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ courseId: String(courseId) }),
            })
            if (res.ok) {
                resetSession()
                toast.success(t('toast.newSession'))
            } else {
                toast.error(t('toast.newSessionFailed'))
            }
        } catch {
            toast.error(t('toast.newSessionError'))
        } finally {
            setIsRestarting(false)
        }
    }

    return (
        <>
            {/* Overlay — mobile only */}
            {isOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/25 sm:bg-transparent sm:pointer-events-none transition-opacity"
                    onClick={close}
                    aria-hidden
                />
            )}

            <div
                className={cn(
                    'fixed top-0 right-0 z-50 h-full w-full sm:w-[420px] border-l bg-background shadow-2xl transition-transform duration-200 ease-out flex flex-col',
                    isOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
                )}
                role="dialog"
                aria-label={displayName}
                aria-hidden={!isOpen}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xl leading-none" aria-hidden>&#966;</span>
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold leading-none">{displayName}</h3>
                            {contextLabel ? (
                                <p className="text-[11px] text-muted-foreground mt-0.5 truncate max-w-[220px]">
                                    {contextLabel}
                                </p>
                            ) : (
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                    {isLoading ? t('thinking') : t('subtitle')}
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-1">
                        <AristotleVoiceAutoReadToggle
                            autoSpeak={voice.autoSpeak}
                            supported={voice.ttsSupported}
                            onToggle={() => {
                                if (voice.autoSpeak) voice.stopSpeaking()
                                voice.setAutoSpeak((v) => !v)
                            }}
                        />
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={() => {
                                const next = !showHistory
                                setShowHistory(next)
                                if (next) void refreshSessions()
                            }}
                            aria-label="Conversation history"
                            title="Conversation history"
                        >
                            <IconHistory className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={handleNewSession}
                            disabled={isRestarting || isLoading}
                            aria-label={t('newSession')}
                        >
                            <IconRotateClockwise2 className={cn('h-3.5 w-3.5', isRestarting && 'animate-spin')} />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={close}
                            aria-label={t('close')}
                        >
                            <IconX className="h-3.5 w-3.5" />
                        </Button>
                    </div>
                </div>

                <AristotleModeSelector mode={mode} onChange={setMode} disabled={isLoading} />
                <AristotlePrivacyNotice />
                <AristotleSimulatedBanner visible={isSimulated} />

                {showHistory && (
                    <div className="mx-4 mt-2 max-h-44 overflow-y-auto rounded-md border border-border bg-muted/40 p-2 space-y-1">
                        <div className="text-[11px] font-semibold text-muted-foreground px-1">
                            Past Conversations
                        </div>
                        {sessions.length === 0 ? (
                            <p className="text-xs text-muted-foreground px-1 py-2">No saved conversations yet.</p>
                        ) : (
                            sessions.map((s) => (
                                <div key={s.session_id} className="flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-muted">
                                    <button
                                        type="button"
                                        className="min-w-0 flex-1 text-left text-xs truncate text-foreground"
                                        onClick={() => {
                                            void loadSession(s.session_id)
                                            setShowHistory(false)
                                        }}
                                    >
                                        {s.summary || 'Study conversation'}
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Delete conversation"
                                        className="text-muted-foreground hover:text-destructive p-1"
                                        onClick={() => void deleteSession(s.session_id)}
                                    >
                                        <IconTrash className="h-3 w-3" />
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                )}

                {budgetNotice && (
                    <div
                        role="alert"
                        data-testid="aristotle-budget-notice"
                        className="mx-4 mt-2 rounded-md border border-border bg-muted px-3 py-2 text-xs text-destructive"
                    >
                        {budgetNotice}
                    </div>
                )}

                {/* Messages */}
                <Conversation>
                    <ConversationContent>
                        {messages.length === 0 && (
                            <div className="flex flex-col items-start p-6 text-muted-foreground">
                                <p className="text-sm leading-relaxed">
                                    {t('emptyPanel')}
                                </p>
                            </div>
                        )}

                        {messages.map((message) => (
                            <Message key={message.id} from={message.role as ComponentProps<typeof Message>['from']}>
                                <MessageContent>
                                    <MessageResponse>{message.text}</MessageResponse>
                                    {message.role === 'assistant' && (
                                        <>
                                            <AristotleSpeakMessageButton
                                                isSpeaking={voice.speakingMessageId === message.id}
                                                supported={voice.ttsSupported}
                                                onClick={() => voice.speakText(message.id, message.text)}
                                            />
                                            <AristotleCitationList
                                                citations={message.citations}
                                                retrievalStatus={message.retrievalStatus}
                                            />
                                        </>
                                    )}
                                </MessageContent>
                            </Message>
                        ))}

                        {isLoading && (
                            <Message from="assistant">
                                <MessageContent>
                                    <Shimmer className="text-sm">{t('thinking')}</Shimmer>
                                </MessageContent>
                            </Message>
                        )}
                    </ConversationContent>
                    <ConversationScrollButton />
                </Conversation>

                {/* Input */}
                <div className="grid shrink-0 gap-2 pt-2 bg-background border-t">
                    <AristotleGuidedActions
                        onSelect={handleGuidedAction}
                        hintLevel={hintLevel}
                        disabled={isLoading}
                    />

                    {messages.length === 0 && (
                        <Suggestions className="px-4">
                            {contextSuggestions.map((suggestion) => (
                                <Suggestion
                                    key={suggestion}
                                    onClick={() => handleSuggestionClick(suggestion)}
                                    suggestion={suggestion}
                                />
                            ))}
                        </Suggestions>
                    )}

                    <div className="w-full px-4 pb-4">
                        <PromptInput onSubmit={handleFormSubmit} {...attachmentInputProps}>
                            <ChatAttachmentsPreview />
                            <PromptInputBody>
                                <PromptInputTextarea
                                    placeholder={t('placeholder')}
                                    className="min-h-[48px] text-base sm:text-sm"
                                />
                            </PromptInputBody>
                            <PromptInputFooter>
                                <PromptInputTools>
                                    <ChatAttachButton />
                                    <AristotleVoiceInputButton
                                        isListening={voice.isListening}
                                        disabled={isLoading}
                                        supported={voice.sttSupported}
                                        onToggle={voice.toggleListening}
                                    />
                                    <AristotleTurnControls
                                        isLoading={isLoading}
                                        canRetry={canRetry}
                                        onCancel={() => {
                                            voice.stopSpeaking()
                                            cancel()
                                        }}
                                        onRetry={retryLastTurn}
                                    />
                                </PromptInputTools>
                                <PromptInputSubmit status={isLoading ? 'submitted' : 'ready'} />
                            </PromptInputFooter>
                        </PromptInput>
                    </div>
                </div>
            </div>
        </>
    )
}

export function AristotlePanel() {
    const aristotle = useAristotleOptional()
    if (!aristotle?.isEnabled) return null

    return (
        <PromptInputProvider>
            <InnerAristotlePanel />
        </PromptInputProvider>
    )
}
