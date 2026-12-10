import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Fluxo pos-cadastro do alarme: modal de sucesso com "Finalizar" e
 * "Anexar imagens", revelacao da secao de anexos (#anexosSection) e limpeza
 * do formulario.
 *
 * Regressao 1: alarme-form.php incluia anexos-section.php sem definir o modo,
 * e o partial decidia o bloco pelo $modo da pagina ('cadastro'/'editar') —
 * #anexosSection nao era renderizado, entao "Anexar imagens" nunca aparecia.
 * Regressao 2: showSuccessModal dependia de window.bootstrap para exibir o
 * modal; sem ele o modal ficava display:none e nenhuma acao era clicavel.
 */
const CAMPOS = [
  'bairro', 'cep', 'cidade', 'conta', 'data_atualizacao', 'endereco', 'ip',
  'local', 'local_id', 'mac', 'modelo_alarme_id', 'numero', 'observacao',
  'pgm1', 'pgm2', 'regiao', 'status', 'uf',
];

function buildForm(): string {
  let html = '<form id="formCadastroAlarme" novalidate>';
  for (const c of CAMPOS) {
    if (c === 'regiao' || c === 'status' || c === 'modelo_alarme_id') {
      html += `<select name="${c}" id="${c}"><option value="">Selecione...</option><option value="A">A</option><option value="B">B</option></select>`;
    } else if (c === 'observacao') {
      html += `<textarea name="${c}" id="${c}" maxlength="4000" data-target="#obsCounter"></textarea><span id="obsCounter">0</span>`;
    } else {
      html += `<input type="text" name="${c}" id="${c}">`;
    }
  }
  html += '<button type="submit" id="btnSubmit">Salvar</button>';
  html += '<button type="button" id="btnFinalizar" class="d-none">Finalizar</button>';
  html += '</form>';
  // Espelha o markup de inc/partials/anexos-section.php no modo crud/pending.
  html += `<div class="anexos-section-pending card alarme-section-card mt-4 anexos-editable" id="anexosSection">
      <div class="anexos-dropzone"><i class="fas fa-cloud-upload-alt"></i></div>
      <div class="anexos-list" data-empty-msg="Nenhum anexo cadastrado."></div>
    </div>`;
  return html;
}

describe('Cadastro de alarme — anexos e finalizacao', () => {
  beforeEach(() => {
    document.body.className = 'page-cadastro_alarmes';
    document.body.innerHTML = buildForm();
    window.showToast = vi.fn();
    (window as any).APP_API_BASE = '/api/';
    (window as any).initAnexoSection = vi.fn();
    (window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ success: true, data: { resource: { alarme_id: 99 }, id: 99 } }),
    });
    delete (window as { bootstrap?: unknown }).bootstrap;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.body.className = '';
    document.querySelectorAll('.modal-backdrop').forEach((b) => b.remove());
  });

  async function carregarPagina() {
    vi.resetModules();
    await import('../../src/assets/js/utils/showSuccessModal');
    await import('../../src/assets/js/cadastro_alarmes');
  }

  async function salvar() {
    const form = document.getElementById('formCadastroAlarme') as HTMLFormElement;
    for (const c of CAMPOS) {
      const el = document.querySelector<HTMLInputElement>(`[name="${c}"]`)!;
      if (el.tagName === 'SELECT') el.value = 'A';
      else el.value = 'VALOR';
    }
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.getElementById('modalSucessoCadastro')).toBeTruthy(), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 50));
  }

  function botoesModal(): HTMLButtonElement[] {
    return Array.from(document.querySelectorAll<HTMLButtonElement>('#sucessoModalActions button'));
  }

  it('oferece "Finalizar" e "Anexar imagens" apos salvar', async () => {
    await carregarPagina();
    await salvar();

    const labels = botoesModal().map((b) => b.textContent?.trim());
    expect(labels).toContain('Finalizar');
    expect(labels).toContain('Anexar imagens');
  });

  it('exibe o modal mesmo sem window.bootstrap (nunca esconde as acoes)', async () => {
    await carregarPagina();
    await salvar();

    const modal = document.getElementById('modalSucessoCadastro') as HTMLElement;
    expect(modal.style.display).toBe('block');
    expect(botoesModal().length).toBe(2);
  });

  it('"Anexar imagens" revela a secao de anexos com o alarme_id', async () => {
    await carregarPagina();
    await salvar();

    const secao = document.getElementById('anexosSection') as HTMLElement;
    expect(secao.classList.contains('anexos-section-pending')).toBe(true);

    botoesModal().find((b) => (b.textContent || '').includes('Anexar imagens'))!.click();
    await new Promise((r) => setTimeout(r, 50));

    expect(secao.classList.contains('anexos-section-visible')).toBe(true);
    expect(secao.querySelector('.anexos-list')?.getAttribute('data-alarme-id')).toBe('99');
    expect((window as any).initAnexoSection).toHaveBeenCalledWith(secao);
    expect(document.getElementById('btnFinalizar')?.classList.contains('d-none')).toBe(false);
  });

  it('usa data.id quando a resposta nao informa resource.alarme_id', async () => {
    (window as any).fetchWithTimeout = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ success: true, data: { resource: { message: 'Alarme cadastrado!' }, id: 123 } }),
    });
    await carregarPagina();
    await salvar();

    botoesModal().find((b) => (b.textContent || '').includes('Anexar imagens'))!.click();
    await new Promise((r) => setTimeout(r, 50));

    expect(document.getElementById('anexosSection')?.classList.contains('anexos-section-visible')).toBe(true);
    expect(document.getElementById('anexosSection')?.querySelector('.anexos-list')?.getAttribute('data-alarme-id')).toBe('123');
  });

  it('"Finalizar" limpa o formulario e esconde a secao de anexos', async () => {
    await carregarPagina();
    await salvar();
    botoesModal().find((b) => (b.textContent || '').includes('Anexar imagens'))!.click();
    await new Promise((r) => setTimeout(r, 50));

    botoesModal().find((b) => (b.textContent || '').includes('Finalizar'))!.click();
    await new Promise((r) => setTimeout(r, 50));

    for (const c of CAMPOS) {
      const el = document.querySelector<HTMLInputElement>(`[name="${c}"]`)!;
      const valor = el.tagName === 'SELECT' ? el.value : el.value;
      expect(valor, `campo ${c} deveria estar limpo`).toBe('');
    }
    expect(document.getElementById('anexosSection')?.classList.contains('anexos-section-visible')).toBe(false);
    expect(document.getElementById('anexosSection')?.querySelector('.anexos-list')?.hasAttribute('data-alarme-id')).toBe(false);
    expect(document.getElementById('btnFinalizar')?.classList.contains('d-none')).toBe(true);
  });
});