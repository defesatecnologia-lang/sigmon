import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Edicao de cameras (editar_cameras): a busca da camera a editar era um campo
 * unico ("Local, IP ou tipo de camera"), que mandava ?busca=<termo> para a API.
 * Agora sao dois filtros independentes — Nome/Local e IP — no mesmo padrao das
 * telas de manutencao: api_cameras?nome= e api_cameras?ip=.
 *
 * Regressao 1: campo unico nao deixava claro qual busca fazer e ainda
 * reaproveitava o ?busca= generico, sujeito as regras de tamanho do
 * RequestValidator.
 * Regressao 2: o filtro imediato (a cada tecla) procurava descricao/ip/tipo de
 * forma independente, sem conseguir combinar nome e IP ao mesmo tempo.
 */
describe('Edicao de cameras — busca por Nome/Local e IP', () => {
  const camerasIniciais = [
    { id: 1, descricao: 'ESCOLA MUNICIPAL A', ip: '10.0.0.1', serie_mac: 'S1', tipo_camera_nome: 'DOME' },
    { id: 2, descricao: 'ESCOLA MUNICIPAL B', ip: '10.0.0.2', serie_mac: 'S2', tipo_camera_nome: 'BULLET' },
    { id: 3, descricao: 'POSTO DE SAUDE', ip: '192.168.1.5', serie_mac: 'S3', tipo_camera_nome: 'DOME' },
  ];

  const respostaApi = () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ success: true, data: camerasIniciais, pagination: { total: 3 } }),
  });

  let fetchOriginal: typeof window.fetch | undefined;

  beforeEach(() => {
    // A init da pagina (bindAppReady) so roda na sua propria pagina:
    // o <body> precisa da classe page-* como no HTML real (inc/header.php).
    document.body.className = 'page-editar_cameras';
    document.body.innerHTML = `
      <div class="camera-search-panel">
        <label class="form-label">Buscar camera</label>
        <input type="text" id="filtroLocalCamera" placeholder="Local, modelo ou tipo...">
        <input type="text" id="filtroIpCamera" placeholder="IP">
        <button type="button" id="btnBuscarCamera"></button>
        <select id="cameraSelector" size="10">
          <option value="">Carregando cameras...</option>
        </select>
      </div>
      <form id="formEditarCamera" novalidate>
        <input type="hidden" name="csrf_token" value="token">
        <input type="hidden" name="id" id="camera_id">
        <select id="marcaSelect"></select>
      </form>
    `;
    (window as any).APP_API_BASE = 'http://localhost/api/';
    // O entry carrega utils/fetchWithTimeout, que sobrescreve window.fetchWithTimeout
    // chamando window.fetch — por isso o mock e feito no fetch de mais baixo nivel.
    fetchOriginal = window.fetch;
    window.fetch = vi.fn().mockImplementation(() => Promise.resolve(respostaApi())) as typeof window.fetch;
  });

  afterEach(() => {
    if (fetchOriginal) {
      window.fetch = fetchOriginal;
    } else {
      delete (window as any).fetch;
    }
    vi.resetModules();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  /** Carrega a pagina: o entry (como em producao) traz os globais de ui-utils. */
  async function carregarPagina() {
    const fetchMock = window.fetch as unknown as ReturnType<typeof vi.fn>;
    vi.resetModules();
    // Em producao o header carrega main.ts, que traz utils/shared (window.escapeHtml).
    await import('../../src/assets/js/shared/manutencao-utils');
    await import('../../src/assets/js/entries/editar-cameras');
    await vi.waitFor(() => {
      expect((document.getElementById('cameraSelector') as HTMLSelectElement).options.length).toBeGreaterThan(1);
    });
    fetchMock.mockClear();
    return fetchMock;
  }

  function getSelect() {
    return document.getElementById('cameraSelector') as HTMLSelectElement;
  }

  function getLabels() {
    return Array.from(getSelect().options).map((o) => o.textContent || '');
  }

  it('busca por IP chama a API com o parametro ip', async () => {
    const fetchMock = await carregarPagina();

    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '10.0.0.2';
    (document.getElementById('btnBuscarCamera') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('api_cameras');
    expect(url).toContain('ip=10.0.0.2');
    expect(url).not.toContain('nome=');
  });

  it('busca por nome/local chama a API com o parametro nome', async () => {
    const fetchMock = await carregarPagina();

    (document.getElementById('filtroLocalCamera') as HTMLInputElement).value = 'POSTO';
    (document.getElementById('btnBuscarCamera') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('nome=POSTO');
    expect(url).not.toContain('ip=');
  });

  it('os dois filtros sao combinados na mesma consulta', async () => {
    const fetchMock = await carregarPagina();

    (document.getElementById('filtroLocalCamera') as HTMLInputElement).value = 'ESCOLA';
    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '10.0.0';
    (document.getElementById('btnBuscarCamera') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('nome=ESCOLA');
    expect(url).toContain('ip=10.0.0');
  });

  it('Enter no campo de nome dispara a busca', async () => {
    const fetchMock = await carregarPagina();

    const input = document.getElementById('filtroLocalCamera') as HTMLInputElement;
    input.value = 'SAUDE';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(String(fetchMock.mock.calls[0][0])).toContain('nome=SAUDE');
  });

  it('filtrar enquanto digita nao consulta a API e aplica os dois campos', async () => {
    const fetchMock = await carregarPagina();

    // Filtro imediato: nome pelo descricao/tipo.
    (document.getElementById('filtroLocalCamera') as HTMLInputElement).value = 'POSTO';
    (document.getElementById('filtroLocalCamera') as HTMLInputElement)
      .dispatchEvent(new Event('input', { bubbles: true }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getLabels().filter((l) => l.includes('POSTO'))).toHaveLength(1);

    // Somente o IP nao casa o nome: a lista fica vazia (sem fetch).
    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '10.0.0.1';
    (document.getElementById('filtroIpCamera') as HTMLInputElement)
      .dispatchEvent(new Event('input', { bubbles: true }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getSelect().options).toHaveLength(1);
    expect(getSelect().options[0].value).toBe('');

    // Combinando os dois, a camera certa aparece.
    (document.getElementById('filtroLocalCamera') as HTMLInputElement).value = 'ESCOLA MUNICIPAL A';
    (document.getElementById('filtroLocalCamera') as HTMLInputElement)
      .dispatchEvent(new Event('input', { bubbles: true }));

    expect(getSelect().options).toHaveLength(2);
    expect(getSelect().options[1].value).toBe('1');
  });

  it('limpar os dois campos devolve a lista completa', async () => {
    await carregarPagina();

    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '10.0.0';
    (document.getElementById('filtroIpCamera') as HTMLInputElement)
      .dispatchEvent(new Event('input', { bubbles: true }));
    expect(getLabels().filter((l) => l.includes('10.0.0'))).toHaveLength(2);

    (document.getElementById('filtroIpCamera') as HTMLInputElement).value = '';
    (document.getElementById('filtroIpCamera') as HTMLInputElement)
      .dispatchEvent(new Event('input', { bubbles: true }));

    expect(getSelect().options).toHaveLength(4); // "Selecione..." + 3 cameras
  });
});