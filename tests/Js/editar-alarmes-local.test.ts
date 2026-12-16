import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('Edicao de alarme — dados do local no formulario', () => {
  beforeEach(() => {
    document.body.className = 'page-editar_alarmes';
    document.body.innerHTML = `
      <select id="alarmeSelector"></select>
      <input type="text" id="filtroNome">
      <input type="number" id="filtroConta">
      <button type="button" id="btnBuscar"></button>
      <form id="formEditarAlarme">
        <input type="hidden" name="id" id="alarme_id">
        <input type="hidden" name="local_id" id="local_id">
        <input type="number" name="conta" id="alarmeConta">
        <select name="regiao">
          <option value="">Selecione...</option>
          <option value="CENTRO">CENTRO</option>
          <option value="NORTE">NORTE</option>
        </select>
        <input type="text" name="local" id="nome_local">
        <input type="text" name="endereco" id="endereco">
        <input type="text" name="numero" id="numero">
        <input type="text" name="bairro" id="bairro">
        <input type="text" name="cidade" id="cidade">
        <input type="text" name="uf" id="uf">
        <input type="text" name="cep" id="cep">
        <button type="submit" id="btnSubmit"></button>
      </form>
    `;

    window.showToast = vi.fn();
    (window as any).handleApiError = vi.fn();
    (window as any).APP_API_BASE = '/api/';
    (window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: [{
          id: 77,
          conta: 12345,
          status: 'Ativo',
          regiao: 'NORTE',
          local: 'Escola Municipal',
          endereco: 'Rua Principal',
          numero: '100',
          bairro: 'Centro',
          cidade: 'Londrina',
          uf: 'PR',
          cep: '86010-000',
          local_id: 42,
        }],
      }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  it('preenche os campos de endereco e local_id ao selecionar um alarme', async () => {
    vi.resetModules();
    await import('../../src/assets/js/editar_alarmes');

    const select = document.getElementById('alarmeSelector') as HTMLSelectElement;
    await vi.waitFor(() => {
      expect(select.options.length).toBeGreaterThan(1);
    });

    select.value = '77';
    select.dispatchEvent(new Event('change', { bubbles: true }));

    expect((document.getElementById('alarme_id') as HTMLInputElement).value).toBe('77');
    expect((document.getElementById('nome_local') as HTMLInputElement).value).toBe('Escola Municipal');
    expect((document.getElementById('endereco') as HTMLInputElement).value).toBe('Rua Principal');
    expect((document.getElementById('numero') as HTMLInputElement).value).toBe('100');
    expect((document.getElementById('bairro') as HTMLInputElement).value).toBe('Centro');
    expect((document.getElementById('cidade') as HTMLInputElement).value).toBe('Londrina');
    expect((document.getElementById('uf') as HTMLInputElement).value).toBe('PR');
    expect((document.getElementById('cep') as HTMLInputElement).value).toBe('86010-000');
    expect((document.getElementById('local_id') as HTMLInputElement).value).toBe('42');
    expect((document.querySelector('[name="regiao"]') as HTMLSelectElement).value).toBe('NORTE');
  });

  it('nao bloqueia o beforeunload apos sair da pagina via PJAX (formulario fora do documento)', async () => {
    vi.resetModules();
    await import('../../src/assets/js/editar_alarmes');

    const select = document.getElementById('alarmeSelector') as HTMLSelectElement;
    await vi.waitFor(() => {
      expect(select.options.length).toBeGreaterThan(1);
    });
    select.value = '77';
    select.dispatchEvent(new Event('change', { bubbles: true }));

    // Digitacao do usuario marca o formulario como alterado.
    const endereco = document.getElementById('endereco') as HTMLInputElement;
    endereco.value = 'Rua Alterada';
    endereco.dispatchEvent(new Event('input', { bubbles: true }));

    // Ainda na pagina de edicao, sair sem salvar deve ser bloqueado.
    const antes = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(antes);
    expect(antes.defaultPrevented).toBe(true);

    // PJAX: a pagina destino troca a classe do body e o snapshot move o
    // formulario para um fragmento (fora do documento).
    document.body.className = 'page-cadastro_locais';
    const fragment = document.createDocumentFragment();
    fragment.appendChild(document.getElementById('formEditarAlarme')!);

    const depois = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(depois);
    expect(depois.defaultPrevented).toBe(false);
  });
});
