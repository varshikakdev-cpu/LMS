'use client'

import type { ComponentProps } from 'react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconRotateClockwise2, IconHistory } from '@tabler/icons-react'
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
import { SessionList } from './session-list'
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

interface AristotleStudyTabProps {
    courseId: number
}

function InnerStudyTab({ courseId }: AristotleStudyTabProps) {
    const [isRestarting, setIsRestarting] = useState(false)
    const [showSessions, setShowSessions] = useState(false)
    const { textInput } = usePromptInputController()
    const locale = useLocale()
    const t = useTranslations('aristotle')

    const suggestions = [
        t('suggestions.practiceQuiz'),
        t('suggestions.reviewExam'),
        t('suggestions.explainHardest'),
        t('suggestions.studyPlan'),
    ]

    const {
        mode,
        setMode,
        hintLevel,
        messages,
        isLoading,
        isSimulated,
        budgetNotice,
        canRetry,
        sendTurn,
        cancel,
        retryLastTurn,
        resetSession,
    } = useAristotleGuardedChat({ courseId })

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
        <div className="flex min-h-[600px] rounded-xl border overflow-hidden bg-background">
            {/* Sessions sidebar (desktop) */}
            <div className={cn(
                'hidden md:flex flex-col w-64 border-r shrink-0',
                showSessions && 'flex'
            )}>
                <div className="flex items-center justify-between px-4 py-2.5 border-b">
                    <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('history')}</h3>
                </div>
                <div className="flex-1 overflow-y-auto">
                    <SessionList courseId={courseId} />
                </div>
            </div>

            {/* Main chat area */}
            <div className="flex flex-col flex-1 min-w-0">
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-2.5 border-b shrink-0">
                    <p className="text-sm text-muted-foreground">
                        {isLoading ? t('thinking') : t('studySubtitle')}
                    </p>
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
                            className="h-7 w-7 text-muted-foreground hover:text-foreground md:hidden"
                            onClick={() => setShowSessions(prev => !prev)}
                            aria-label={t('toggleHistory')}
                        >
                            <IconHistory className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                            onClick={handleNewSession}
                            disabled={isRestarting || isLoading}
                        >
                            <IconRotateClockwise2 className={cn('h-3 w-3', isRestarting && 'animate-spin')} />
                            {t('newSession')}
                        </Button>
                    </div>
                </div>

                <AristotleModeSelector mode={mode} onChange={setMode} disabled={isLoading} />
                <AristotlePrivacyNotice />
                <AristotleSimulatedBanner visible={isSimulated} />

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
                                <p className="text-sm leading-relaxed max-w-md">
                                    {t('emptyStudy')}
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
                            {suggestions.map((suggestion) => (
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
        </div>
    )
}

export function AristotleStudyTab({ courseId }: AristotleStudyTabProps) {
    return (
        <PromptInputProvider>
            <InnerStudyTab courseId={courseId} />
        </PromptInputProvider>
    )
}
