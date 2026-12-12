import { escapeHtml, sanitizeHtml } from './html';

let toastContainer: HTMLDivElement | null = null;
let confirmModal: BootstrapModal | null = null;
let confirmResolve: ((value: boolean) => void) | null = null;

function hasBootstrapModal(): boolean {
    return typeof window.bootstrap !== 'undefined' && typeof (window.bootstrap as unknown as { Modal?: unknown })?.Modal === 'function';
}

function ensureToastContainer(): HTMLDivElement {
    if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.className = 'toast-container position-fixed top-0 end-0 p-3';
        toastContainer.style.zIndex = '9999';
        document.body.appendChild(toastContainer);
    }
    return toastContainer;
}

function showToast(message: string, type: 'success' | 'danger' | 'warning' | 'info' = 'success'): void {
    const iconMap: Record<string, string> = { success: 'fa-check-circle text-success', danger: 'fa-exclamation-circle text-danger', warning: 'fa-exclamation-triangle text-warning', info: 'fa-info-circle text-info' };
    const icon = iconMap[type] || iconMap.info;
    const bgMap: Record<string, string> = { success: 'bg-success-subtle border-success', danger: 'bg-danger-subtle border-danger', warning: 'bg-warning-subtle border-warning', info: 'bg-info-subtle border-info' };
    const bgClass = bgMap[type] || bgMap.info;

    const container = ensureToastContainer();
    const id = 'toast-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5);

    const html = '<div id="' + id + '" class="toast align-items-center border-2 ' + bgClass + '" role="alert" aria-live="assertive" aria-atomic="true">'
        + '<div class="d-flex">'
        + '<div class="toast-body"><i class="fas ' + icon + ' me-2"></i>' + escapeHtml(message) + '</div>'
        + '<button type="button" class="btn-close me-2 m-auto" data-bs-dismiss="toast"></button>'
        + '</div></div>';

    container.insertAdjacentHTML('beforeend', html);
    const el = document.getElementById(id);
    if (el && typeof window.bootstrap !== 'undefined' && window.bootstrap!.Toast) {
        const toast = new window.bootstrap!.Toast(el, { delay: 3000 });
        toast.show();
        el.addEventListener('hidden.bs.toast', function () { el.remove(); });
    } else {
        setTimeout(function () { if (el) el.remove(); }, 3500);
    }
}

function resolveConfirm(value: boolean): void {
    if (!confirmResolve) return;
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve(value);
}

function ensureConfirmModal(): BootstrapModal {
    if (confirmModal) return confirmModal;

    const modalHtml = document.createElement('div');
    modalHtml.innerHTML = [
        '<div class="modal fade" tabindex="-1" role="dialog" id="appConfirmModal">',
        '<div class="modal-dialog modal-dialog-centered">',
        '<div class="modal-content">',
        '<div class="modal-header">',
        '<h5 class="modal-title" id="appConfirmTitle">Confirmar</h5>',
        '<button type="button" class="btn-close" data-bs-dismiss="modal"></button>',
        '</div>',
        '<div class="modal-body" id="appConfirmBody"></div>',
        '<div class="modal-footer">',
        '<button type="button" class="btn btn-secondary" data-bs-dismiss="modal" id="appConfirmCancel">Cancelar</button>',
        '<button type="button" class="btn btn-danger" id="appConfirmOk">Sim, excluir</button>',
        '</div></div></div></div>'
    ].join('\n');

    document.body.appendChild(modalHtml.firstElementChild!);

    confirmModal = new window.bootstrap!.Modal(document.getElementById('appConfirmModal')!, { backdrop: 'static', keyboard: false });

    document.getElementById('appConfirmOk')!.addEventListener('click', function () {
        resolveConfirm(true);
        confirmModal!.hide();
    });

    document.getElementById('appConfirmCancel')!.addEventListener('click', function () {
        resolveConfirm(false);
    });

    document.getElementById('appConfirmModal')!.addEventListener('hidden.bs.modal', function () {
        resolveConfirm(false);
    });

    return confirmModal;
}

/**
 * Confirmacao do sistema sem Bootstrap JS: modal simples em DOM puro.
 * Substitui o confirm nativo do navegador em qualquer cenario.
 */
