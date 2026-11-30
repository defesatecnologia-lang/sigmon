import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setSelectByText, initBuscarCep } from '../../src/assets/js/utils/locais-utils'

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('setSelectByText', () => {
  it('sets select value by matching text', () => {
    document.body.innerHTML = `
      <select id="classificacao">
        <option value="1">RUA</option>
        <option value="2">AVENIDA</option>
        <option value="3">ALAMEDA</option>
      </select>
    `
    setSelectByText('classificacao', 'AVENIDA')
    const select = document.getElementById('classificacao') as HTMLSelectElement
    expect(select.value).toBe('2')
  })

  it('is case-insensitive', () => {
    document.body.innerHTML = `
      <select id="classificacao">
        <option value="1">RUA</option>
        <option value="2">AVENIDA</option>
      </select>
    `
    setSelectByText('classificacao', 'avenida')
    const select = document.getElementById('classificacao') as HTMLSelectElement
    expect(select.value).toBe('2')
  })

  it('does nothing if select does not exist', () => {
    setSelectByText('nonexistent', 'RUA')
  })

  it('does nothing if text is empty', () => {
    document.body.innerHTML = `
      <select id="classificacao">
        <option value="1">RUA</option>
      </select>
    `
    setSelectByText('classificacao', '')
    const select = document.getElementById('classificacao') as HTMLSelectElement
    expect(select.value).toBe('1')
  })

  it('does nothing if text is not found', () => {
    document.body.innerHTML = `
      <select id="classificacao">
        <option value="1">RUA</option>
        <option value="2">AVENIDA</option>
      </select>
    `
    setSelectByText('classificacao', 'MARGINAL')
    const select = document.getElementById('classificacao') as HTMLSelectElement
    expect(select.value).toBe('1')
  })

  it('handles whitespace in text', () => {
    document.body.innerHTML = `
      <select id="classificacao">
        <option value="1">RUA</option>
        <option value="2">AVENIDA</option>
      </select>
    `
    setSelectByText('classificacao', '  AVENIDA  ')
    const select = document.getElementById('classificacao') as HTMLSelectElement
    expect(select.value).toBe('2')
  })
})

describe('initBuscarCep', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input id="nome" type="text">
      <input id="cep" type="text">
      <button id="btnBuscarCep" type="button">Buscar CEP</button>
      <button id="btnBuscarCoordenadas" type="button">Geo</button>
    `
    ;(window as any).showToast = vi.fn()
    ;(window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      json: async () => ({ success: false })
    })
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('atrasa a consulta enquanto o CEP esta selecionado e nao duplica no botao', async () => {
    const cepInput = document.getElementById('cep') as HTMLInputElement
    initBuscarCep(cepInput, '/api/')

    cepInput.focus()
    cepInput.value = '01001000'
    cepInput.dispatchEvent(new Event('input'))

    expect(window.fetchWithTimeout).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(450)

    expect(window.fetchWithTimeout).toHaveBeenCalledTimes(1)
    expect(window.fetchWithTimeout).toHaveBeenCalledWith(
      '/api/api_cep_lookup&cep=01001000',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )

    ;(document.getElementById('btnBuscarCep') as HTMLButtonElement).click()
    await Promise.resolve()

    expect(window.fetchWithTimeout).toHaveBeenCalledTimes(1)
  })

  it('cancela a consulta pendente ao clicar em Geo', async () => {
    const cepInput = document.getElementById('cep') as HTMLInputElement
    initBuscarCep(cepInput, '/api/')

    cepInput.focus()
    cepInput.value = '01001000'
    cepInput.dispatchEvent(new Event('input'))

    ;(document.getElementById('btnBuscarCoordenadas') as HTMLButtonElement).click()
    await vi.advanceTimersByTimeAsync(1000)

    expect(window.fetchWithTimeout).not.toHaveBeenCalled()
  })

  it('nao busca nem rouba o foco quando o usuario sai do CEP', async () => {
    const cepInput = document.getElementById('cep') as HTMLInputElement
    const nomeInput = document.getElementById('nome') as HTMLInputElement
    initBuscarCep(cepInput, '/api/')

    cepInput.focus()
    cepInput.value = '01001'
    cepInput.dispatchEvent(new Event('blur'))
    nomeInput.focus()
    cepInput.dispatchEvent(new Event('blur'))

    await vi.advanceTimersByTimeAsync(1000)

    expect(window.fetchWithTimeout).not.toHaveBeenCalled()
    expect(window.showToast).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(nomeInput)
  })

  it('nao busca se o CEP deixou de estar selecionado antes do debounce', async () => {
    const cepInput = document.getElementById('cep') as HTMLInputElement
    initBuscarCep(cepInput, '/api/')

    cepInput.focus()
    cepInput.value = '01001000'
    cepInput.dispatchEvent(new Event('input'))
    cepInput.blur()

    await vi.advanceTimersByTimeAsync(1000)

    expect(window.fetchWithTimeout).not.toHaveBeenCalled()
  })

  it('avisa CEP invalido no botao sem mudar o foco', async () => {
    const cepInput = document.getElementById('cep') as HTMLInputElement
    const nomeInput = document.getElementById('nome') as HTMLInputElement
    initBuscarCep(cepInput, '/api/')

    cepInput.value = ''
    nomeInput.focus()
    ;(document.getElementById('btnBuscarCep') as HTMLButtonElement).click()
    await Promise.resolve()

    expect(window.fetchWithTimeout).not.toHaveBeenCalled()
    expect(window.showToast).toHaveBeenCalledWith('Informe um CEP valido com 8 digitos.', 'warning')
    expect(document.activeElement).toBe(nomeInput)
  })
})
