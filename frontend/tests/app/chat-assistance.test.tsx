import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ElementType, HTMLAttributes, ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  dismissTooltip: vi.fn(),
  handleTextSelection: vi.fn(),
  audioPlayer: vi.fn(),
}))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))
vi.mock('@/lib/api', () => ({ apiFetch: mocks.apiFetch }))
vi.mock('@/components/billing/MaintenanceBanner', () => ({
  MaintenanceGate: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/billing/PaywallBanner', () => ({
  PaywallBanner: () => null,
}))
vi.mock('@/components/billing/FreemiumQuotaBanner', () => ({
  FreemiumQuotaBanner: () => null,
}))
vi.mock('@/components/ui/AudioPlayer', () => ({
  AudioPlayer: (props: object) => {
    mocks.audioPlayer(props)
    return null
  },
}))
vi.mock('@/components/ui/WordTooltip', () => ({
  WordTooltip: () => null,
  useWordSave: () => ({
    selectedWord: null,
    tooltipPos: null,
    saveState: 'idle',
    handleTextSelection: mocks.handleTextSelection,
    handleSaveWord: vi.fn(),
    dismissTooltip: mocks.dismissTooltip,
  }),
}))
vi.mock('@/components/ui/page-loading', () => ({
  PageLoading: () => <div role="status">loading</div>,
}))
vi.mock('@/components/TargetLanguageText', () => ({
  TargetLanguageText: ({
    children,
    as: Component = 'div',
    languageCode,
    reading,
    translation,
    ...props
  }: {
    children: ReactNode
    as?: ElementType
    languageCode?: string | null
    reading?: string | null
    translation?: string | null
  } & HTMLAttributes<HTMLElement>) => (
    <Component
      data-language-code={languageCode ?? undefined}
      data-reading={reading ?? undefined}
      data-translation={translation ?? undefined}
      {...props}
    >
      {children}
    </Component>
  ),
}))
vi.mock('@/components/AuthAvatarImage', () => ({
  AuthAvatarImage: () => null,
}))

import ChatPage from '@/app/(app)/chat/page'
import { getLanguageByCode } from '@/lib/target-languages'
import { useAuthStore } from '@/store/auth'
import { useConfigStore } from '@/store/config'
import { useFreemiumStore } from '@/store/freemium'
import { useLanguageStore } from '@/store/language'

function startSession(id: number) {
  useAuthStore.getState().startSession(`test-session-${id}`)
  useAuthStore.getState().setUser({
    id,
    username: 'learner',
    displayName: 'Learner',
    role: 'user',
    avatar: null,
    subscription_status: 'active',
    conversation_max_duration: 300,
    conversation_inactivity_timeout: 30,
  })
}

function jsonResponse(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function chatStreamResponse(events: Array<Record<string, unknown>>) {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const event of events) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
          )
        }
        controller.close()
      },
    }),
    { status: 200 }
  )
}

function controlledChatStreamResponse() {
  const encoder = new TextEncoder()
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(streamController) {
        controller = streamController
      },
    }),
    { status: 200 }
  )
  return {
    response,
    enqueue(event: Record<string, unknown>) {
      if (!controller) throw new Error('Chat stream is not initialized')
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    },
    close() {
      if (!controller) throw new Error('Chat stream is not initialized')
      controller.close()
    },
  }
}

async function readyInput() {
  const input = await screen.findByPlaceholderText('placeholder')
  await waitFor(() => expect(input).not.toBeDisabled())
  return input
}

beforeEach(() => {
  useAuthStore.setState(useAuthStore.getInitialState(), true)
  useConfigStore.setState(useConfigStore.getInitialState(), true)
  useFreemiumStore.setState(useFreemiumStore.getInitialState(), true)
  useLanguageStore.setState(
    {
      ...useLanguageStore.getInitialState(),
      activeLanguage: getLanguageByCode('en-GB') ?? null,
    },
    true
  )
  startSession(1)
  sessionStorage.clear()
  mocks.apiFetch.mockReset()
  mocks.dismissTooltip.mockReset()
  mocks.handleTextSelection.mockReset()
  mocks.audioPlayer.mockReset()
  Element.prototype.scrollIntoView = vi.fn()
  mocks.apiFetch.mockImplementation(() => Promise.resolve(jsonResponse([])))
})