function showConfirmFallback(title: string, htmlContent: string, confirmText: string): Promise<boolean> {
    return new Promise<boolean>(function (resolve) {
        document.getElementById('appConfirmFallback')?.remove();

        const overlay = document.createElement('div');
        overlay.id = 'appConfirmFallback';
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.style.cssText =
            'position:fixed;inset:0;z-index:20000;display:flex;align-items:center;' +
            'justify-content:center;background:rgba(0,0,0,.45);padding:16px';

        const box = document.createElement('div');
        box.style.cssText =
            'background:#fff;border-radius:10px;max-width:480px;width:100%;padding:22px;' +
            'box-shadow:0 10px 40px rgba(0,0,0,.25);font-family:inherit';

        const heading = document.createElement('h5');
        heading.className = 'fw-bold mb-2';
        heading.textContent = title || 'Confirmar';

        const body = document.createElement('div');
        body.className = 'text-dark mb-3';
        body.innerHTML = sanitizeHtml(htmlContent || '');

        const footer = document.createElement('div');
        footer.className = 'd-flex justify-content-end gap-2';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-secondary';
        cancelBtn.textContent = 'Cancelar';

        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'btn btn-danger';
        okBtn.textContent = confirmText || 'Sim, excluir';

        let settled = false;
        const finish = (value: boolean): void => {
            if (settled) return;
            settled = true;
            overlay.remove();
            document.removeEventListener('keydown', onKeyDown);
            resolve(value);
        };
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') finish(false);
        };

        cancelBtn.addEventListener('click', () => finish(false));
        okBtn.addEventListener('click', () => finish(true));
        overlay.addEventListener('click', (event: MouseEvent) => {
            if (event.target === overlay) finish(false);
        });
        document.addEventListener('keydown', onKeyDown);

        footer.append(cancelBtn, okBtn);
        box.append(heading, body, footer);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        cancelBtn.focus();
    });
}

function showConfirm(title: string, htmlContent: string, confirmText?: string): Promise<boolean> {
    const confirmLabel = confirmText || 'Sim, excluir';

    if (!hasBootstrapModal()) {
        return showConfirmFallback(title, htmlContent, confirmLabel);
    }

    return new Promise<boolean>(function (resolve) {
        confirmResolve = resolve;
        try {
            const modal = ensureConfirmModal();

            const titleEl = document.getElementById('appConfirmTitle');
            if (titleEl) titleEl.textContent = title || 'Confirmar';

            const bodyEl = document.getElementById('appConfirmBody');
            if (bodyEl) bodyEl.innerHTML = sanitizeHtml(htmlContent || '');

            const okBtn = document.getElementById('appConfirmOk');
            if (okBtn) okBtn.textContent = confirmLabel;

            modal.show();
        } catch (e) {
            console.warn('showConfirm fallback:', e);
            confirmResolve = null;
            void showConfirmFallback(title, htmlContent, confirmLabel).then(resolve);
        }
    });
}

function handleApiError(error: unknown, fallbackMessage: string = 'Erro inesperado.'): string {
    const message = error instanceof Error ? error.message : fallbackMessage;
    console.error(fallbackMessage, error);
    showToast(message, 'danger');
    return message;
}

// ---------------------------------------------------------------------------
// Mensagens do sistema no lugar das do navegador
//
// - Validacao HTML5: nenhum formulario exibe o balao nativo ("Preencha este
//   campo..."). Os forms recebem novalidate e, quando invalidos pelo submit
//   "puro" (POST tradicional, sem handler AJAX), o envio e bloqueado aqui com
//   toast do sistema + .was-validated/.is-invalid + foco no primeiro erro.
// - Confirmacoes: submit de form/botao com data-confirm, ou .js-confirm-excluir,
//   e interceptado em captura e confirmado no modal do sistema (showConfirm),
//   nunca no confirm do navegador. Apos confirmar, o submit e refeito uma
//   unica vez (dataset.sigmonConfirmed) preservando o submitter.
// ---------------------------------------------------------------------------

type InvalidField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function firstInvalidField(form: HTMLFormElement): InvalidField | null {
    const elements = form.elements;
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i] as InvalidField;
        if (!el || !(el instanceof Element)) continue;
        if (el.hasAttribute('disabled')) continue;
        const type = (el as HTMLInputElement).type;
        if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') continue;
        const validity = (el as HTMLInputElement).validity;
        if (validity && !validity.valid) return el;
    }
    return null;
}

function invalidFeedbackText(field: InvalidField): string {
    const describedBy = field.getAttribute('aria-describedby');
    if (describedBy) {
        for (const id of describedBy.split(/\s+/)) {
            const text = document.getElementById(id)?.textContent?.trim();
            if (text) return text;
        }
    }

    const form = field.form;
    let scope: HTMLElement | null = field.parentElement;
    while (scope && scope !== form && scope !== document.body) {
        const feedback = scope.querySelector(':scope > .invalid-feedback, .invalid-feedback');
        const text = feedback?.textContent?.trim();
        if (text) return text;
        scope = scope.parentElement;
    }

    return (field as HTMLInputElement).validationMessage?.trim() || '';
}

/**
 * Exibe o erro de validacao do formulario com toast do sistema (sem o balao
 * nativo do navegador), marca o campo e devolve o foco a ele.
 * Retorna o primeiro campo invalido, ou null se o formulario for valido.
 */
