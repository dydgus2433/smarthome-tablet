import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  RadioPlayer,
  TABLET_RADIO_ENTITY,
  RADIO_POLL_MS,
  isRadioStationOption,
  fetchStreamUrl,
} from './RadioPlayer'

vi.mock('../api/homeassistant', () => ({
  getState: vi.fn(),
  inputSelectOption: vi.fn(),
}))

import { getState, inputSelectOption } from '../api/homeassistant'

const mockGetState = vi.mocked(getState)
const mockInputSelectOption = vi.mocked(inputSelectOption)

function mockAudioPlay(impl?: () => Promise<void>) {
  const play = vi.fn(impl ?? (async () => undefined))
  const pause = vi.fn()
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    writable: true,
    value: play,
  })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    writable: true,
    value: pause,
  })
  return { play, pause }
}

describe('RadioPlayer helpers', () => {
  it('isRadioStationOption은 kbs 옵션만 인정한다', () => {
    expect(isRadioStationOption('kbs1radio')).toBe(true)
    expect(isRadioStationOption('kbs2fm')).toBe(true)
    expect(isRadioStationOption('off')).toBe(false)
  })

  it('fetchStreamUrl은 채널 API에서 service_url을 읽는다', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          channel_item: [{ bitrate: '128Kbps', service_url: 'https://stream.example/a.m3u8' }],
        }),
        { status: 200 },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchStreamUrl(25)).resolves.toBe('https://stream.example/a.m3u8')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://cfpwwwapi.kbs.co.kr/api/v1/landing/live/channel_code/25',
    )
  })
})

