import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('DEBUG fluxo de cadastro de alarme', () => {
  beforeEach(() => {
    document.body.className = 'page-cadastro_alarmes';
    document.body.innerHTML = `
      <form id="formCadastroAlarme" novalidate>
        <input type="number" name="conta" id="alarmeConta" value="12345" required>
        <select name="status" required><option value="Ativo" selected>Ativo</option></select>
        <input type="text" name="local" id="nome_local" value="ESCOLA X" required>
        <input type="text" name="endereco" id="endereco">
        <input type="text" name="numero" id="numero">
        <input type="text" name="bairro" id="bairro">
        <input type="text" name="cidade" id="cidade">
        <input type="text" name="uf" id="uf">
        <input type="text" name="cep" id="cep">
        <input type="hidden" name="local_id" id="local_id" value="7">
        <button type="submit" id="btnSubmit">Salvar</button>
        <button type="button" id="btnFinalizar" class="d-none">Finalizar</button>
      </form>
      <div id="anexosSection" class="anexos-section-pending card">
        <div class="anexos-list" data-empty-msg="Nenhum anexo cadastrado."></div>
      </div>
    `;
    window.showToast = vi.fn();
    window.showSuccessModal = vi.fn();
    (window as any).handleApiError = vi.fn();
    (window as any).APP_API_BASE = '/api/';
    (window as any).initAnexoSection = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  it('submete e chama showSuccessModal com as duas ações', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        success: true,
        code: 'CREATED',
        message: 'Recurso criado com sucesso',
        data: { resource: { alarme_id: 99, redirect: '...' }, id: 99 },
      }),
    });
    (window as any).fetchWithTimeout = fetchMock;

    vi.resetModules();
    await import('../../src/assets/js/cadastro_alarmes');

    const form = document.getElementById('formCadastroAlarme') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 50));

    console.log('showSuccessModal chamado:', (window.showSuccessModal as any).mock.calls.length);
    if ((window.showSuccessModal as any).mock.calls.length) {
      const args = (window.showSuccessModal as any).mock.calls[0];
      console.log('titulo:', args[0]);
      console.log('mensagem:', args[1]);
      console.log('acoes:', JSON.stringify(args[2]?.map((a: any) => ({ label: a.label, variant: a.variant, icon: a.icon }))));
    }
    console.log('showToast chamado:', (window.showToast as any).mock.calls);
    console.log('handleApiError chamado:', ((window as any).handleApiError as any).mock?.calls);

    expect(fetchMock).toHaveBeenCalled();
  });
});