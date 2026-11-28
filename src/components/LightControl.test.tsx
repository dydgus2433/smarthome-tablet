import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LightControl } from './LightControl'
import type { Device } from '../types'

vi.mock('../api/homeassistant', () => ({
  lightOn: vi.fn(),
  lightOff: vi.fn(),
  lightSetColorTemp: vi.fn(),
  switchOn: vi.fn(),
  switchOff: vi.fn(),
}))

import { switchOn, switchOff } from '../api/homeassistant'

const device: Device = {
  id: 'living-light-main',
  name: '거실등',
  type: 'light',
  isOn: false,
  entity_id: 'switch.geosil_light_left',
}

describe('LightControl optimistic rollback', () => {
  beforeEach(() => {
    vi.mocked(switchOn).mockReset()
    vi.mocked(switchOff).mockReset()
  })

  it('rolls back isOn when the HA call fails', async () => {
    const user = userEvent.setup()
    vi.mocked(switchOn).mockRejectedValue(new Error('fail'))

    render(<LightControl device={device} />)
    expect(screen.getByText('꺼짐')).toBeInTheDocument()

    await user.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.getByText('꺼짐')).toBeInTheDocument())
    expect(switchOn).toHaveBeenCalled()
  })

  it('keeps isOn when the HA call succeeds', async () => {
    const user = userEvent.setup()
    vi.mocked(switchOn).mockResolvedValue(undefined)

    render(<LightControl device={device} />)
    await user.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.getByText('켜짐')).toBeInTheDocument())
  })
})
