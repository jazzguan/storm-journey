import { useEffect, useRef, useState } from 'react'

export interface PlaybackOptions {
  /** 总段数（记录点数 - 1） */
  segments: number
  playing: boolean
  speed: number
  reducedMotion: boolean
  /** 1× 速度下播放整条的时长（秒） */
  durationSec: number
  onEnd?: () => void
  onProgress?: (p: number) => void
}

/**
 * 基于 requestAnimationFrame 的播放推进器。
 * progress ∈ [0, segments]，可为小数，用于平滑动画；减少动态效果时直接跳到末尾。
 */
export function usePlayback(opts: PlaybackOptions): number {
  const { segments, playing, speed, reducedMotion, durationSec, onEnd, onProgress } = opts
  const [progress, setProgress] = useState(0)
  const progressRef = useRef(0)
  const lastRef = useRef<number | null>(null)
  const rafRef = useRef(0)
  const onEndRef = useRef(onEnd)
  onEndRef.current = onEnd
  const onProgressRef = useRef(onProgress)
  onProgressRef.current = onProgress

  const update = (p: number) => {
    const clamped = Math.max(0, Math.min(segments, p))
    progressRef.current = clamped
    setProgress(clamped)
    onProgressRef.current?.(clamped)
  }

  useEffect(() => {
    if (!playing) {
      lastRef.current = null
      return
    }
    if (reducedMotion) {
      update(segments)
      onEndRef.current?.()
      return
    }
    const rate = segments / Math.max(1, durationSec) // 段/秒
    const step = (now: number) => {
      if (lastRef.current === null) lastRef.current = now
      const dt = Math.min(0.1, (now - lastRef.current) / 1000)
      lastRef.current = now
      const next = progressRef.current + dt * rate * speed
      if (next >= segments) {
        update(segments)
        onEndRef.current?.()
        return
      }
      update(next)
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(rafRef.current)
      lastRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, reducedMotion, segments, durationSec])

  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])

  return progress
}

export function seekPlayback(set: (p: number) => void, p: number) {
  set(p)
}

/** 对外暴露的 setter：通过 ref 更新 */
export function usePlaybackSetter(): React.MutableRefObject<(p: number) => void> {
  const ref = useRef<(p: number) => void>(() => {})
  return ref
}
