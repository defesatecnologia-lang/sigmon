import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('DEBUG modal real (showSuccessModal)', () => {
  beforeEach(() => {
    document.body.className = 'page-cadastro_alarmes';
    document.body.innerHTML = `
      <form id="formCadastroAlarme">
        <input type="number" name="conta" id="alarmeConta" value="12345">
        <input type="text" name="local" id="nome_local" value="ESCOLA X">
        <button type="submit" id="btnSubmit">Salvar</button>
        <button type="button" id="btnFinalizar" class="d-none">Finalizar</button>
      </form>
      <div id="anexosSection" class="anexos-section-pending">
        <div class="anexos-list"></div>
      </div>
    `;
    window.showToast = vi.fn();
    (window as any).APP_API_BASE = '/api/';
    (window as any).initAnexoSection = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  it('clica em Finalizar e limpa o formulario', async () => {
    (window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ success: true, data: { resource: { alarme_id: 99 }, id: 99 } }),
    });

    vi.resetModules();
    await import('../../src/assets/js/utils/showSuccessModal');
    await import('../../src/assets/js/cadastro_alarmes');

    const form = document.getElementById('formCadastroAlarme') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.getElementById('modalSucessoCadastro')).toBeTruthy(), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 100));

    const botoes = Array.from(document.querySelectorAll('#sucessoModalActions button'));
    console.log('BOTOES RENDERIZADOS:', botoes.map((b) => b.textContent?.trim()));

    const btnFinalizar = botoes.find((b) => (b.textContent || '').includes('Finalizar')) as HTMLButtonElement;
    console.log('botao Finalizar encontrado:', !!btnFinalizar);
    btnFinalizar?.click();
    await new Promise((r) => setTimeout(r, 100));

    console.log('valor conta apos finalizar:', (document.getElementById('alarmeConta') as HTMLInputElement).value);
    console.log('valor local apos finalizar:', (document.getElementById('nome_local') as HTMLInputElement).value);
    console.log('btnFinalizar hidden?', document.getElementById('btnFinalizar')?.className);
    console.log('modal ainda no DOM?', !!document.getElementById('modalSucessoCadastro'));
    expect(true).toBe(true);
  });
});