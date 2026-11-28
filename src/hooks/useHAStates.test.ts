import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { mapVacuumSelectMode, mapVacuumEntityState, useHAStates } from './useHAStates'
import type { Room } from '../types'

vi.mock('../api/homeassistant', () => ({
  getAllStates: vi.fn(),
}))

import { getAllStates } from '../api/homeassistant'

const rooms: Room[] = [
  {
    id: 'etc',
    name: '기타',
    devices: [
      {
        id: 'robot-vacuum',
        name: '로봇 청소기',
        type: 'vacuum',
        vacuumState: 'docked',
        entity_id: 'select.ace_arc_312_mode',
      },
      {
        id: 'living-light',
        name: '거실등',
        type: 'light',
        isOn: false,
        entity_id: 'switch.geosil_light_left',
      },
    ],
  },
]

describe('vacuum state mapping', () => {
  it('maps select modes without collapsing cleaning to docked', () => {
    expect(mapVacuumSelectMode('smart')).toBe('cleaning')
    expect(mapVacuumSelectMode('zone')).toBe('cleaning')
    expect(mapVacuumSelectMode('pose')).toBe('cleaning')
    expect(mapVacuumSelectMode('part')).toBe('cleaning')
    expect(mapVacuumSelectMode('chargego')).toBe('returning')
    expect(mapVacuumSelectMode('unavailable')).toBe('idle')
  })

  it('maps HA vacuum entity states when available', () => {
    expect(mapVacuumEntityState('cleaning')).toBe('cleaning')
    expect(mapVacuumEntityState('docked')).toBe('docked')
    expect(mapVacuumEntityState('returning')).toBe('returning')
    expect(mapVacuumEntityState('unavailable')).toBeNull()
  })
})

describe('useHAStates', () => {
  beforeEach(() => {
    vi.mocked(getAllStates).mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses bulk getAllStates and maps vacuum + light', async () => {
    vi.mocked(getAllStates).mockResolvedValue([
      { entity_id: 'select.ace_arc_312_mode', state: 'smart', attributes: {} },
      { entity_id: 'vacuum.ace_arc_312', state: 'unavailable', attributes: {} },
      { entity_id: 'switch.geosil_light_left', state: 'on', attributes: {} },
    ])

    const { result } = renderHook(() => useHAStates(rooms))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBeNull()
    expect(result.current.hasData).toBe(true)
    expect(result.current.rooms[0].devices[0].vacuumState).toBe('cleaning')
    expect(result.current.rooms[0].devices[1].isOn).toBe(true)
    expect(getAllStates).toHaveBeenCalledTimes(1)
  })

  it('prefers vacuum.ace_arc_312 entity state over select mode', async () => {
    vi.mocked(getAllStates).mockResolvedValue([
      { entity_id: 'select.ace_arc_312_mode', state: 'smart', attributes: {} },
      { entity_id: 'vacuum.ace_arc_312', state: 'docked', attributes: {} },
    ])

    const { result } = renderHook(() => useHAStates(rooms))
    await waitFor(() => expect(result.current.hasData).toBe(true))
    expect(result.current.rooms[0].devices[0].vacuumState).toBe('docked')
  })

  it('surfaces fetch failure instead of treating devices as all-off', async () => {
    vi.mocked(getAllStates).mockRejectedValue(new Error('HA 상태 조회 오류: 502'))

    const { result } = renderHook(() => useHAStates(rooms))
    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.hasData).toBe(false)
    expect(result.current.error).toMatch(/502/)
    // Initial defaults remain — UI must not pretend they are live off states
    expect(result.current.rooms[0].devices[1].isOn).toBe(false)
  })

  it('keeps last-known data when a later refresh fails', async () => {
    vi.mocked(getAllStates)
      .mockResolvedValueOnce([
        { entity_id: 'switch.geosil_light_left', state: 'on', attributes: {} },
        { entity_id: 'select.ace_arc_312_mode', state: 'chargego', attributes: {} },
        { entity_id: 'vacuum.ace_arc_312', state: 'returning', attributes: {} },
      ])
      .mockRejectedValueOnce(new Error('network'))

    const { result } = renderHook(() => useHAStates(rooms))
    await waitFor(() => expect(result.current.hasData).toBe(true))
    expect(result.current.rooms[0].devices[1].isOn).toBe(true)

    await act(async () => {
      result.current.refresh()
    })
    await waitFor(() => expect(result.current.error).toMatch(/network/))
    expect(result.current.hasData).toBe(true)
    expect(result.current.rooms[0].devices[1].isOn).toBe(true)
  })
})
