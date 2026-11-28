import { useState, useEffect, useCallback, useRef } from 'react'
import { getAllStates, type HAState } from '../api/homeassistant'
import type { Room, Device, VacuumState } from '../types'

const REFRESH_INTERVAL_MS = 15_000
const VACUUM_ENTITY_ID = 'vacuum.ace_arc_312'

/** Map ACE ARC 312 select.ace_arc_312_mode options → UI vacuum state. */
export function mapVacuumSelectMode(state: string): VacuumState {
  switch (state) {
    case 'smart':
    case 'zone':
    case 'pose':
    case 'part':
      return 'cleaning'
    case 'chargego':
      return 'returning'
    case 'unavailable':
    case 'unknown':
      return 'idle'
    default:
      return 'idle'
  }
}

/** Map HA vacuum.* entity state when available. */
export function mapVacuumEntityState(state: string): VacuumState | null {
  switch (state) {
    case 'cleaning':
    case 'docked':
    case 'idle':
    case 'paused':
    case 'returning':
    case 'error':
      return state
    default:
      return null
  }
}

export function applyHAState(device: Device, state: string, attributes: Record<string, unknown>): Device {
  if (device.type === 'light') {
    const isOn = state === 'on'
    const raw = attributes.brightness as number | undefined
    const brightness = raw !== undefined ? Math.round(raw / 2.55) : device.brightness
    const colorTemp = (attributes.color_temp as number | undefined) ?? device.colorTemp
    return { ...device, isOn, brightness, colorTemp }
  }
  if (device.type === 'climate') {
    const isOn = state !== 'off'
    const targetTemperature = (attributes.temperature as number | undefined) ?? device.targetTemperature
    const temperature = (attributes.current_temperature as number | undefined) ?? device.temperature
    return { ...device, isOn, targetTemperature, temperature }
  }
  if (device.type === 'curtain') {
    // 커튼 모터 방향이 물리적으로 반전되어 있어 open/closed 스왑
    const isOpen = state === 'closed'
    return { ...device, isOpen }
  }
  if (device.type === 'switch') {
    return { ...device, isOn: state === 'on' }
  }
  if (device.type === 'vacuum') {
    const vacuumState = mapVacuumSelectMode(state)
    return { ...device, vacuumState }
  }
  if (device.type === 'ac_ir') {
    return { ...device, isOn: state === 'on' }
  }
  if (device.type === 'tv' || device.type === 'tv_ir') {
    const isOn = state !== 'off' && state !== 'unavailable'
    const rawVolume = attributes.volume_level as number | undefined
    const volume = rawVolume !== undefined ? Math.round(rawVolume * 100) : device.volume
    return { ...device, isOn, volume }
  }
  return device
}

function applyVacuumWithEntity(
  device: Device,
  modeState: HAState | undefined,
  vacuumEntity: HAState | undefined,
): Device {
  const fromVacuum = vacuumEntity ? mapVacuumEntityState(vacuumEntity.state) : null
  if (fromVacuum) {
    return { ...device, vacuumState: fromVacuum }
  }
  if (modeState) {
    return applyHAState(device, modeState.state, modeState.attributes)
  }
  return device
}

export interface UseHAStatesResult {
  rooms: Room[]
  loading: boolean
  error: string | null
  /** True after at least one successful fetch (keeps last-known UI on refresh errors). */
  hasData: boolean
  refresh: () => void
}

export function useHAStates(initialRooms: Room[]): UseHAStatesResult {
  const [rooms, setRooms] = useState<Room[]>(initialRooms)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hasData, setHasData] = useState(false)
  const [tick, setTick] = useState(0)
  const initialRoomsRef = useRef(initialRooms)
  initialRoomsRef.current = initialRooms

  const refresh = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    let cancelled = false

    async function fetchAll() {
      try {
        const all = await getAllStates()
        if (cancelled) return

        const byId = new Map(all.map(s => [s.entity_id, s]))
        const vacuumEntity = byId.get(VACUUM_ENTITY_ID)

        const updated = initialRoomsRef.current.map(room => ({
          ...room,
          devices: room.devices.map(device => {
            if (!device.entity_id) return device
            if (device.type === 'vacuum') {
              return applyVacuumWithEntity(device, byId.get(device.entity_id), vacuumEntity)
            }
            const ha = byId.get(device.entity_id)
            if (!ha) return device
            return applyHAState(device, ha.state, ha.attributes)
          }),
        }))

        setRooms(updated)
        setHasData(true)
        setError(null)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : '기기 상태를 불러오지 못했습니다.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchAll()
    return () => { cancelled = true }
  }, [tick])

  // Periodic refresh while visible + immediate refresh on tab focus/visibility
  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null

    const startInterval = () => {
      if (intervalId) clearInterval(intervalId)
      intervalId = setInterval(() => {
        if (document.visibilityState === 'visible') refresh()
      }, REFRESH_INTERVAL_MS)
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh()
        startInterval()
      } else if (intervalId) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    const onFocus = () => {
      if (document.visibilityState === 'visible') refresh()
    }

    startInterval()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)

    return () => {
      if (intervalId) clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])

  return { rooms, loading, error, hasData, refresh }
}
