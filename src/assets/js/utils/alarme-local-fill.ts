/**
 * Preenche os campos de endereco do formulario de alarme
 * a partir de um item selecionado no autocomplete de locais.
 *
 * Centraliza a logica antes duplicada entre cadastro_alarmes.ts
 * e editar_alarmes.ts (DRY).
 */
export function preencherCamposLocal(d: Record<string, unknown>): void {
  const asText = (val: unknown): string => (val === null || val === undefined ? '' : String(val))
  const setVal = (id: string, val: unknown): void => {
    const el = document.getElementById(id) as HTMLInputElement | null
    if (el) el.value = asText(val)
  }

  setVal('endereco', d.logradouro ?? d.endereco)
  setVal('numero', d.numero)
  setVal('bairro', d.bairro)
  setVal('cidade', d.cidade)
  setVal('uf', d.uf)
  setVal('cep', d.cep)
  setVal('local_id', d.id)

  const lat = asText(d.latitude)
  const lng = asText(d.longitude)
  setVal('coordenadasAlarme', lat !== '' && lng !== '' ? `${lat}, ${lng}` : d.coordenadas)

  // O nome do local normalmente ja foi preenchido pelo autocomplete, mas
  // mantemos aqui para quando os dados vierem de outra fonte.
  if (d.nome !== undefined && d.nome !== null) {
    setVal('nome_local', d.nome)
  }

  const regiaoSelect = document.querySelector('[name="regiao"]') as HTMLSelectElement | null
  if (regiaoSelect) {
    const regiaoId = asText(d.regiao_id)
    const regiaoNome = asText(d.regiao_nome ?? d.regiao).toUpperCase()
    const opt = Array.from(regiaoSelect.options).find((o) => {
      if (regiaoId !== '' && o.value === regiaoId) return true
      return regiaoNome !== '' && (o.textContent ?? '').trim().toUpperCase() === regiaoNome
    })
    regiaoSelect.value = opt ? opt.value : ''
  }

  // Notifica listeners (mascara/uppercase/dirty tracking) sobre o preenchimento.
  ;['endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep', 'local_id', 'nome_local', 'coordenadasAlarme'].forEach((id) => {
    document.getElementById(id)?.dispatchEvent(new Event('input', { bubbles: true }))
  })
  regiaoSelect?.dispatchEvent(new Event('change', { bubbles: true }))
}
