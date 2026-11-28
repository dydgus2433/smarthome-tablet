import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useDirectControl } from './useDirectControl'

describe('useDirectControl', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns true and sets success on ok', async () => {
    const { result } = renderHook(() => useDirectControl())
    let ok = false
    await act(async () => {
      ok = await result.current.call(async () => {})
    })
    expect(ok).toBe(true)
    expect(result.current.status).toBe('success')
  })

  it('returns false and sets error when fn throws (does not throw to caller)', async () => {
    const { result } = renderHook(() => useDirectControl())
    let ok = true
    await act(async () => {
      ok = await result.current.call(async () => {
        throw new Error('boom')
      })
    })
    expect(ok).toBe(false)
    expect(result.current.status).toBe('error')
  })

  it('clears idle timer on unmount', async () => {
    const { result, unmount } = renderHook(() => useDirectControl())
    await act(async () => {
      await result.current.call(async () => {})
    })
    expect(result.current.status).toBe('success')
    unmount()
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    // No throw / no setState-after-unmount warning means cleanup worked
  })
})
