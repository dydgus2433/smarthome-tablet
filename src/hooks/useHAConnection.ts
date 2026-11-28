import { useState, useEffect, useRef } from 'react'
import { checkConnection } from '../api/homeassistant'

const INTERVAL_MS = 30_000

export function useHAConnection(): boolean {
  const [connected, setConnected] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false

    async function check() {
      const ok = await checkConnection()
      if (cancelled) return
      setConnected(ok)
      timerRef.current = setTimeout(check, INTERVAL_MS)
    }

    check()
    return () => {
      cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  return connected
}