describe('chat assistance', () => {
  it('defaults to natural mode, remembers toggles, and resets when context changes', async () => {
    render(<ChatPage />)
    await readyInput()

    const natural = screen.getByRole('button', { name: 'assistanceNatural' })
    const assisted = screen.getByRole('button', { name: 'assistanceWith' })
    expect(natural).toHaveAttribute('aria-pressed', 'true')
    expect(assisted).toHaveAttribute('aria-pressed', 'false')
    expect(
      screen.queryByRole('button', { name: 'assistanceIpa' })
    ).not.toBeInTheDocument()

    fireEvent.click(assisted)
    const ipa = screen.getByRole('button', { name: 'assistanceIpa' })
    const approximate = screen.getByRole('button', {
      name: 'assistanceApproximate',
    })
    expect(ipa).toHaveAttribute('aria-pressed', 'true')
    expect(approximate).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(ipa)
    expect(ipa).toHaveAttribute('aria-pressed', 'false')
    expect(approximate).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(natural)
    expect(
      screen.queryByRole('button', { name: 'assistanceIpa' })
    ).not.toBeInTheDocument()
    fireEvent.click(assisted)
    expect(
      screen.getByRole('button', { name: 'assistanceIpa' })
    ).toHaveAttribute('aria-pressed', 'false')
    expect(
      screen.getByRole('button', { name: 'assistanceApproximate' })
    ).toHaveAttribute('aria-pressed', 'true')

    act(() => {
      useLanguageStore.setState({
        activeLanguage: getLanguageByCode('de-DE') ?? null,
      })
    })
    await readyInput()
    expect(
      screen.getByRole('button', { name: 'assistanceNatural' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.queryByRole('button', { name: 'assistanceIpa' })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'assistanceWith' }))
    expect(
      screen.getByRole('button', { name: 'assistanceIpa' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('button', { name: 'assistanceApproximate' })
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('resets assistance defaults on account change', async () => {
    render(<ChatPage />)
    await readyInput()
    fireEvent.click(screen.getByRole('button', { name: 'assistanceWith' }))
    fireEvent.click(screen.getByRole('button', { name: 'assistanceIpa' }))
    expect(
      screen.getByRole('button', { name: 'assistanceIpa' })
    ).toHaveAttribute('aria-pressed', 'false')

    act(() => startSession(2))
    await readyInput()
    expect(
      screen.getByRole('button', { name: 'assistanceNatural' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.queryByRole('button', { name: 'assistanceIpa' })
    ).not.toBeInTheDocument()
  })

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])(
    'sends and renders the requested aid combination (ipa=%s, approximate=%s)',
    async (ipa, approximate) => {
      const learner = {
        kind: 'correction',
        text: 'I watched a comedy yesterday.',
        note: 'Slovo „yesterday“ odkazuje na minulosť.',
        ...(ipa ? { ipa: 'aɪ wɒtʃt' } : {}),
        ...(approximate ? { approximate_pronunciation: 'aj vočt' } : {}),
      }
      const reply = {
        translation: 'Páčilo sa ti to?',
        ...(ipa ? { ipa: 'dɪd ju ɪnˈdʒɔɪ ɪt' } : {}),
        ...(approximate
          ? { approximate_pronunciation: 'did ju endžoj it' }
          : {}),
      }
      mocks.apiFetch.mockImplementation((path: string) => {
        if (path === '/api/chat') {
          return Promise.resolve(
            chatStreamResponse([
              { conversation_id: 7 },
              { token: 'Did you enjoy it?' },
              { assistance: { learner, reply } },
              { done: true },
            ])
          )
        }
        return Promise.resolve(jsonResponse([]))
      })
      render(<ChatPage />)
      const input = await readyInput()
      fireEvent.click(screen.getByRole('button', { name: 'assistanceWith' }))
      if (!ipa) {
        fireEvent.click(screen.getByRole('button', { name: 'assistanceIpa' }))
      }
      if (!approximate) {
        fireEvent.click(
          screen.getByRole('button', { name: 'assistanceApproximate' })
        )
      }

      fireEvent.change(input, {
        target: { value: 'I watch a comedy yesterday.' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'send' }))

      expect(
        await screen.findByText('I watched a comedy yesterday.')
      ).toBeInTheDocument()
      const chatCall = mocks.apiFetch.mock.calls.find(
        ([path]) => path === '/api/chat'
      )
      expect(JSON.parse(chatCall![1].body)).toEqual({
        message: 'I watch a comedy yesterday.',
        conversation_id: null,
        assistance: { ipa, approximate_pronunciation: approximate },
      })

      expect(screen.getByText('assistanceCorrection')).toBeInTheDocument()
      expect(screen.getByText('assistanceWhy')).toBeInTheDocument()
      expect(
        screen.getByText('Slovo „yesterday“ odkazuje na minulosť.')
      ).toBeInTheDocument()
      expect(screen.getByText('Did you enjoy it?')).toBeInTheDocument()
      expect(screen.getByText('Páčilo sa ti to?')).toBeInTheDocument()
      if (ipa) {
        expect(screen.getByText('aɪ wɒtʃt')).toBeInTheDocument()
        expect(screen.getByText('dɪd ju ɪnˈdʒɔɪ ɪt')).toBeInTheDocument()
      } else {
        expect(screen.queryByText('aɪ wɒtʃt')).not.toBeInTheDocument()
        expect(screen.queryByText('dɪd ju ɪnˈdʒɔɪ ɪt')).not.toBeInTheDocument()
      }
      if (approximate) {
        expect(screen.getByText('aj vočt')).toBeInTheDocument()
        expect(screen.getByText('did ju endžoj it')).toBeInTheDocument()
      } else {
        expect(screen.queryByText('aj vočt')).not.toBeInTheDocument()
        expect(screen.queryByText('did ju endžoj it')).not.toBeInTheDocument()
      }

      const learnerText = screen.getByText('I watched a comedy yesterday.')
      const replyText = screen.getByText('Did you enjoy it?')
      const translation = screen.getByText('Páčilo sa ti to?')
      expect(
        learnerText.compareDocumentPosition(replyText) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
      expect(
        replyText.compareDocumentPosition(translation) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
    }
  )

  it('omits empty assistance sections and keeps original pronunciation for the original sentence', async () => {
    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === '/api/chat/conversations') {
        return Promise.resolve(
          jsonResponse([{ id: 7, title: 'Practice', source: 'chat' }])
        )
      }
      if (path === '/api/chat/conversations/7/messages') {
        return Promise.resolve(
          jsonResponse({
            messages: [
              { role: 'user', content: 'Hello there.' },
              {
                role: 'assistant',
                content: 'Hi! How are you?',
                assistance: {
                  learner: { kind: 'original', ipa: 'hɛˈloʊ ðɛr' },
                  reply: { translation: 'Ahoj! Ako sa máš?' },
                },
              },
            ],
          })
        )
      }
      return Promise.resolve(jsonResponse([]))
    })
    render(<ChatPage />)

    expect(await screen.findByText('Hi! How are you?')).toBeInTheDocument()
    expect(screen.getByText('hɛˈloʊ ðɛr')).toBeInTheDocument()
    expect(screen.getByText('Ahoj! Ako sa máš?')).toBeInTheDocument()
    expect(screen.queryByText('assistanceCorrection')).not.toBeInTheDocument()
    expect(screen.queryByText('assistanceWhy')).not.toBeInTheDocument()
    expect(screen.queryByText('assistanceApproximate')).not.toBeInTheDocument()
    expect(screen.queryByText('Hello there.')).toBeInTheDocument()
  })

  it('keeps audio, word selection, and voice continuation on the clean main reply', async () => {
    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === '/api/chat/conversations') {
        return Promise.resolve(
          jsonResponse([{ id: 7, title: 'Practice', source: 'chat' }])
        )
      }
      if (path === '/api/chat/conversations/7/messages') {
        return Promise.resolve(
          jsonResponse({
            messages: [
              { role: 'user', content: 'I watch a comedy yesterday.' },
              {
                role: 'assistant',
                content: 'Did you enjoy it?',
                assistance: {
                  learner: {
                    kind: 'correction',
                    text: 'I watched a comedy yesterday.',
                    note: 'Use watched.',
                  },
                  reply: {
                    translation: 'Páčilo sa ti to?',
                    ipa: 'dɪd ju ɪnˈdʒɔɪ ɪt',
                  },
                },
              },
            ],
          })
        )
      }
      return Promise.resolve(jsonResponse([]))
    })
    render(<ChatPage />)

    const reply = await screen.findByText('Did you enjoy it?')
    fireEvent.pointerUp(reply)
    expect(mocks.handleTextSelection).toHaveBeenCalledWith('Did you enjoy it?')
    expect(mocks.audioPlayer).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Did you enjoy it?', conversationId: 7 })
    )
    expect(mocks.audioPlayer).not.toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('Páčilo') })
    )

    fireEvent.click(screen.getByRole('button', { name: 'continueInVoice' }))
    const stored = JSON.parse(sessionStorage.getItem('voice_context') || '{}')
    expect(stored.messages).toEqual([
      { role: 'user', content: 'I watch a comedy yesterday.' },
      { role: 'assistant', content: 'Did you enjoy it?' },
    ])
    expect(
      stored.messages.every(
        (message: unknown) =>
          Object.keys(message as Record<string, unknown>).length === 2
      )
    ).toBe(true)
  })

  it('drops assistance on response_reset and attaches the new payload to the same turn', async () => {
    const stream = controlledChatStreamResponse()
    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === '/api/chat') return Promise.resolve(stream.response)
      return Promise.resolve(jsonResponse([]))
    })
    render(<ChatPage />)
    const input = await readyInput()
    fireEvent.click(screen.getByRole('button', { name: 'assistanceWith' }))
    fireEvent.change(input, { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'send' }))

    await waitFor(() =>
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/api/chat',
        expect.anything()
      )
    )
    await act(async () => {
      stream.enqueue({ conversation_id: 7 })
      stream.enqueue({ token: 'Partial reply.' })
      stream.enqueue({
        assistance: {
          learner: { kind: 'correction', text: 'Old correction' },
          reply: { translation: 'Old translation' },
        },
      })
    })
    expect(await screen.findByText('Old correction')).toBeInTheDocument()
    expect(screen.getByText('Old translation')).toBeInTheDocument()

    await act(async () => {
      stream.enqueue({ response_reset: true })
    })
    await waitFor(() =>
      expect(screen.queryByText('Old correction')).not.toBeInTheDocument()
    )
    expect(screen.queryByText('Old translation')).not.toBeInTheDocument()

    await act(async () => {
      stream.enqueue({ token: 'Final reply.' })
      stream.enqueue({
        assistance: {
          learner: { kind: 'original' },
          reply: { translation: 'Final translation' },
        },
      })
      stream.enqueue({ done: true })
      stream.close()
    })
    expect(await screen.findByText('Final reply.')).toBeInTheDocument()
    expect(screen.getByText('Final translation')).toBeInTheDocument()
    expect(screen.queryByText('Old correction')).not.toBeInTheDocument()
    expect(screen.queryByText('Partial reply.')).not.toBeInTheDocument()
  })

  it('locks assistance controls while a reply is streaming and does not apply changes mid-turn', async () => {
    const stream = controlledChatStreamResponse()
    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === '/api/chat') return Promise.resolve(stream.response)
      return Promise.resolve(jsonResponse([]))
    })
    render(<ChatPage />)
    const input = await readyInput()
    fireEvent.click(screen.getByRole('button', { name: 'assistanceWith' }))
    fireEvent.change(input, { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'send' }))

    const ipa = screen.getByRole('button', { name: 'assistanceIpa' })
    const natural = screen.getByRole('button', { name: 'assistanceNatural' })
    await waitFor(() => expect(ipa).toBeDisabled())
    expect(natural).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'assistanceWith' })
    ).toBeDisabled()

    await act(async () => {
      stream.enqueue({ done: true })
      stream.close()
    })
    await waitFor(() => expect(ipa).not.toBeDisabled())
  })
})
