import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SceneControl } from './SceneControl'

vi.mock('../api/homeassistant', () => ({
  scriptRun: vi.fn(),
  tvSelectSource: vi.fn(),
}))

import { scriptRun } from '../api/homeassistant'

describe('SceneControl onDone only on success', () => {
  beforeEach(() => {
    vi.mocked(scriptRun).mockReset()
  })

  it('does not call onSceneDone when script fails', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    vi.mocked(scriptRun).mockRejectedValue(new Error('fail'))

    render(<SceneControl onSceneDone={onDone} allLightsOn={false} />)
    await user.click(screen.getByText('귀가'))
    await waitFor(() => expect(scriptRun).toHaveBeenCalled())
    expect(onDone).not.toHaveBeenCalled()
  })

  it('calls onSceneDone when script succeeds', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    vi.mocked(scriptRun).mockResolvedValue(undefined)

    render(<SceneControl onSceneDone={onDone} allLightsOn={false} />)
    await user.click(screen.getByText('귀가'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })
})
