import { useState, useCallback, useEffect, useRef } from 'react'
import type { CommandStatus } from '../types'

interface UseDirectControlReturn {
  status: CommandStatus
  /** Resolves true on success, false on failure (does not throw). */
  call: (fn: () => Promise<void>) => Promise<boolean>
}

export function useDirectControl(): UseDirectControlReturn {
  const [status, setStatus] = useState<CommandStatus>('idle')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const call = useCallback(async (fn: () => Promise<void>) => {
    setStatus('loading')
    try {
      await fn()
      setStatus('success')
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setStatus('idle'), 2000)
      return true
    } catch {
      setStatus('error')
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setStatus('idle'), 2000)
      return false
    }
  }, [])

  return { status, call }
}
