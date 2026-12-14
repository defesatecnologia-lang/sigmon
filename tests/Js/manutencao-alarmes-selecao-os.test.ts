import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Finalizacao de OS de alarme: o alarme ja vem vinculado a ordem aberta, entao
 * ao clicar em "Finalizar" o select #equipamento_id deve vir preenchido
 * automaticamente — e continuar preenchido nas recargas de dados da pagina.
 *
 * Regressao: renderAlarmes() reconstruia o innerHTML do select sem preservar
 * o valor, entao qualquer fetchDados posterior (busca no historico, troca de
 * pagina, selecao manual via change -> debounce) apagava o alarme da OS,
 * obrigando o usuario a selecionar de novo (com a lista remontada).
 */
describe('Manutencao de alarmes — selecao automatica do alarme da OS', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = 'page-manutencao_alarmes';
    document.body.innerHTML = `
      <form id="formCriarOs" novalidate>
        <input type="text" id="filtroNomeOs">
        <input type="number" id="filtroContaOs">
        <button type="button" id="btnBuscarAlarmeLista"></button>
        <select id="equipamento_id_os" name="equipamento_id_os" required>
          <option value="">Selecione um alarme...</option>
        </select>
        <input type="text" id="local_servico_os">
        <input type="text" id="endereco_servico_os">
        <input type="datetime-local" id="data_hora_os">
        <input type="text" id="numero_os_os">
        <select id="status_id_os" name="status_id_os">
          <option value="">Manter status atual</option>
        </select>
        <textarea id="problemas"></textarea>
        <button type="submit" id="btnSalvarOs"></button>
        <button type="button" id="btnLimparOs"></button>
      </form>
      <div id="ordensCadastradasBody"></div>
      <div id="ordensExecutandoBody"></div>
      <div id="ordemSelecionadaContainer" class="d-none">
        <span id="ordemNumeroOs"></span>
        <span id="ordemProblemas"></span>
        <button type="button" id="btnLimparSelecaoOs"></button>
      </div>
      <form id="formManutencaoAlarme" novalidate>
        <input type="hidden" id="os_id" name="os_id">
        <select id="equipamento_id" name="equipamento_id"><option value="">Selecione um alarme...</option></select>
        <input type="datetime-local" id="data_hora" name="data_hora">
        <select id="procedimento_id" name="procedimento_id"><option value="">Selecione...</option></select>
        <select id="status_id" name="status_id"><option value="">Manter status atual</option></select>
        <input type="text" id="tecnico" name="tecnico">
        <input type="text" id="numero_os" name="numero_os">
        <input type="text" id="local_servico" name="local_servico">
        <input type="text" id="endereco_servico" name="endereco_servico">
        <textarea id="descricao" name="descricao"></textarea>
        <textarea id="pecas_previstas" name="pecas_previstas"></textarea>
        <button type="submit" id="btnSalvarManutencao"></button>
        <button type="button" id="btnFinalizarManutencao" class="d-none"></button>
        <button type="button" id="btnLimparFormulario"></button>
      </form>
      <input type="text" id="filtroBuscaHistorico">
      <input type="date" id="dataInicialHist">
      <input type="date" id="dataFinalHist">
      <select id="historicoPerPageHist"><option value="20">20</option></select>
      <button type="button" id="btnFiltrarHistorico"></button>
      <button type="button" id="btnLimparFiltroHistorico"></button>
      <button type="button" id="btnExportarCsvHistorico"></button>
      <button type="button" id="btnExportarPdfHistorico"></button>
      <button type="button" id="btnExportarRapidoHistorico"></button>
      <button type="button" id="btnSelecionarTodosHistorico"></button>
      <button type="button" id="btnLimparSelecaoHistorico"></button>
      <input type="checkbox" id="selectAllHistorico">
      <span id="resumoHistorico"></span>
      <span id="resumoSelecaoHistorico"></span>
      <div id="historicoManutencaoBody"></div>
      <ul id="historicoPaginacao"></ul>
      <div id="historicoTopScroll"><div id="historicoTopScrollContent"></div></div>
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

  function payloadCompleto() {
    return {
      success: true,
      data: {
        alarme: [
          { id: 7, conta: 777, local: 'ESCOLA Y', endereco: 'RUA Y, 7', ip: '10.0.0.7', status_id: 3 },
          { id: 8, conta: 888, local: 'ESCOLA Z', endereco: 'RUA Z, 8', ip: '10.0.0.8', status_id: 2 },
        ],
        procedimento_options: [{ id: 1, nome: 'Reparo' }],
        status_options: [{ id: 2, nome: 'Operante' }, { id: 3, nome: 'DESATIVADA' }],
        defaults: {},
        pending_orders: [],
        executing_orders: [
          {
            id: 9, alarme_id: 7, alarme_nome: 'ESCOLA Y', numero_os: 'OS-9',
            problemas: 'Central nao arma', local_servico: 'ESCOLA Y',
            endereco_servico: 'RUA Y, 7', procedimento_id: '', status_id: '',
            ip: '10.0.0.7', status_nome: 'MANUTENCAO',
          },
        ],
        historico: [],
        pagination: { total: 0, page: 1, total_pages: 1 },
      },
    };
  }

  async function carregarPagina() {
    vi.resetModules();
    await import('../../src/assets/js/entries/manutencao-alarmes');
    await vi.advanceTimersByTimeAsync(400);
  }

  async function recarregarDados() {
    (window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => payloadCompleto(),
    });
    const busca = document.getElementById('filtroBuscaHistorico') as HTMLInputElement;
    busca.value = 'x';
    busca.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);
  }

  function getSelect() {
    return document.getElementById('equipamento_id') as HTMLSelectElement;
  }

  it('clicar em Finalizar preenche automaticamente o alarme da OS', async () => {
    await carregarPagina();
    await recarregarDados();

    const btn = document.querySelector('.btn-finalizar-os') as HTMLButtonElement | null;
    expect(btn).toBeTruthy();
    btn!.click();
    await vi.advanceTimersByTimeAsync(100);

    expect(getSelect().value).toBe('7');
    expect((document.getElementById('os_id') as HTMLInputElement).value).toBe('9');
  });

  it('recarga posterior (fetchDados) nao apaga o alarme selecionado da OS', async () => {
    await carregarPagina();
    await recarregarDados();
    (document.querySelector('.btn-finalizar-os') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(100);
    expect(getSelect().value).toBe('7');

    await recarregarDados();
    expect(getSelect().value).toBe('7');
  });

  it('selecao manual do alarme tambem e preservada na recarga', async () => {
    await carregarPagina();
    await recarregarDados();

    const select = getSelect();
    select.value = '8';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);

    expect(select.value).toBe('8');
  });

  it('selecionar o alarme na criacao carrega o status salvo dele', async () => {
    await carregarPagina();
    await recarregarDados();

    const selAlarme = document.getElementById('equipamento_id_os') as HTMLSelectElement;
    selAlarme.value = '7';
    selAlarme.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(100);

    const selStatus = document.getElementById('status_id_os') as HTMLSelectElement;
    expect(selStatus.value).toBe('3');

    selAlarme.value = '8';
    selAlarme.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(100);
    expect(selStatus.value).toBe('2');
  });

  it('iniciar execucao da OS recarrega as listas ignorando o cache do servidor', async () => {
    await carregarPagina();

    const payloadPendente = payloadCompleto();
    (payloadPendente.data as any).executing_orders = [];
    (payloadPendente.data as any).pending_orders = [
      {
        id: 9, alarme_id: 7, alarme_nome: 'ESCOLA Y', numero_os: 'OS-9',
        problemas: 'Central nao arma', ip: '10.0.0.7', conta: 777,
      },
    ];

    const fetchMock = vi.fn(async (url: string, opts?: { method?: string }) => {
      if (opts?.method === 'POST') {
        return { ok: true, json: async () => ({ success: true, data: { message: 'ok' } }) };
      }
      return { ok: true, json: async () => payloadPendente };
    });
    (window as any).fetchWithTimeout = fetchMock;

    const busca = document.getElementById('filtroBuscaHistorico') as HTMLInputElement;
    busca.value = 'x';
    busca.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);

    const btnIniciar = document.querySelector('.btn-start-os') as HTMLButtonElement | null;
    expect(btnIniciar).toBeTruthy();
    btnIniciar!.click();
    await vi.advanceTimersByTimeAsync(500);

    const urls = fetchMock.mock.calls.map((c: unknown[]) => String(c[0]));
    expect(urls.some((u) => u.includes('api_manutencao_alarmes'))).toBe(true);
    // GET de recarga apos o POST start_os precisa vir com nocache=1, senao o
    // servidor devolve as listas cacheadas (OS ainda pendente por ate 30s).
    expect(urls.some((u) => u.includes('nocache=1'))).toBe(true);
  });

  it('retornar execucao confirma, envia return_os e recarrega ignorando cache', async () => {
    await carregarPagina();
    await recarregarDados();

    const fetchMock = vi.fn(async (url: string, opts?: { method?: string; body?: string }) => {
      if (opts?.method === 'POST') {
        return { ok: true, json: async () => ({ success: true, data: { message: 'retornada' } }) };
      }
      return { ok: true, json: async () => payloadCompleto() };
    });
    (window as any).fetchWithTimeout = fetchMock;
    (window as any).showConfirm = vi.fn().mockResolvedValue(true);

    const btnRetornar = document.querySelector('.btn-return-os') as HTMLButtonElement | null;
    expect(btnRetornar).toBeTruthy();
    btnRetornar!.click();
    await vi.advanceTimersByTimeAsync(500);

    expect((window as any).showConfirm).toHaveBeenCalled();
    const posts = fetchMock.mock.calls.filter((c: unknown[]) => (c[1] as any)?.method === 'POST');
    expect(posts.length).toBe(1);
    const body = JSON.parse(String((posts[0][1] as any).body));
    expect(body.action).toBe('return_os');
    expect(body.os_id).toBe('9');
    expect(body.alarme_id).toBe('7');

    const urls = fetchMock.mock.calls.map((c: unknown[]) => String(c[0]));
    expect(urls.some((u) => u.includes('nocache=1'))).toBe(true);
  });

  it('apos finalizar, submit some e so resta o botao Finalizar (limpar volta ao form)', async () => {
    await carregarPagina();
    await recarregarDados();
    (document.querySelector('.btn-finalizar-os') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(100);
    expect(getSelect().value).toBe('7');

    (window as any).fetchWithTimeout = vi.fn(async (url: string, opts?: { method?: string }) => {
      if (opts?.method === 'POST') {
        return { ok: true, json: async () => ({ success: true, data: { message: 'ok' } }) };
      }
      return { ok: true, json: async () => payloadCompleto() };
    });

    (document.getElementById('descricao') as HTMLTextAreaElement).value = 'Servico realizado no alarme.';
    const form = document.getElementById('formManutencaoAlarme') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(500);

    const btnSalvar = document.getElementById('btnSalvarManutencao') as HTMLButtonElement;
    const btnFinalizar = document.getElementById('btnFinalizarManutencao') as HTMLButtonElement;
    // Regressao: o finally reabilitava o submit e ele ficava visivel junto do
    // Finalizar; clicar nele reenviava a finalizacao e o servidor rejeitava.
    expect(btnSalvar.classList.contains('d-none')).toBe(true);
    expect(btnFinalizar.classList.contains('d-none')).toBe(false);

    btnFinalizar.click();
    await vi.advanceTimersByTimeAsync(100);

    expect(btnSalvar.classList.contains('d-none')).toBe(false);
    expect(btnFinalizar.classList.contains('d-none')).toBe(true);
    expect(btnSalvar.textContent).toContain('Registrar Manutenção');
  });

  it('relatorio PDF traz as fotos da OS em layout retrato com quebra de pagina', async () => {
    await carregarPagina();

    const escrito: string[] = [];
    const fakeWin = {
      document: {
        open: vi.fn(),
        write: vi.fn((html: string) => { escrito.push(html); }),
        close: vi.fn(),
      },
      focus: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(fakeWin as any);

    const payloadHistorico = {
      success: true,
      data: {
        alarme: [],
        procedimento_options: [],
        status_options: [],
        defaults: {},
        pending_orders: [],
        executing_orders: [],
        historico: [
          {
            id: 9, numero_os: 'OS-9', alarme_id: 7, conta: '777', alarme_nome: 'ESCOLA Y',
            ip: '10.0.0.7', local_servico: 'ESCOLA Y', endereco_servico: 'RUA Y, 7',
            procedimento_nome: 'Reparo', status_nome: 'Operante', tecnico: 'Joao',
            descricao: 'Servico realizado', pecas_previstas: 'Bateria', usuario_nome: 'Admin',
            data_execucao: '2026-12-14 10:00:00', problemas: 'Nao arma',
          },
        ],
        pagination: { total: 1, page: 1, total_pages: 1 },
      },
    };
    const fetchMock = vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('api_listar_anexos')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: {
              data: [
                { id: 1, mime_type: 'image/jpeg', nome_original: 'foto.jpg', url: 'http://x/img.jpg', thumbnails: { small: null, medium: 'http://x/img_md.jpg' } },
              ],
              total: 1,
            },
          }),
        };
      }
      return { ok: true, json: async () => payloadHistorico };
    });
    (window as any).fetchWithTimeout = fetchMock;

    const busca = document.getElementById('filtroBuscaHistorico') as HTMLInputElement;
    busca.value = 'x';
    busca.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);

    (document.getElementById('btnExportarPdfHistorico') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(500);

    expect(fetchMock.mock.calls.some((c: unknown[]) => String(c[0]).includes('manutencao_alarme_id=9'))).toBe(true);
    expect(escrito.length).toBe(1);
    const html = escrito[0];
    expect(html).toContain('@page');
    expect(html).toContain('portrait');
    expect(html).toContain('break-inside: avoid');
    expect(html).toContain('OS-9');
    expect(html).toContain('Guarda Municipal de Londrina');
    expect(html).toContain('tela_fundo-640.webp');
    expect(html).toContain('http://x/img_md.jpg');
    expect(html).not.toContain('Sem fotos anexadas');
  });

  it('ordens em execucao mostram o Status no lugar do IP', async () => {
    await carregarPagina();
    await recarregarDados();

    const corpo = document.getElementById('ordensExecutandoBody') as HTMLElement;
    expect(corpo.textContent).toContain('MANUTENCAO');
    expect(corpo.textContent).not.toContain('10.0.0.7');
  });

  it('limpar filtro limpa o select do alarme', async () => {
    await carregarPagina();
    await recarregarDados();
    (document.querySelector('.btn-finalizar-os') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(100);
    expect(getSelect().value).toBe('7');

    (document.getElementById('btnLimparFiltroHistorico') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(100);

    expect(getSelect().value).toBe('');
  });
});
