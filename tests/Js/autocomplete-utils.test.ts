import { afterEach, describe, expect, it } from 'vitest'
import { initAutocomplete } from '../../src/assets/js/utils/autocomplete-utils'

describe('initAutocomplete', () => {
  afterEach(() => {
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
})
