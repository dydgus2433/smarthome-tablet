import { useState, useRef, useEffect, useCallback } from 'react'
import { getState, inputSelectOption } from '../api/homeassistant'

export const TABLET_RADIO_ENTITY = 'input_select.tablet_radio'
export const RADIO_POLL_MS = 3_000

export const STATIONS = [
  { id: 'kbs1radio', name: 'KBS 1라디오', desc: '조정식입니다', channelCode: 21 },
  { id: 'kbs2fm', name: 'KBS 2FM', desc: '효정의 볼륨을 높여요', channelCode: 25 },
] as const

export type RadioStationId = (typeof STATIONS)[number]['id']
export type TabletRadioOption = 'off' | RadioStationId
export type RadioStation = (typeof STATIONS)[number]

const REFRESH_INTERVAL_MS = 4 * 60 * 1000 // 4분마다 갱신 (토큰 5분 만료 전)

export function isRadioStationOption(value: string): value is RadioStationId {
  return STATIONS.some((s) => s.id === value)
}

export function stationById(id: string): RadioStation | undefined {
  return STATIONS.find((s) => s.id === id)
}

export async function fetchStreamUrl(channelCode: number): Promise<string> {
  const res = await fetch(
    `https://cfpwwwapi.kbs.co.kr/api/v1/landing/live/channel_code/${channelCode}`,
  )
  const data = await res.json()
  const item =
    data.channel_item?.find((i: { bitrate: string }) => i.bitrate === '128Kbps') ??
    data.channel_item?.[0]
  return item?.service_url ?? ''
}

function isNotAllowedError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: string }).name === 'NotAllowedError'
  )
}

