import { afterEach, describe, expect, it, vi } from 'vitest'
import { initAutocomplete } from '../../src/assets/js/utils/autocomplete-utils'

describe('initAutocomplete', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('initializes immediately after DOMContentLoaded has fired', () => {
    document.body.innerHTML = '<div><input id="local"></div>'
    const readyState = Object.getOwnPropertyDescriptor(document, 'readyState')
    Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' })

    try {
      initAutocomplete({ inputId: 'local', apiUrlBase: '/api_locais' })

      expect(document.querySelector('.autocomplete-dropdown')).not.toBeNull()
    } finally {
      if (readyState) {
        Object.defineProperty(document, 'readyState', readyState)
      } else {
        Reflect.deleteProperty(document, 'readyState')
      }
    }
  })

  it('exibe label/detalhe do item e mantem o nome como valor ao selecionar', async () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div><input id="local"></div>'
    ;(window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      json: async () => ({
        data: {
          data: [{ nome: 'Escola Municipal', logradouro: 'Rua Principal' }],
        },
      }),
    })

    const onSelect = vi.fn()
    initAutocomplete({
      inputId: 'local',
      apiUrlBase: '/api_locais',
      debounceMs: 10,
      detail: (item) => String(item.logradouro ?? '') || null,
      onSelect,
    })

    const input = document.getElementById('local') as HTMLInputElement
    input.value = 'Esco'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(20)

    const item = document.querySelector('.autocomplete-dropdown .dropdown-item') as HTMLElement
    expect(item).not.toBeNull()
    expect(item.textContent).toContain('Escola Municipal')
    expect(item.querySelector('.autocomplete-item-detail')?.textContent).toBe('Rua Principal')

    item.click()
    expect(input.value).toBe('Escola Municipal')
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ nome: 'Escola Municipal' }), input)
  })
})