describe('RadioPlayer HA remote', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockGetState.mockReset()
    mockInputSelectOption.mockReset()
    mockInputSelectOption.mockResolvedValue(undefined)
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            channel_item: [{ bitrate: '128Kbps', service_url: 'https://stream.example/live.m3u8' }],
          }),
          { status: 200 },
        ),
      ),
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'mediaSession')
    vi.restoreAllMocks()
  })

  it('HA 값이 kbs2fm으로 바뀌면 play를 호출하고 off면 stop한다', async () => {
    const { play, pause } = mockAudioPlay()
    mockGetState
      .mockResolvedValueOnce({
        entity_id: TABLET_RADIO_ENTITY,
        state: 'off',
        attributes: {},
      })
      .mockResolvedValueOnce({
        entity_id: TABLET_RADIO_ENTITY,
        state: 'kbs2fm',
        attributes: {},
      })
      .mockResolvedValueOnce({
        entity_id: TABLET_RADIO_ENTITY,
        state: 'off',
        attributes: {},
      })

    render(<RadioPlayer />)

    await waitFor(() => expect(mockGetState).toHaveBeenCalledWith(TABLET_RADIO_ENTITY))
    expect(play).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RADIO_POLL_MS)
    })
    await waitFor(() => expect(play).toHaveBeenCalled())
    expect(screen.getByText('KBS 2FM').closest('button')).toHaveClass(/rose/)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RADIO_POLL_MS)
    })
    await waitFor(() => expect(pause).toHaveBeenCalled())
  })

  it('첫 로드 때 이미 kbs1radio여도 자동 재생하지 않고 탭 안내만 보인다', async () => {
    const { play } = mockAudioPlay()
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'kbs1radio',
      attributes: {},
    })

    render(<RadioPlayer />)

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /라디오 켜기 \(탭\)/ })).toBeInTheDocument(),
    )
    expect(play).not.toHaveBeenCalled()
  })

  it('화면에서 직접 켜면 HA에 select_option을 쓰고, 같은 값 폴링은 play를 다시 호출하지 않는다', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { play } = mockAudioPlay()
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })

    render(<RadioPlayer />)
    await waitFor(() => expect(mockGetState).toHaveBeenCalled())

    await user.click(screen.getByText('KBS 1라디오'))
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1))
    expect(mockInputSelectOption).toHaveBeenCalledWith(TABLET_RADIO_ENTITY, 'kbs1radio')

    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'kbs1radio',
      attributes: {},
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RADIO_POLL_MS)
    })
    await waitFor(() => expect(mockGetState.mock.calls.length).toBeGreaterThan(1))
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('NotAllowedError면 라디오 켜기 안내를 띄운다', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const err = new DOMException('denied', 'NotAllowedError')
    mockAudioPlay(async () => {
      throw err
    })
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })

    render(<RadioPlayer />)
    await waitFor(() => expect(mockGetState).toHaveBeenCalled())

    await user.click(screen.getByText('KBS 2FM'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /라디오 켜기 \(탭\)/ })).toBeInTheDocument(),
    )
  })

  it('미디어 세션 play는 URL을 재요청하고 pause는 HA off로 정지한다', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    mockAudioPlay()
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })

    const handlers: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>> = {}
    const setActionHandler = vi.fn(
      (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
        handlers[action] = handler
      },
    )
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: {
        metadata: null,
        setActionHandler,
        playbackState: 'none',
      },
    })
    vi.stubGlobal(
      'MediaMetadata',
      class {
        constructor(public init?: MediaMetadataInit) {}
      },
    )

    const fetchMock = vi.mocked(fetch)
    render(<RadioPlayer />)
    await waitFor(() => expect(mockGetState).toHaveBeenCalled())
    await user.click(screen.getByText('KBS 1라디오'))
    await waitFor(() => expect(setActionHandler).toHaveBeenCalled())
    expect(handlers.play).toBeTypeOf('function')
    expect(handlers.pause).toBeTypeOf('function')

    const callsBefore = fetchMock.mock.calls.length
    await act(async () => {
      handlers.play?.({ action: 'play' } as MediaSessionActionDetails)
    })
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore))

    await act(async () => {
      handlers.pause?.({ action: 'pause' } as MediaSessionActionDetails)
    })
    await waitFor(() =>
      expect(mockInputSelectOption).toHaveBeenCalledWith(TABLET_RADIO_ENTITY, 'off'),
    )
  })

  it('화면 숨김 시 폴링을 멈추고 다시 보이면 즉시 1회 읽는다', async () => {
    mockAudioPlay()
    let visibility: DocumentVisibilityState = 'visible'
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    })
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })

    render(<RadioPlayer />)
    await waitFor(() => expect(mockGetState).toHaveBeenCalledTimes(1))

    visibility = 'hidden'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RADIO_POLL_MS * 3)
    })
    expect(mockGetState).toHaveBeenCalledTimes(1)

    visibility = 'visible'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(mockGetState).toHaveBeenCalledTimes(2))
  })

  it('자기 쓰기 반영 전 구상태 폴링은 selfWrite 가드를 지우지 않는다', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { play } = mockAudioPlay()
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })

    render(<RadioPlayer />)
    await waitFor(() => expect(mockGetState).toHaveBeenCalled())
    await user.click(screen.getByText('KBS 2FM'))
    await waitFor(() => expect(mockInputSelectOption).toHaveBeenCalledWith(TABLET_RADIO_ENTITY, 'kbs2fm'))
    expect(play).toHaveBeenCalledTimes(1)

    // 쓰기 직후 아직 HA는 off(구상태)를 돌려줌 → 가드 유지, 재처리 없음
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RADIO_POLL_MS)
    })
    await waitFor(() => expect(mockGetState.mock.calls.length).toBeGreaterThan(1))
    expect(play).toHaveBeenCalledTimes(1)

    // 이후 원격이 off로 확정되면(가드가 유지된 채 lastSeen은 아직 off) 변화 없음
    // kbs2fm으로 반영되면 자기 쓰기로 소비만 하고 재재생하지 않음
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'kbs2fm',
      attributes: {},
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RADIO_POLL_MS)
    })
    await waitFor(() => expect(mockGetState.mock.calls.length).toBeGreaterThan(2))
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('audio.play 일반 실패는 Unhandled Rejection 없이 false로 끝난다', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    mockAudioPlay(async () => {
      throw new Error('network')
    })
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })

    const rejection = vi.fn()
    window.addEventListener('unhandledrejection', rejection)

    render(<RadioPlayer />)
    await waitFor(() => expect(mockGetState).toHaveBeenCalled())
    await user.click(screen.getByText('KBS 1라디오'))
    await waitFor(() => expect(mockInputSelectOption).not.toHaveBeenCalled())
    expect(rejection).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /라디오 켜기 \(탭\)/ })).not.toBeInTheDocument()

    window.removeEventListener('unhandledrejection', rejection)
  })
})