export function RadioPlayer() {
  const [playing, setPlaying] = useState(false)
  const [activeId, setActiveId] = useState<RadioStationId | null>(null)
  const [loading, setLoading] = useState(false)
  const [needsGesture, setNeedsGesture] = useState(false)
  const [pendingStationId, setPendingStationId] = useState<RadioStationId | null>(null)

  const audioRef = useRef<HTMLAudioElement>(null)
  const activeChannelCodeRef = useRef<number | null>(null)
  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastSeenHaRef = useRef<string | null>(null)
  const selfWriteRef = useRef<string | null>(null)
  const firstPollRef = useRef(true)
  const playingRef = useRef(false)
  const activeIdRef = useRef<RadioStationId | null>(null)
  const pendingStationIdRef = useRef<RadioStationId | null>(null)
  const startPlaybackRef = useRef<(
    station: RadioStation,
    opts?: { syncHa?: boolean },
  ) => Promise<boolean>>(async () => false)
  const stopPlaybackRef = useRef<(opts?: { syncHa?: boolean }) => void>(() => {})

  useEffect(() => {
    playingRef.current = playing
  }, [playing])
  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])
  useEffect(() => {
    pendingStationIdRef.current = pendingStationId
  }, [pendingStationId])

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearInterval(refreshTimerRef.current)
      refreshTimerRef.current = null
    }
  }, [])

  const writeHaOption = useCallback(async (option: TabletRadioOption) => {
    selfWriteRef.current = option
    try {
      await inputSelectOption(TABLET_RADIO_ENTITY, option)
    } catch {
      selfWriteRef.current = null
    }
  }, [])

  const stopPlayback = useCallback(
    (opts?: { syncHa?: boolean }) => {
      audioRef.current?.pause()
      if (audioRef.current) audioRef.current.removeAttribute('src')
      setPlaying(false)
      setActiveId(null)
      setNeedsGesture(false)
      setPendingStationId(null)
      activeChannelCodeRef.current = null
      clearRefreshTimer()
      if (opts?.syncHa !== false) {
        void writeHaOption('off')
      }
    },
    [clearRefreshTimer, writeHaOption],
  )

  const startPlayback = useCallback(
    async (station: RadioStation, opts?: { syncHa?: boolean }): Promise<boolean> => {
      setLoading(true)
      try {
        const url = await fetchStreamUrl(station.channelCode)
        const audio = audioRef.current
        if (!audio || !url) return false

        clearRefreshTimer()
        audio.src = url
        try {
          await audio.play()
        } catch (err) {
          if (isNotAllowedError(err)) {
            setNeedsGesture(true)
            setPendingStationId(station.id)
            setActiveId(null)
            setPlaying(false)
            activeChannelCodeRef.current = station.channelCode
            return false
          }
          throw err
        }

        setNeedsGesture(false)
        setPendingStationId(null)
        setActiveId(station.id)
        setPlaying(true)
        activeChannelCodeRef.current = station.channelCode
        refreshTimerRef.current = setInterval(() => {
          void (async () => {
            const channelCode = activeChannelCodeRef.current
            const el = audioRef.current
            if (!channelCode || !el) return
            try {
              const nextUrl = await fetchStreamUrl(channelCode)
              if (!nextUrl) return
              const currentTime = el.currentTime
              el.src = nextUrl
              el.currentTime = currentTime
              await el.play()
            } catch {
              // 갱신 실패 시 무시
            }
          })()
        }, REFRESH_INTERVAL_MS)

        if ('mediaSession' in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: station.name,
            artist: station.desc,
            album: 'KBS 라디오',
          })
          navigator.mediaSession.setActionHandler('pause', () => {
            stopPlaybackRef.current({ syncHa: true })
          })
          navigator.mediaSession.setActionHandler('play', () => {
            const id =
              activeIdRef.current ?? pendingStationIdRef.current ?? station.id
            const current = stationById(id)
            if (current) void startPlaybackRef.current(current, { syncHa: true })
          })
        }

        if (opts?.syncHa !== false) {
          void writeHaOption(station.id)
        }
        return true
      } finally {
        setLoading(false)
      }
    },
    [clearRefreshTimer, writeHaOption],
  )

  useEffect(() => {
    startPlaybackRef.current = startPlayback
  }, [startPlayback])
  useEffect(() => {
    stopPlaybackRef.current = stopPlayback
  }, [stopPlayback])

  // HA input_select 폴링 (화면 보일 때만)
  useEffect(() => {
    let cancelled = false
    let intervalId: ReturnType<typeof setInterval> | null = null

    const applyHaOption = async (option: string, isFirstPoll: boolean) => {
      if (option === 'off') {
        if (playingRef.current || pendingStationIdRef.current) {
          stopPlaybackRef.current({ syncHa: false })
        }
        return
      }
      if (!isRadioStationOption(option)) return
      const station = stationById(option)
      if (!station) return

      if (isFirstPoll) {
        setNeedsGesture(true)
        setPendingStationId(option)
        activeChannelCodeRef.current = station.channelCode
        return
      }

      if (playingRef.current && activeIdRef.current === option) return
      await startPlaybackRef.current(station, { syncHa: false })
    }

    const pollOnce = async () => {
      try {
        const { state } = await getState(TABLET_RADIO_ENTITY)
        if (cancelled) return

        if (selfWriteRef.current !== null) {
          if (state === selfWriteRef.current) {
            selfWriteRef.current = null
            lastSeenHaRef.current = state
            return
          }
          selfWriteRef.current = null
        }

        if (state === lastSeenHaRef.current) return

        const isFirst = firstPollRef.current
        firstPollRef.current = false
        lastSeenHaRef.current = state
        await applyHaOption(state, isFirst)
      } catch {
        // 폴링 실패는 다음 주기에 재시도
      }
    }

    const startPolling = () => {
      if (intervalId) clearInterval(intervalId)
      intervalId = setInterval(() => {
        if (document.visibilityState === 'visible') void pollOnce()
      }, RADIO_POLL_MS)
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollOnce()
        startPolling()
      } else if (intervalId) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    if (document.visibilityState === 'visible') {
      void pollOnce()
      startPolling()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      if (intervalId) clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisibility)
      clearRefreshTimer()
    }
  }, [clearRefreshTimer])

  async function onStationClick(station: RadioStation) {
    if (activeId === station.id && playing) {
      stopPlayback({ syncHa: true })
      return
    }
    await startPlayback(station, { syncHa: true })
  }

  async function onGesturePlay() {
    const id = pendingStationId ?? activeId
    const station = id ? stationById(id) : undefined
    if (!station) return
    await startPlayback(station, { syncHa: true })
  }

  return (
    <div className="border-t border-slate-800 px-6 py-4 bg-slate-900">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-slate-500 uppercase tracking-wider">라디오</p>
        {(playing || needsGesture) && (
          <button
            type="button"
            onClick={() => stopPlayback({ syncHa: true })}
            className="text-xs text-slate-400 hover:text-white"
          >
            정지
          </button>
        )}
      </div>

      {needsGesture && (
        <button
          type="button"
          onClick={() => void onGesturePlay()}
          disabled={loading}
          className="w-full mb-3 px-4 py-4 rounded-xl text-base font-semibold
            bg-rose-500 text-white hover:bg-rose-400 active:scale-[0.99]
            disabled:opacity-50 transition-all"
        >
          ▶ 라디오 켜기 (탭)
        </button>
      )}

      <div className="flex gap-3 overflow-x-auto pb-1">
        {STATIONS.map((station) => {
          const isActive = activeId === station.id && playing
          const isPending = needsGesture && pendingStationId === station.id
          return (
            <button
              key={station.id}
              type="button"
              onClick={() => void onStationClick(station)}
              disabled={loading}
              className={`flex flex-col items-center gap-1 px-4 py-3 rounded-xl text-sm font-medium shrink-0
                transition-all active:scale-95 disabled:opacity-50
                ${
                  isActive || isPending
                    ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                    : 'bg-slate-700 border border-slate-600 text-slate-200 hover:bg-slate-600'
                }`}
            >
              <span className="text-xl">
                {loading && activeId !== station.id ? '⏳' : isActive ? '🔊' : '📻'}
              </span>
              <span>{station.name}</span>
              <span className="text-xs text-slate-400">{station.desc}</span>
            </button>
          )
        })}
      </div>
      <audio ref={audioRef} />
    </div>
  )
}
