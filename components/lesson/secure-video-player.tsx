'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import {
  IconPlayerPlay,
  IconAlertTriangle,
  IconRefresh,
  IconShieldCheck,
  IconMaximize,
  IconClock,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { getLessonVideoPlayback, recordLessonVideoProgress, type VideoPlaybackResult } from '@/app/actions/student/video'
import { isDirectVideoUrl } from '@/lib/storage/lesson-video-upload'
import { resolveVideoEmbed, VIDEO_IFRAME_ALLOW } from '@/lib/video/embed'
import { toast } from 'sonner'

interface SecureVideoPlayerProps {
  courseId: number
  lessonId: number
  onCompleted?: () => void
  className?: string
}

export function SecureVideoPlayer({
  courseId,
  lessonId,
  onCompleted,
  className = '',
}: SecureVideoPlayerProps) {
  const [, startTransition] = useTransition()

  const [playbackData, setPlaybackData] = useState<VideoPlaybackResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [resumeTime, setResumeTime] = useState<number | null>(null)
  const [showResumeBanner, setShowResumeBanner] = useState(false)
  const [isMuted, setIsMuted] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const nativeVideoRef = useRef<HTMLVideoElement>(null)
  const lastProgressRef = useRef<number>(0)
  const hasTriggeredCompleteRef = useRef<boolean>(false)
  const nativePosSavedRef = useRef<number>(0)

  // Fetch signed playback authorization token from server
  useEffect(() => {
    let active = true

    async function authorize() {
      try {
        const res = await getLessonVideoPlayback(courseId, lessonId)
        if (!active) return
        if (!res.success) {
          setError(res.error)
          setIsLoading(false)
          return
        }

        setPlaybackData(res.data)
        setIsLoading(false)

        if (typeof window !== 'undefined') {
          const key = `video_pos_${lessonId}`
          const saved = localStorage.getItem(key)
          if (saved) {
            const parsed = parseFloat(saved)
            if (!isNaN(parsed) && parsed > 5) {
              setResumeTime(parsed)
              setShowResumeBanner(true)
            }
          }
        }
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Failed to authorize video playback')
        setIsLoading(false)
      }
    }

    authorize()

    return () => {
      active = false
    }
  }, [courseId, lessonId])

  const retry = useCallback(() => {
    setIsLoading(true)
    setError(null)
    startTransition(async () => {
      try {
        const res = await getLessonVideoPlayback(courseId, lessonId)
        if (!res.success) {
          setError(res.error)
          setIsLoading(false)
          return
        }
        setPlaybackData(res.data)
        setIsLoading(false)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to authorize video playback')
        setIsLoading(false)
      }
    })
  }, [courseId, lessonId])

  // Periodic playback progress tracking simulation / listener
  useEffect(() => {
    if (!playbackData || playbackData.type !== 'stream') return

    // Save resume timestamp to localStorage periodically
    const interval = setInterval(() => {
      if (typeof window !== 'undefined' && lastProgressRef.current > 0) {
        localStorage.setItem(`video_pos_${lessonId}`, lastProgressRef.current.toString())
      }
    }, 5000)

    return () => clearInterval(interval)
  }, [playbackData, lessonId])

  // Handle milestone tracking & completion trigger
  const handleProgress = useCallback(
    async (percent: number) => {
      if (percent < 0 || percent > 100) return
      lastProgressRef.current = percent

      if (percent >= 85 && !hasTriggeredCompleteRef.current) {
        hasTriggeredCompleteRef.current = true
        try {
          const res = await recordLessonVideoProgress(courseId, lessonId, percent)
          if (res.success && res.data.newlyCompleted) {
            toast.success('Lesson marked complete! 🎉')
            onCompleted?.()
          }
        } catch (err) {
          console.warn('Failed to record video completion:', err)
        }
      }
    },
    [courseId, lessonId, onCompleted]
  )

  // Listen for Cloudflare Stream player postMessage time updates
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (typeof event.data !== 'string' && typeof event.data !== 'object') return
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
        if (data && (data.event === 'timeupdate' || data.type === 'timeupdate')) {
          const currentTime = data.currentTime || data.data?.currentTime || 0
          const duration = data.duration || data.data?.duration || playbackData?.durationSeconds || 0
          if (duration > 0) {
            const pct = Math.min(100, Math.round((currentTime / duration) * 100))
            handleProgress(pct)
          }
        }
      } catch {
        // Ignore non-JSON postMessage events
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [playbackData, handleProgress])

  // Toggle fullscreen
  const toggleFullscreen = () => {
    if (!containerRef.current) return
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    } else {
      containerRef.current.requestFullscreen().catch(() => {})
    }
  }

  // Dismiss resume banner
  const applyResume = () => {
    setShowResumeBanner(false)
    toast.info(`Resuming playback from ${Math.floor((resumeTime || 0) / 60)}m ${Math.floor((resumeTime || 0) % 60)}s`)
  }

  // Loading state
  if (isLoading) {
    return (
      <div className={`relative aspect-video w-full overflow-hidden rounded-xl bg-black/90 flex flex-col items-center justify-center text-white ${className}`}>
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground animate-pulse">Securing video playback…</p>
        </div>
      </div>
    )
  }

  // Error / Access Denied state
  if (error || !playbackData) {
    return (
      <div className={`relative aspect-video w-full overflow-hidden rounded-xl bg-muted/40 border border-destructive/20 flex flex-col items-center justify-center p-6 text-center ${className}`}>
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-3">
          <IconAlertTriangle className="h-6 w-6" />
        </div>
        <h3 className="font-semibold text-base mb-1">Protected Video Content</h3>
        <p className="text-sm text-muted-foreground max-w-md mb-4">{error || 'This video requires active course entitlement or completion of prerequisites.'}</p>
        <Button variant="outline" size="sm" onClick={retry} className="gap-2">
          <IconRefresh className="h-4 w-4" />
          Retry Access
        </Button>
      </div>
    )
  }

  // Legacy external & directly uploaded Supabase Storage video playback
  if (playbackData.type === 'external') {
    const embed = resolveVideoEmbed(playbackData.playbackUrl)
    const isDirectVideo = !embed && isDirectVideoUrl(playbackData.playbackUrl)
    return (
      <div ref={containerRef} className={`relative aspect-video w-full overflow-hidden rounded-xl bg-black shadow-lg ring-1 ring-border group ${className}`}>
        {embed ? (
          <iframe
            src={embed.embedUrl}
            title={playbackData.title}
            allow={VIDEO_IFRAME_ALLOW}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="h-full w-full border-0"
          />
        ) : isDirectVideo && playbackData.playbackUrl ? (
          <video
            ref={nativeVideoRef}
            src={playbackData.playbackUrl}
            controls
            playsInline
            preload="metadata"
            controlsList="nodownload"
            data-testid="lesson-native-video-player"
            className="h-full w-full bg-black object-contain"
            onLoadedMetadata={() => {
              const videoEl = nativeVideoRef.current
              if (!videoEl || typeof window === 'undefined') return
              const saved = parseFloat(localStorage.getItem(`video_time_${lessonId}`) || '0')
              if (saved > 5 && Number.isFinite(videoEl.duration) && saved < videoEl.duration - 5) {
                videoEl.currentTime = saved
              }
            }}
            onTimeUpdate={() => {
              const videoEl = nativeVideoRef.current
              if (!videoEl || !videoEl.duration || !Number.isFinite(videoEl.duration)) return
              const now = Date.now()
              if (now - nativePosSavedRef.current > 4000 && typeof window !== 'undefined') {
                nativePosSavedRef.current = now
                localStorage.setItem(`video_time_${lessonId}`, Math.floor(videoEl.currentTime).toString())
              }
              const pct = Math.min(100, Math.round((videoEl.currentTime / videoEl.duration) * 100))
              if (pct >= 85) void handleProgress(pct)
            }}
            onEnded={() => {
              if (typeof window !== 'undefined') {
                localStorage.removeItem(`video_time_${lessonId}`)
              }
              void handleProgress(100)
            }}
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full p-4 text-center">
            <IconPlayerPlay className="h-8 w-8 text-muted-foreground mb-2" />
            <p className="text-sm text-muted-foreground">Video embed link</p>
          </div>
        )}
      </div>
    )
  }

  // Cloudflare Stream Secure Signed Player
  return (
    <div
      ref={containerRef}
      className={`relative aspect-video w-full overflow-hidden rounded-xl bg-black shadow-lg ring-1 ring-border group select-none ${className}`}
    >
      {/* Cloudflare Stream Iframe / Signed Player */}
      <iframe
        ref={iframeRef}
        src={playbackData.iframeUrl}
        title={playbackData.title}
        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        className="h-full w-full border-0"
      />

      {/* Dynamic Privacy-Conscious Session Watermark */}
      <div className="pointer-events-none absolute bottom-4 right-4 z-20 opacity-30 group-hover:opacity-60 transition-opacity">
        <span className="text-[10px] font-mono tracking-wider text-white/70 bg-black/40 px-2 py-0.5 rounded shadow">
          {playbackData.watermarkText}
        </span>
      </div>

      {/* Free Preview Pill */}
      {playbackData.isPreview && (
        <div className="absolute top-4 left-4 z-20 pointer-events-none">
          <Badge className="bg-emerald-500/90 text-white font-medium text-xs shadow-md">
            Free Preview
          </Badge>
        </div>
      )}

      {/* Security Shield Indicator */}
      <div className="absolute top-4 right-4 z-20 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="flex items-center gap-1.5 bg-black/60 backdrop-blur-sm text-white/80 text-[11px] px-2.5 py-1 rounded-full shadow">
          <IconShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          <span>Protected Stream</span>
        </div>
      </div>

      {/* Resume Playback Prompt Banner */}
      {showResumeBanner && resumeTime && (
        <div className="absolute bottom-12 left-4 z-30 flex items-center gap-3 bg-card/95 backdrop-blur-md border border-border p-3 rounded-lg shadow-xl animate-in slide-in-from-bottom-2">
          <IconClock className="h-4 w-4 text-brand-text shrink-0" />
          <div className="text-xs">
            <span className="font-semibold">Resume video?</span>
            <span className="text-muted-foreground ml-1">
              From {Math.floor(resumeTime / 60)}:{Math.floor(resumeTime % 60).toString().padStart(2, '0')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 ml-2">
            <Button size="xs" onClick={applyResume}>
              Resume
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setShowResumeBanner(false)}>
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {/* Quick Player Bar overlay */}
      <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between z-20 pointer-events-auto">
        <div className="flex items-center gap-2">
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 text-white hover:bg-white/20"
            onClick={() => setIsMuted((m) => !m)}
          >
            {isMuted ? <IconVolumeOff className="h-4 w-4" /> : <IconVolume className="h-4 w-4" />}
          </Button>
          {playbackData.durationSeconds && (
            <span className="text-[11px] text-white/80 font-mono">
              {Math.floor(playbackData.durationSeconds / 60)}:{Math.floor(playbackData.durationSeconds % 60).toString().padStart(2, '0')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 text-white hover:bg-white/20"
            onClick={toggleFullscreen}
          >
            <IconMaximize className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
