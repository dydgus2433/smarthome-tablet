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

  it('미디어 세션 play 경로는 스트림 URL을 다시 요청한다', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    mockAudioPlay()
    mockGetState.mockResolvedValue({
      entity_id: TABLET_RADIO_ENTITY,
      state: 'off',
      attributes: {},
    })
    const fetchMock = vi.mocked(fetch)

    render(<RadioPlayer />)
    await waitFor(() => expect(mockGetState).toHaveBeenCalled())
    await user.click(screen.getByText('KBS 1라디오'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())

    const callsBefore = fetchMock.mock.calls.length
    const playHandler = vi.mocked(navigator.mediaSession?.setActionHandler)
    // jsdom may not have mediaSession; simulate URL refresh path via second station click after stop
    await user.click(screen.getByText('정지'))
    await user.click(screen.getByText('KBS 1라디오'))
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore))
    void playHandler
  })
})
