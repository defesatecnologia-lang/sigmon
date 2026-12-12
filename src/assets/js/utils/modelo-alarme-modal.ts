/**
 * Modal "Novo modelo de central de alarme".
 *
 * Acionado pelo botao "+" ao lado do select "Modelo da Central"
 * (partial inc/partials/alarme-form.php, usado em cadastro e edicao).
 * Cria o modelo via POST api_modelos_alarmes e ja o seleciona no select.
 */

const MODAL_ID = 'modalNovoModeloAlarme';
const INPUT_ID = 'novoModeloAlarmeNome';
const FEEDBACK_ID = 'novoModeloAlarmeFeedback';
const SAVE_BTN_ID = 'btnSalvarNovoModeloAlarme';

interface ModeloAlarme {
  id: number;
  nome: string;
}

function escapeAttr(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function getCsrfToken(): string {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function getSelect(button: HTMLElement): HTMLSelectElement | null {
  const group = button.closest('.input-group');
  return group?.querySelector<HTMLSelectElement>('select[name="modelo_alarme_id"]') ?? null;
}

function ensureModal(): HTMLElement {
  let modalEl = document.getElementById(MODAL_ID);
  if (modalEl) return modalEl;

  const div = document.createElement('div');
  div.innerHTML = [
    `<div class="modal fade" id="${MODAL_ID}" tabindex="-1" aria-hidden="true">`,
    '<div class="modal-dialog modal-dialog-centered">',
    '<div class="modal-content">',
    '<div class="modal-header">',
    '<h5 class="modal-title"><i class="fas fa-plus me-2"></i>Novo Modelo de Central</h5>',
    '<button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button>',
    '</div>',
    '<div class="modal-body">',
    '<label class="form-label" for="' + INPUT_ID + '">Nome do modelo</label>',
    `<input type="text" class="form-control" id="${INPUT_ID}" maxlength="100" placeholder="Ex: INTELBRAS AMT 6000" autocomplete="off">`,
    `<div class="invalid-feedback" id="${FEEDBACK_ID}">Informe o nome do modelo.</div>`,
    '<div class="form-text">O modelo ficara disponivel na lista "Modelo da Central".</div>',
    '</div>',
    '<div class="modal-footer">',
    '<button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>',
    `<button type="button" class="btn btn-primary" id="${SAVE_BTN_ID}"><i class="fas fa-save me-1"></i>Salvar</button>`,
    '</div></div></div></div>'
  ].join('');
  const firstChild = div.firstElementChild;
  if (firstChild) document.body.appendChild(firstChild);
  modalEl = document.getElementById(MODAL_ID);

  const input = document.getElementById(INPUT_ID) as HTMLInputElement | null;
  input?.addEventListener('input', () => {
    if (input.value !== input.value.toUpperCase()) {
      const start = input.selectionStart;
      input.value = input.value.toUpperCase();
      input.setSelectionRange(start, start);
    }
    if (input.classList.contains('is-invalid')) {
      input.classList.remove('is-invalid');
    }
  });
  input?.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      (document.getElementById(SAVE_BTN_ID) as HTMLButtonElement | null)?.click();
    }
  });

  return modalEl as HTMLElement;
}

let modalFallbackVisivel = false;

function hasBootstrapModal(): boolean {
  return typeof window.bootstrap !== 'undefined' && typeof (window.bootstrap as unknown as { Modal?: unknown })?.Modal === 'function';
}

/** Exibe o modal do sistema sem Bootstrap JS (CSS puro) — nunca o prompt nativo. */
function exibirModalFallback(modalEl: HTMLElement): void {
  modalFallbackVisivel = true;
  modalEl.style.display = 'block';
  modalEl.classList.add('show');
  modalEl.setAttribute('aria-modal', 'true');
  modalEl.removeAttribute('aria-hidden');
  document.body.classList.add('modal-open');
  if (!document.querySelector('.modal-backdrop.show')) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop fade show';
    backdrop.id = 'modalNovoModeloAlarmeBackdrop';
    backdrop.addEventListener('click', () => fecharModal(modalEl));
    document.body.appendChild(backdrop);
  }
}

function ocultarModalFallback(modalEl: HTMLElement): void {
  modalFallbackVisivel = false;
  modalEl.classList.remove('show');
  modalEl.style.display = 'none';
  modalEl.removeAttribute('aria-modal');
  document.body.classList.remove('modal-open');
  document.getElementById('modalNovoModeloAlarmeBackdrop')?.remove();
  document.querySelectorAll('.modal-backdrop.show').forEach((b) => b.remove());
}

