import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('Cadastro de câmeras — busca de local cadastrado no Nome/Local', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = 'page-cadastro_cameras';
    document.body.innerHTML = `
      <form id="formCadastroCamera">
        <select id="marcaSelect" name="marca_id"><option value="">Selecione...</option></select>
        <input type="checkbox" id="toggleModeloExistente">
        <div id="modeloContainer"><input type="text" name="novo_modelo_nome" required></div>
        <div id="loadingOverlay"></div>
        <button id="btnSubmit" type="button"></button>

        <select name="tipo_local_id" id="tipo_local_id">
          <option value="">Selecione...</option>
          <option value="1">UBS</option>
          <option value="3">Escola</option>
        </select>
        <select name="regiao_id">
          <option value="">Selecione...</option>
          <option value="2">NORTE</option>
          <option value="5">SUL</option>
        </select>
        <select name="secretaria_id">
          <option value="">Selecione...</option>
          <option value="7">SME</option>
        </select>
        <div class="position-relative">
          <input type="text" name="nome_local" id="nome_local" required>
        </div>
        <input type="text" name="descricao_posicao">

        <div id="alarmeWrapper">
          <input type="checkbox" id="temAlarme" name="tem_alarme" value="1">
          <div id="containerAlarmeConta">
            <input type="text" name="alarme_conta" id="alarmeConta">
            <div class="invalid-feedback" id="alarmeContaFeedback"></div>
          </div>
        </div>

        <input type="text" name="cep" id="cep" value="99999-999">
        <input type="text" name="uf" id="uf">
        <input type="text" name="cidade" id="cidade">
        <input type="text" name="bairro" id="bairro">
        <select name="tipo_logradouro" id="tipo_logradouro">
          <option value="">Selecione...</option>
          <option value="RUA">RUA</option>
        </select>
        <input type="text" name="logradouro" id="logradouro">
        <input type="text" name="numero" id="numero">
        <input type="text" name="complemento" id="complemento">
        <input type="text" name="coordenadas" id="coordenadas">
      </form>
    `;

    window.showToast = vi.fn();
    (window as any).APP_API_BASE = '/api/';
    (window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          data: [{
            id: 42,
            nome: 'Escola Municipal',
            logradouro: 'Rua Principal',
            numero: '100',
            bairro: 'Centro',
            cidade: 'Londrina',
            uf: 'PR',
            cep: '86010000',
            descricao_posicao: 'Predio A',
            regiao_id: 2,
            regiao_nome: 'NORTE',
            secretaria_id: 7,
            secretaria_nome: 'SME',
            tipo_local_id: 3,
            tipo_local_nome: 'Escola',
            tipo_logradouro_nome: 'RUA',
            latitude: -23.31,
            longitude: -51.16,
            tem_alarme: 1,
            alarme_conta: 12345,
          }],
          count: 1,
        },
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  it('busca o local digitado e preenche endereco completo, tipo, regiao, secretaria, coordenadas e alarme ao selecionar', async () => {
    vi.resetModules();
    await import('../../src/assets/js/cadastro_cameras');

    const input = document.getElementById('nome_local') as HTMLInputElement;
    input.value = 'Escola';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.advanceTimersByTimeAsync(350);

    const dropdown = document.querySelector('.autocomplete-dropdown-camera') as HTMLElement;
    expect(dropdown.children).toHaveLength(1);

    const item = dropdown.firstElementChild as HTMLElement;
    // Linha secundaria com endereco/secretaria para identificar o local.
    expect(item.textContent).toContain('Escola Municipal');
    expect(item.textContent).toContain('Rua Principal, nº 100');
    expect(item.textContent).toContain('Londrina/PR');
    expect(item.textContent).toContain('SME');

    item.click();

    const campo = (name: string): HTMLInputElement | HTMLSelectElement =>
      document.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement;

    // O nomeLocal nao pode ser limpo pelo preenchimento do Tipo de Local.
    expect(input.value).toBe('Escola Municipal');
    expect(campo('tipo_local_id').value).toBe('3');
    expect(campo('descricao_posicao').value).toBe('Predio A');
    expect(campo('regiao_id').value).toBe('2');
    expect(campo('secretaria_id').value).toBe('7');

    // Endereco completo (CEP formatado pela mascara do campo).
    expect(campo('cep').value).toBe('86010-000');
    expect(campo('uf').value).toBe('PR');
    expect(campo('cidade').value).toBe('Londrina');
    expect(campo('bairro').value).toBe('Centro');
    expect(campo('tipo_logradouro').value).toBe('RUA');
    expect(campo('logradouro').value).toBe('Rua Principal');
    expect(campo('numero').value).toBe('100');
    expect(campo('coordenadas').value).toBe('-23.31, -51.16');

    // Central de alarme do local: checkbox marcado, container visivel e conta preenchida.
    const temAlarme = document.getElementById('temAlarme') as HTMLInputElement;
    const alarmeConta = document.getElementById('alarmeConta') as HTMLInputElement;
    expect(temAlarme.checked).toBe(true);
    expect(document.getElementById('containerAlarmeConta')?.classList.contains('visivel')).toBe(true);
    expect(alarmeConta.disabled).toBe(false);
    expect(alarmeConta.value).toBe('12345');
  });
});
