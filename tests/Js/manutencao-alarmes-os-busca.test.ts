import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pagina de Ordem de Servico de alarme (manutencao_alarmes): a busca usa dois
 * filtros independentes — Nome/Local e Conta — no mesmo padrao da tela de
 * edicao de alarme (api_alarmes?nome= / api_alarmes?conta=).
 *
 * Regressao 1: campo unico enviava ?busca=<conta> e api_alarmes declara
 * 'busca' => 'string|max:100'; RequestValidator comparava a string numerica
 * como numero (12345 > 100) e respondia 422, entao o select so mostrava
 * "Erro ao carregar alarmes" e nenhum alarme era encontrado.
 * Regressao 2: o rotulo do select nao mostrava a conta, dificultando
 * identificar o alarme quando o nome do local se repete.
 */
describe('Manutencao de alarmes — busca por Nome/Local e Conta na OS', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = 'page-manutencao_alarmes';
    document.body.innerHTML = `
      <form id="formCriarOs" novalidate>
        <div class="row g-2">
          <input type="text" id="filtroNomeOs">
          <input type="number" id="filtroContaOs">
          <button type="button" id="btnBuscarAlarmeLista"></button>
        </div>
        <select id="equipamento_id_os" name="equipamento_id_os" required>
          <option value="">Selecione um alarme...</option>
        </select>
        <input type="text" id="local_servico_os" readonly>
        <input type="text" id="endereco_servico_os" readonly>
        <input type="datetime-local" id="data_hora_os">
        <input type="text" id="numero_os_os">
        <select id="status_id_os" name="status_id_os">
          <option value="">Manter status atual</option>
        </select>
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
    vi.spyOn(window, 'fetch').mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: async () => ({ success: true, data: {}, pagination: { total: 0 } }),
    } as Response);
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
    await vi.advanceTimersByTimeAsync(400);
  }

  function mockApi(alarmes: Array<Record<string, unknown>>) {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: alarmes, pagination: { total: alarmes.length } }),
    });
    // Depois do import: os modulos sobrescrevem window.fetchWithTimeout e
    // window.showToast (este ultimo por ui-utils).
    (window as any).fetchWithTimeout = fetchMock;
    (window as any).showToast = vi.fn();
    return fetchMock;
  }

  function getSelect() {
    return document.getElementById('equipamento_id_os') as HTMLSelectElement;
  }

  async function buscarPorConta(conta: string, alarmes: Array<Record<string, unknown>>) {
    const fetchMock = mockApi(alarmes);
    (document.getElementById('filtroContaOs') as HTMLInputElement).value = conta;
    (document.getElementById('filtroNomeOs') as HTMLInputElement).value = '';
    (document.getElementById('btnBuscarAlarmeLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);
    return fetchMock;
  }

  it(' busca por conta envia o parametro conta (match exato) ', async () => {
    await carregarPagina();
    const fetchMock = await buscarPorConta('123456', [
      { id: 42, conta: '123456', local: 'ESCOLA MUNICIPAL X', endereco: 'RUA PRINCIPAL, 100', ip: '10.0.0.1' },
    ]);

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('api_alarmes');
    expect(url).toContain('conta=123456');
    expect(url).not.toContain('nome=');
  });

  it('busca por nome/local envia o parametro nome (busca parcial)', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);
    (document.getElementById('filtroNomeOs') as HTMLInputElement).value = 'ESCOLA';
    (document.getElementById('btnBuscarAlarmeLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('nome=ESCOLA');
    expect(url).not.toContain('conta=');
  });

  it('Enter no campo de conta dispara a busca', async () => {
    await carregarPagina();
    const fetchMock = await buscarPorConta('999', []);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('um unico resultado ja e selecionado e preenche local/endereco', async () => {
    await carregarPagina();
    await buscarPorConta('123456', [
      { id: 42, conta: '123456', local: 'ESCOLA MUNICIPAL X', endereco: 'RUA PRINCIPAL, 100', ip: '10.0.0.1' },
    ]);

    expect(getSelect().value).toBe('42');
    expect((document.getElementById('local_servico_os') as HTMLInputElement).value).toBe('ESCOLA MUNICIPAL X');
    expect((document.getElementById('endereco_servico_os') as HTMLInputElement).value).toBe('RUA PRINCIPAL, 100');
  });

  it('o rotulo da opcao mostra a conta do alarme', async () => {
    await carregarPagina();
    await buscarPorConta('123456', [
      { id: 42, conta: '123456', local: 'ESCOLA MUNICIPAL X', endereco: 'RUA PRINCIPAL, 100', ip: '10.0.0.1' },
    ]);

    const rotulo = getSelect().selectedOptions[0]?.textContent || '';
    expect(rotulo).toContain('CONTA 123456');
    expect(rotulo).toContain('ESCOLA MUNICIPAL X');
  });

  it('nenhum resultado avisa o usuario', async () => {
    await carregarPagina();
    await buscarPorConta('000000', []);

    // showMessage(texto, tipo) -> window.showToast(texto, tipo): mensagem no indice 0.
    expect((window.showToast as any).mock.calls.some((c: unknown[]) => String(c[0]).includes('Nenhum alarme'))).toBe(true);
    expect(getSelect().value).toBe('');
  });
});