function fecharModal(modalEl: HTMLElement): void {
  if (modalFallbackVisivel) {
    ocultarModalFallback(modalEl);
    return;
  }
  if (hasBootstrapModal()) {
    window.bootstrap.Modal.getInstance?.(modalEl)?.hide();
  }
}

function inserirOpcao(select: HTMLSelectElement, modelo: ModeloAlarme): void {
  const valor = String(modelo.id);
  const existente = Array.from(select.options).find((o) => o.value === valor);
  if (existente) {
    existente.textContent = modelo.nome;
  } else {
    const option = document.createElement('option');
    option.value = valor;
    option.textContent = modelo.nome;

    // Mantem a ordem alfabetica da lista (primeira opcao e o placeholder).
    let referencia: HTMLOptionElement | null = null;
    for (let i = 1; i < select.options.length; i++) {
      const atual = select.options[i];
      if (atual.textContent && atual.textContent.localeCompare(modelo.nome, 'pt-BR') > 0) {
        referencia = atual;
        break;
      }
    }
    if (referencia) {
      select.insertBefore(option, referencia);
    } else {
      select.appendChild(option);
    }
  }

  select.value = valor;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function mostrarErro(input: HTMLInputElement | null, mensagem: string): void {
  const feedback = document.getElementById(FEEDBACK_ID);
  if (feedback) feedback.textContent = mensagem;
  input?.classList.add('is-invalid');
  input?.focus();
}

async function salvarModelo(select: HTMLSelectElement | null): Promise<void> {
  const input = document.getElementById(INPUT_ID) as HTMLInputElement | null;
  const btnSalvar = document.getElementById(SAVE_BTN_ID) as HTMLButtonElement | null;
  if (!input || !btnSalvar) return;

  const nome = input.value.trim();
  if (nome.length < 2) {
    mostrarErro(input, 'Informe o nome do modelo (minimo 2 caracteres).');
    return;
  }
  if (!select) {
    mostrarErro(input, 'Select de modelo nao encontrado.');
    return;
  }

  const originalHtml = btnSalvar.innerHTML;
  btnSalvar.disabled = true;
  btnSalvar.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status"></span>Salvando...';

  try {
    const response = await fetch(`${window.APP_API_BASE || ''}api_modelos_alarmes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': getCsrfToken(),
        Accept: 'application/json'
      },
      credentials: 'same-origin',
      body: JSON.stringify({ nome })
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.success) {
      const mensagem = result?.message || `Falha ao cadastrar modelo. (HTTP ${response.status})`;
      mostrarErro(input, mensagem);
      return;
    }

    const modelo: ModeloAlarme = {
      id: Number(result.data?.id),
      nome: String(result.data?.nome || nome)
    };
    if (!modelo.id || !modelo.nome) {
      mostrarErro(input, 'Resposta invalida do servidor.');
      return;
    }

    inserirOpcao(select, modelo);
    const modalEl = document.getElementById(MODAL_ID);
    if (modalEl) fecharModal(modalEl);
    window.showToast(`Modelo "${modelo.nome}" cadastrado e selecionado.`, 'success');
  } catch (error) {
    mostrarErro(input, 'Erro de conexao ao salvar o modelo.');
  } finally {
    btnSalvar.disabled = false;
    btnSalvar.innerHTML = originalHtml;
  }
}

export function initNovoModeloAlarme(): void {
  const button = document.getElementById('btnNovoModeloAlarme');
  if (!button || button.getAttribute('data-novo-modelo-init') === '1') return;
  button.setAttribute('data-novo-modelo-init', '1');

  // Cria o modal (e os listeners do input/botao salvar) ja no init da pagina.
  ensureModal();

  button.addEventListener('click', () => {
    const select = getSelect(button);
    const modalEl = ensureModal();
    const input = document.getElementById(INPUT_ID) as HTMLInputElement | null;
    if (input) {
      input.value = '';
      input.classList.remove('is-invalid');
    }
    const feedback = document.getElementById(FEEDBACK_ID);
    if (feedback) feedback.textContent = 'Informe o nome do modelo.';

    if (hasBootstrapModal()) {
      new window.bootstrap.Modal(modalEl).show();
      input?.focus();
      return;
    }

    // Sem Bootstrap JS: o mesmo modal do sistema via CSS puro (nunca prompt nativo).
    exibirModalFallback(modalEl);
    input?.focus();
  });

  const saveButton = document.getElementById(SAVE_BTN_ID);
  saveButton?.addEventListener('click', () => {
    const select = getSelect(button);
    void salvarModelo(select);
  });
}
