export interface SuccessModalAction {
    /** Texto do botao */
    label: string;
    /** Icone FontAwesome (sem o prefixo "fas fa-") */
    icon?: string;
    /** Variante Bootstrap do botao (default: success) */
    variant?: 'success' | 'primary' | 'outline-primary' | 'outline-secondary';
    /** Executado apos o modal fechar */
    onClick?: () => void;
}

function escapeText(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function fecharModalSucesso(): void {
    const modalEl = document.getElementById('modalSucessoCadastro');
    if (modalEl && typeof window.bootstrap !== 'undefined' && window.bootstrap?.Modal) {
        window.bootstrap.Modal.getInstance(modalEl)?.hide();
    }
}

function renderAcoes(container: HTMLElement | null, actions?: SuccessModalAction[]): void {
    if (!container) return;

    if (!actions || actions.length === 0) {
        container.innerHTML = '<button type="button" class="btn btn-success px-3 flex-shrink-0" data-bs-dismiss="modal"><i class="fas fa-check me-2"></i>OK</button>';
        return;
    }

    container.innerHTML = actions.map((action, index) => {
        const variant = action.variant || 'success';
        const icon = action.icon ? `<i class="fas fa-${escapeText(action.icon)} me-2"></i>` : '';
        return `<button type="button" class="btn btn-${escapeText(variant)} px-3 flex-shrink-0" data-action-index="${index}">${icon}${escapeText(action.label)}</button>`;
    }).join('');

    container.querySelectorAll<HTMLButtonElement>('[data-action-index]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const action = actions[Number(btn.getAttribute('data-action-index'))];
            fecharModalSucesso();
            action?.onClick?.();
        });
    });
}

function showSuccessModal(title?: string, message?: string, actions?: SuccessModalAction[]): void {
    try {
        let modalEl = document.getElementById('modalSucessoCadastro');
        if (!modalEl) {
            const div = document.createElement('div');
            div.innerHTML = [
                '<div class="modal fade" id="modalSucessoCadastro" tabindex="-1" data-bs-backdrop="static">',
                '<div class="modal-dialog modal-dialog-centered">',
                '<div class="modal-content border-0">',
                '<div class="modal-body py-4" id="sucessoModalBody"></div>',
                '</div></div></div>'
            ].join('\n');
            const firstChild = div.firstElementChild;
            if (firstChild) document.body.appendChild(firstChild);
            modalEl = document.getElementById('modalSucessoCadastro');
        }

        const body = document.getElementById('sucessoModalBody');
        if (body) {
            body.innerHTML = [
                '<div class="d-flex align-items-center gap-3">',
                '<div><span class="success-icon"><i class="fas fa-check-circle fa-3x text-success"></i></span></div>',
                '<div class="flex-grow-1">',
                `<h5 class="fw-bold mb-1" id="sucessoModalTitle">${escapeText(title || 'Cadastro Realizado!')}</h5>`,
                `<p class="text-muted mb-0" id="sucessoModalMessage">${escapeText(message || 'O registro foi concluído com sucesso.')}</p>`,
                '</div></div>',
                '<div class="d-flex justify-content-end gap-2 mt-3 flex-wrap" id="sucessoModalActions"></div>'
            ].join('');
            renderAcoes(body.querySelector('#sucessoModalActions'), actions);
        }

        if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Modal && modalEl) {
            const modal = new window.bootstrap.Modal(modalEl);
            modal.show();
        }
    } catch (e) {
        console.warn('showSuccessModal fallback:', e);
        if (typeof window.showToast === 'function') {
            window.showToast(message || title || 'Cadastro realizado com sucesso!', 'success');
        }
    }
}

window.showSuccessModal = showSuccessModal;
export {};
