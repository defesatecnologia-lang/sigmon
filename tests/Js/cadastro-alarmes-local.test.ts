import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('Cadastro de alarme — autopreenchimento do local', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = 'page-cadastro_alarmes';
    document.body.innerHTML = `
      <form id="formCadastroAlarme">
        <input type="number" name="conta" id="alarmeConta">
        <div class="position-relative">
          <input type="text" name="local" id="nome_local">
        </div>
        <input type="text" name="endereco" id="endereco">
        <input type="text" name="numero" id="numero">
        <input type="text" name="bairro" id="bairro">
        <input type="text" name="cidade" id="cidade">
        <input type="text" name="uf" id="uf">
        <input type="text" name="cep" id="cep">
        <input type="hidden" name="local_id" id="local_id">
        <select name="regiao">
          <option value="">Selecione...</option>
          <option value="CENTRO">CENTRO</option>
          <option value="NORTE">NORTE</option>
        </select>
        <button type="submit" id="btnSubmit"></button>
      </form>
    `;

    window.showToast = vi.fn();
    window.showSuccessModal = vi.fn();
    (window as any).handleApiError = vi.fn();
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
            cep: '86010-000',
            regiao_id: 2,
            regiao_nome: 'Norte',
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

  it('preenche endereco, numero, bairro, cidade, uf, cep, local_id e regiao ao selecionar o local', async () => {
    vi.resetModules();
    await import('../../src/assets/js/cadastro_alarmes');

    const input = document.getElementById('nome_local') as HTMLInputElement;
    input.value = 'Escola';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.advanceTimersByTimeAsync(350);

    const dropdown = document.querySelector('.autocomplete-dropdown-camera') as HTMLElement;
    expect(dropdown.children).toHaveLength(1);

    (dropdown.firstElementChild as HTMLElement).click();

    expect(input.value).toBe('Escola Municipal');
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
    await import('../../src/assets/js/cadastro_alarmes');

    const conta = document.getElementById('alarmeConta') as HTMLInputElement;
    conta.value = '999';
    conta.dispatchEvent(new Event('input', { bubbles: true }));

    // Ainda na pagina do alarme, sair sem salvar deve ser bloqueado.
    const antes = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(antes);
    expect(antes.defaultPrevented).toBe(true);

    // PJAX: a pagina destino troca a classe do body e o snapshot move o
    // formulario para um fragmento (fora do documento). Um salvamento em
    // outra pagina (ex.: cadastro de locais, via POST) nao pode mais
    // disparar o aviso deste formulario.
    document.body.className = 'page-cadastro_locais';
    const fragment = document.createDocumentFragment();
    fragment.appendChild(document.getElementById('formCadastroAlarme')!);

    const depois = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(depois);
    expect(depois.defaultPrevented).toBe(false);
  });
});
