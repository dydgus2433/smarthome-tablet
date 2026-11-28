import { useState, useEffect } from 'react'
import { getState } from '../api/homeassistant'
import type { Room, Device } from '../types'

function applyHAState(device: Device, state: string, attributes: Record<string, unknown>): Device {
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
    // ACE ARC 312: select 엔티티 모드로 상태 추정
    const vacuumState = state === 'chargego' ? 'returning' : 'docked'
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

export function useHAStates(initialRooms: Room[]): { rooms: Room[]; loading: boolean; refresh: () => void } {
  const [rooms, setRooms] = useState<Room[]>(initialRooms)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function fetchAll() {
      const updated = await Promise.all(
        initialRooms.map(async (room) => {
          const devices = await Promise.all(
            room.devices.map(async (device) => {
              if (!device.entity_id) return device
              try {
                const ha = await getState(device.entity_id)
                return applyHAState(device, ha.state, ha.attributes)
              } catch {
                return device
              }
            }),
          )
          return { ...room, devices }
        }),
      )
      if (!cancelled) {
        setRooms(updated)
        setLoading(false)
      }
    }

    fetchAll()
    return () => { cancelled = true }
  }, [tick]) // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => setTick(t => t + 1)

  return { rooms, loading, refresh }
}
