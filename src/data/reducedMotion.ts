import { useEffect, useState } from 'react'

/** 是否遵循系统“减少动态效果”设置，并允许用户手动切换（手动选择优先于系统设置） */
export function useReducedMotion(): [boolean, (v: boolean) => void] {
  const query = '(prefers-reduced-motion: reduce)'
  const [system, setSystem] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false,
  )
  const [manual, setManual] = useState<boolean | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const handler = (e: MediaQueryListEvent) => setSystem(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  return [manual ?? system, setManual]
}
