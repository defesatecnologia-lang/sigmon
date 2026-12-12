import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pagina de Ordem de Servico de cameras (manutencao_cameras): a busca usa dois
 * filtros independentes — Nome/Local e IP — no mesmo padrao da tela de
 * alarmes (api_cameras?nome= / api_cameras?ip=).
 *
 * Regressao 1: campo unico enviava ?busca=<termo> e api_cameras declara
 * 'busca' => 'string|max:100'; RequestValidator comparava string numerica como
 * numero (12345 > 100) e respondia 422, entao o select so mostrava "Erro ao
 * carregar cameras".
 * Regressao 2: a query de contagem ($countBaseFrom) so tinha join com status,
 * entao qualquer busca por nome de local/modelo/secretaria quebrava com
 * "Unknown column 'l.nome'" e a listagem nao voltava.
 */
describe('Manutencao de cameras — busca por Nome/Local e IP na OS', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = 'page-manutencao_cameras';
    document.body.innerHTML = `
      <form id="formCriarOs" novalidate>
        <div class="row g-2">
          <input type="text" id="filtroLocalCamera">
          <input type="text" id="filtroIpCamera">
          <button type="button" id="btnBuscarCameraLista"></button>
        </div>
        <select id="equipamento_id_os" name="equipamento_id_os" required>
          <option value="">Selecione uma camera...</option>
        </select>
        <input type="text" id="local_servico_os" name="local_servico_os" readonly>
        <input type="text" id="endereco_servico_os" name="endereco_servico_os" readonly>
        <select id="status_id_os" name="status_id_os"><option value="">Manter status atual</option><option value="3">MANUTENCAO</option></select>
        <input type="datetime-local" id="data_hora_os" name="data_hora_os">
        <input type="text" id="numero_os_os" name="numero_os_os">
        <textarea id="problemas" name="problemas"></textarea>
        <button type="submit" id="btnSalvarOs"></button>
        <button type="button" id="btnLimparOs"></button>
      </form>
      <form id="formManutencaoCamera" novalidate>
        <input type="hidden" id="os_id">
        <select id="equipamento_id" name="equipamento_id"><option value="">Selecione uma camera...</option></select>
        <input type="datetime-local" id="data_hora">
        <select id="procedimento_id"></select>
        <select id="status_id"></select>
      </form>
      <div id="ordensCadastradasBody"></div>
      <div id="ordensExecucaoBody"></div>
      <div id="historicoManutencaoBody"></div>
      <div id="globalLoadingAlert" class="d-none"><span id="loadingMessage"></span></div>
    `;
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
    await import('../../src/assets/js/entries/manutencao-cameras');
    await vi.advanceTimersByTimeAsync(400);
  }

  function mockApi(cameras: Array<Record<string, unknown>>) {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: cameras, pagination: { total: cameras.length } }),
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

  it('busca por IP envia o parametro ip', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);

    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '10.0.0.5';
    (document.getElementById('btnBuscarCameraLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('api_cameras');
    expect(url).toContain('ip=10.0.0.5');
    expect(url).not.toContain('nome=');
  });

  it('busca por nome/local envia o parametro nome', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);

    (document.getElementById('filtroLocalCamera') as HTMLInputElement).value = 'ESCOLA';
    (document.getElementById('btnBuscarCameraLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('nome=ESCOLA');
    expect(url).not.toContain('ip=');
  });

  it('os dois filtros podem ser combinados', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);

    (document.getElementById('filtroLocalCamera') as HTMLInputElement).value = 'ESCOLA';
    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '10.0.0';
    (document.getElementById('btnBuscarCameraLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('nome=ESCOLA');
    expect(url).toContain('ip=10.0.0');
  });

  it('um unico resultado ja e selecionado e preenche local/endereco', async () => {
    await carregarPagina();
    // Campos retornados por api_cameras: local_nome, local_logradouro etc.
    mockApi([{
      id: 7,
      descricao: 'ESCOLA MUNICIPAL X',
      local_nome: 'ESCOLA MUNICIPAL X',
      ip: '10.0.0.5',
      tipo_logradouro: 'RUA',
      local_logradouro: 'PRINCIPAL',
      local_numero: '100',
    }]);

    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '10.0.0.5';
    (document.getElementById('btnBuscarCameraLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);

    expect(getSelect().value).toBe('7');
    expect((document.getElementById('local_servico_os') as HTMLInputElement).value).toBe('ESCOLA MUNICIPAL X');
    expect((document.getElementById('endereco_servico_os') as HTMLInputElement).value).toBe('RUA PRINCIPAL 100');
  });

  it('nenhum resultado avisa o usuario', async () => {
    await carregarPagina();
    mockApi([]);

    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '192.168.99.99';
    (document.getElementById('btnBuscarCameraLista') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(50);

    // showMessage(texto, tipo) -> window.showToast(texto, tipo): mensagem no indice 0.
    expect((window.showToast as any).mock.calls.some((c: unknown[]) => String(c[0]).includes('Nenhuma camera'))).toBe(true);
    expect(getSelect().value).toBe('');
  });

  it('criar OS envia o status escolhido no campo status_id_os', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);
    const select = getSelect();
    select.innerHTML = '<option value="">Selecione...</option><option value="7">CAM 7</option>';
    select.value = '7';
    (document.getElementById('status_id_os') as HTMLSelectElement).value = '3';
    (document.getElementById('problemas') as HTMLTextAreaElement).value = 'Problema na camera sete';

    (document.getElementById('formCriarOs') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(50);

    expect(fetchMock).toHaveBeenCalled();
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(body.action).toBe('create_os');
    expect(body.status_id).toBe('3');
  });

  it('Enter no campo de IP dispara a busca', async () => {
    await carregarPagina();
    const fetchMock = mockApi([]);

    const input = document.getElementById('filtroIpCamera') as HTMLInputElement;
    input.value = '10.0.0.9';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(50);

    expect(fetchMock).toHaveBeenCalled();
  });
});