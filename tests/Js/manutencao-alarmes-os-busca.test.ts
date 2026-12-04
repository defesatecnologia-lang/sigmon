import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pagina de Ordem de Servico de alarme (manutencao_alarmes): digitar a conta
 * no filtro "Alarme Conta" deve buscar o alarme em api_alarmes, popular o
 * select e preencher Local/Endereco do alarme.
 *
 * Regressao: o filtro envia ?busca=<conta>, e api_alarmes declara
 * 'busca' => 'string|max:100'. RequestValidator comparava a string numerica
 * como numero (12345 > 100) e respondia 422, entao o select só mostrava
 * "Erro ao carregar alarmes" e nenhum alarme era encontrado.
 */
describe('Manutencao de alarmes — busca do alarme por conta na OS', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = 'page-manutencao_alarmes';
    document.body.innerHTML = `
      <form id="formCriarOs" novalidate>
        <input type="text" id="filtroAlarmeOs">
        <button type="button" id="btnBuscarAlarmeLista"></button>
        <select id="equipamento_id_os" name="equipamento_id_os" required>
          <option value="">Selecione um alarme...</option>
        </select>
        <input type="text" id="local_servico_os" readonly>
        <input type="text" id="endereco_servico_os" readonly>
        <input type="datetime-local" id="data_hora_os">
        <input type="text" id="numero_os_os">
        <textarea id="problemas"></textarea>
        <button type="submit" id="btnSalvarOs"></button>
        <button type="button" id="btnLimparOs"></button>
      </form>
      <form id="formManutencaoAlarme" novalidate>
        <input type="hidden" id="os_id">
        <select id="equipamento_id" name="equipamento_id"><option value="">Selecione um alarme...</option></select>
        <input type="datetime-local" id="data_hora">
        <select id="procedimento_id"></select>
        <select id="status_id"></select>
      </form>
      <div id="ordensCadastradasBody"></div>
      <div id="ordensExecucaoBody"></div>
      <div id="historicoManutencaoBody"></div>
      <div id="globalLoadingAlert" class="d-none"><span id="loadingMessage"></span></div>
    `;
    window.showToast = vi.fn();
    (window as any).APP_API_BASE = 'http://localhost/api/';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  async function carregarPagina() {
    vi.resetModules();
    await import('../../src/assets/js/entries/manutencao-alarmes');
    // init() roda imediatamente e dispara fetchDados(); aguarda estabilizar.
    await vi.advanceTimersByTimeAsync(400);
  }

  function mockApi(alarmes: Array<Record<string, unknown>>) {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: alarmes, pagination: { total: alarmes.length } }),
    });
    // O mock precisa vir DEPOIS do import: os modulos sobrescrevem window.fetchWithTimeout.
    (window as any).fetchWithTimeout = fetchMock;
    return fetchMock;
  }

  it('envia a conta como busca no filtro de alarmes', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);

    const input = document.getElementById('filtroAlarmeOs') as HTMLInputElement;
    input.value = '123456';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(600);

    const chamadas = fetchMock.mock.calls.map((c: unknown[]) => String(c[0]));
    expect(chamadas.some((url) => url.includes('api_alarmes') && url.includes('busca=123456'))).toBe(true);
  });

  it('popula o select com o alarme encontrado', async () => {
    await carregarPagina();
    mockApi([{ id: 42, conta: '123456', local: 'ESCOLA MUNICIPAL X', endereco: 'RUA PRINCIPAL, 100', ip: '10.0.0.1' }]);

    const input = document.getElementById('filtroAlarmeOs') as HTMLInputElement;
    input.value = '123456';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(600);

    const select = document.getElementById('equipamento_id_os') as HTMLSelectElement;
    const valores = Array.from(select.options).map((o) => o.value);
    expect(valores).toContain('42');
    expect(select.options[select.options.length - 1].textContent).toContain('ESCOLA MUNICIPAL X');
  });

  it('selecionar o alarme preenche local e endereco do servico', async () => {
    await carregarPagina();
    mockApi([{ id: 42, conta: '123456', local: 'ESCOLA MUNICIPAL X', endereco: 'RUA PRINCIPAL, 100', ip: '10.0.0.1' }]);

    const input = document.getElementById('filtroAlarmeOs') as HTMLInputElement;
    input.value = '123456';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(600);

    const select = document.getElementById('equipamento_id_os') as HTMLSelectElement;
    select.value = '42';
    select.dispatchEvent(new Event('change', { bubbles: true }));

    expect((document.getElementById('local_servico_os') as HTMLInputElement).value).toBe('ESCOLA MUNICIPAL X');
    expect((document.getElementById('endereco_servico_os') as HTMLInputElement).value).toBe('RUA PRINCIPAL, 100');
  });

  it('o botao de busca repete a busca com o termo digitado', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);

    (document.getElementById('filtroAlarmeOs') as HTMLInputElement).value = '999';
    (document.getElementById('btnBuscarAlarmeLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);

    expect(fetchMock.mock.calls.some((c: unknown[]) => String(c[0]).includes('busca=999'))).toBe(true);
  });
});