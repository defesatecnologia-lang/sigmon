import { describe, it, expect, beforeEach } from 'vitest'
import { initMacMask } from '../../src/assets/js/utils/mac-mask'

let form: HTMLFormElement
let input: HTMLInputElement

beforeEach(() => {
  document.body.innerHTML = `
    <form id="form">
      <input type="text" name="mac" />
    </form>
  `
  form = document.getElementById('form') as HTMLFormElement
  input = form.querySelector('[name="mac"]') as HTMLInputElement
  initMacMask(form)
})

function digitar(valor: string): void {
  input.value = valor
  input.dispatchEvent(new Event('input'))
}

describe('initMacMask', () => {
  it('formata os digitos com separador ":"', () => {
    digitar('aabbccddeeff')
    expect(input.value).toBe('AA:BB:CC:DD:EE:FF')
  })

  it('remove separadores diferentes e normaliza para ":"', () => {
    digitar('aa-bb-cc-dd-ee-ff')
    expect(input.value).toBe('AA:BB:CC:DD:EE:FF')
  })

  it('limita o MAC a 12 digitos hexadecimais', () => {
    digitar('AABBCCDDEEFF0011')
    expect(input.value).toBe('AA:BB:CC:DD:EE:FF')
  })

  it('formata valores parciais', () => {
    digitar('aabbc')
    expect(input.value).toBe('AA:BB:C')
  })

  it('normaliza no blur', () => {
    input.value = 'aabbcc'
    input.dispatchEvent(new Event('blur'))
    expect(input.value).toBe('AA:BB:CC')
  })
})