function reportInvalidForm(form: HTMLFormElement): InvalidField | null {
    const field = firstInvalidField(form);
    if (!field) return null;

    form.classList.add('was-validated');
    field.classList.add('is-invalid');

    const message = invalidFeedbackText(field) || 'Preencha os campos obrigatorios destacados.';
    const toastFn = typeof window.showToast === 'function' ? window.showToast : showToast;
    toastFn(message, 'warning');

    try { field.focus(); } catch { /* campo nao focavel: o toast ja avisa */ }
    try { field.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); } catch { /* ambiente sem scroll */ }

    return field;
}

function aplicarNoValidate(): void {
    try {
        document.querySelectorAll('form').forEach((form) => {
            if (!form.hasAttribute('data-native-validation')) {
                (form as HTMLFormElement).noValidate = true;
            }
        });
    } catch { /* ambientes de teste com DOM minimo: a delegacao por evento nao depende disto */ }
}

function formConfirmMessage(form: HTMLFormElement, submitter: Element | null): string | null {
    return form.getAttribute('data-confirm')
        || submitter?.getAttribute('data-confirm')
        || (form.classList.contains('js-confirm-excluir') ? 'Tem certeza que deseja excluir este registro?' : null)
        || form.querySelector('[data-confirm]')?.getAttribute('data-confirm')
        || null;
}

function onSubmitCaptureConfirm(event: Event): void {
    const form = event.target as HTMLFormElement | null;
    if (!form || form.tagName !== 'FORM') return;
    if (form.dataset.sigmonConfirmed === '1') return;

    const submitEvent = event as SubmitEvent;
    const submitter = (submitEvent.submitter ?? null) as Element | null;
    const message = formConfirmMessage(form, submitter);
    if (!message) return;

    event.preventDefault();
    event.stopPropagation();

    const confirmFn = typeof window.showConfirm === 'function' ? window.showConfirm : showConfirm;
    const label = /exclu/i.test(message) ? 'Sim, excluir' : 'Sim, continuar';

    void confirmFn('Confirmar', message, label).then((confirmed: boolean) => {
        if (!confirmed) return;
        form.dataset.sigmonConfirmed = '1';
        try {
            if (typeof form.requestSubmit === 'function') {
                if (submitter instanceof HTMLElement) form.requestSubmit(submitter as HTMLInputElement | HTMLButtonElement);
                else form.requestSubmit();
            } else {
                form.submit();
            }
        } catch {
            try { form.submit(); } catch { /* sem submit possivel neste ambiente */ }
        } finally {
            delete form.dataset.sigmonConfirmed;
        }
    });
}

function onSubmitInvalidForm(event: Event): void {
    // Handler da pagina (AJAX) ja chamou preventDefault() e e responsavel
    // pelo aviso (toast/showMessage proprios); nao duplicar.
    if (event.defaultPrevented) return;

    const form = event.target as HTMLFormElement | null;
    if (!form || form.tagName !== 'FORM') return;
    if (form.hasAttribute('data-native-validation')) return;

    let valid = true;
    try { valid = form.checkValidity(); } catch { return; }
    if (valid) return;

    event.preventDefault();
    reportInvalidForm(form);
}

function onInvalidSuppressNativeBubble(event: Event): void {
    // Cancela o evento invalid: o navegador nao exibe o balao nativo.
    // O feedback visual fica a cargo de .was-validated + toast do sistema.
    event.preventDefault();
}

function initSystemMessages(): void {
    aplicarNoValidate();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', aplicarNoValidate, { once: true });
    }
    document.addEventListener('app:ready', aplicarNoValidate);
    document.addEventListener('submit', onSubmitCaptureConfirm, true);
    document.addEventListener('submit', onSubmitInvalidForm);
    document.addEventListener('invalid', onInvalidSuppressNativeBubble, true);
}

const systemMessagesBound = (window as unknown as { __sigmonSystemMessagesBound?: boolean }).__sigmonSystemMessagesBound === true
    || (typeof document !== 'undefined' && (document as unknown as { __sigmonSystemMessagesBound?: boolean }).__sigmonSystemMessagesBound === true);

if (!systemMessagesBound) {
    try {
        (window as unknown as { __sigmonSystemMessagesBound?: boolean }).__sigmonSystemMessagesBound = true;
    } catch { /* continua: initSystemMessages e guardada por try abaixo */ }
    try {
        (document as unknown as { __sigmonSystemMessagesBound?: boolean }).__sigmonSystemMessagesBound = true;
    } catch { /* idem */ }
    try { initSystemMessages(); } catch { /* DOM minimo (testes): delegacao nao e critica no import */ }
}

// Preserva uma funcao ja registrada (ex.: mocks em testes que importam
// modulos de pagina apos definir window.showToast/handleApiError).
if (typeof window.showToast !== 'function') window.showToast = showToast;
if (typeof window.showConfirm !== 'function') window.showConfirm = showConfirm;
if (typeof (window as unknown as { handleApiError?: unknown }).handleApiError !== 'function') {
    (window as unknown as { handleApiError: typeof handleApiError }).handleApiError = handleApiError;
}
export { reportInvalidForm };
