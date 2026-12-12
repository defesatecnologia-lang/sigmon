import { beforeEach, describe, expect, it, vi } from 'vitest';

import { initNovoModeloAlarme } from '../../src/assets/js/utils/modelo-alarme-modal';

/**
 * Regressao: nenhuma mensagem do navegador (balao de validacao HTML5,
 * confirm/prompt nativos) — apenas as mensagens do sistema
 * (toast .was-validated e modal showConfirm/showSuccessModal).
 */

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function dispatchSubmit(form: HTMLFormElement, submitter?: HTMLElement): Event {
    const event = new Event('submit', { bubbles: true, cancelable: true });
    if (submitter) {
        Object.defineProperty(event, 'submitter', { value: submitter });
    }
    form.dispatchEvent(event);
    return event;
}

describe('mensagens do sistema no lugar das do navegador', () => {
    beforeEach(() => {
        vi.resetModules();
        document.body.innerHTML = '';
        delete (window as unknown as { bootstrap?: unknown }).bootstrap;
        delete (window as unknown as { showConfirm?: unknown }).showConfirm;
        delete (window as unknown as { showToast?: unknown }).showToast;
        delete (window as unknown as { handleApiError?: unknown }).handleApiError;
        (window as unknown as { confirm?: unknown }).confirm = vi.fn(() => true);
    });

    it('form POST tradicional invalido: bloqueia com toast do sistema, sem balao nativo', async () => {
        document.body.innerHTML = `
            <form id="formTeste" method="post">
                <div>
                    <input type="text" name="conta" id="contaCampo" required>
                    <div class="invalid-feedback">Informe a conta.</div>
                </div>
                <button type="submit" id="btnSalvar">Salvar</button>
            </form>`;

        await import('../../src/assets/js/utils/ui-utils');
        const toast = vi.fn();
        window.showToast = toast;

        const form = document.getElementById('formTeste') as HTMLFormElement;
        const event = dispatchSubmit(form);

        expect(form.noValidate).toBe(true);
        expect(event.defaultPrevented).toBe(true);
        expect(form.classList.contains('was-validated')).toBe(true);
        expect(document.getElementById('contaCampo')?.classList.contains('is-invalid')).toBe(true);
        expect(toast).toHaveBeenCalledWith('Informe a conta.', 'warning');
        expect(window.confirm).not.toHaveBeenCalled();
    });

    it('data-confirm: confirmacao no modal do sistema e envio refeito uma vez', async () => {
        document.body.innerHTML = `
            <form id="formTeste" method="post" data-confirm="Tem certeza que deseja excluir este registro?">
                <input type="hidden" name="id" value="7">
                <button type="submit" id="btnExcluir">Excluir</button>
            </form>`;

        await import('../../src/assets/js/utils/ui-utils');
        const confirmar = vi.fn(async () => true);
        window.showConfirm = confirmar;

        const form = document.getElementById('formTeste') as HTMLFormElement;
        const requestSubmit = vi.fn();
        (form as unknown as { requestSubmit: unknown }).requestSubmit = requestSubmit;

        dispatchSubmit(form, document.getElementById('btnExcluir') as HTMLElement);
        await tick();

        expect(confirmar).toHaveBeenCalledWith(
            'Confirmar',
            'Tem certeza que deseja excluir este registro?',
            'Sim, excluir'
        );
        expect(requestSubmit).toHaveBeenCalledTimes(1);
        expect(form.dataset.sigmonConfirmed).toBeUndefined();
        expect(window.confirm).not.toHaveBeenCalled();
    });

    it('data-confirm cancelado no modal do sistema: nada e enviado', async () => {
        document.body.innerHTML = `
            <form id="formTeste" method="post" data-confirm="Excluir esta anotacao?">
                <button type="submit">Excluir</button>
            </form>`;

        await import('../../src/assets/js/utils/ui-utils');
        window.showConfirm = vi.fn(async () => false);

        const form = document.getElementById('formTeste') as HTMLFormElement;
        const requestSubmit = vi.fn();
        (form as unknown as { requestSubmit: unknown }).requestSubmit = requestSubmit;

        dispatchSubmit(form);
        await tick();

        expect(requestSubmit).not.toHaveBeenCalled();
        expect(window.confirm).not.toHaveBeenCalled();
    });

    it('showConfirm sem Bootstrap: modal do sistema em DOM puro, sem confirm nativo', async () => {
        await import('../../src/assets/js/utils/ui-utils');

        const promessa = window.showConfirm('Excluir anexo?', 'Deseja excluir?', 'Sim, excluir');
        const overlay = document.getElementById('appConfirmFallback');
        expect(overlay).not.toBeNull();

        const okBtn = Array.from(overlay!.querySelectorAll('button'))
            .find((b) => b.textContent === 'Sim, excluir') as HTMLButtonElement;
        expect(okBtn).toBeDefined();
        okBtn.click();

        await expect(promessa).resolves.toBe(true);
        expect(document.getElementById('appConfirmFallback')).toBeNull();
        expect(window.confirm).not.toHaveBeenCalled();
    });

    it('manutencao: sucesso/info nao vira toast, warning/danger mantidos', async () => {
        await import('../../src/assets/js/shared/manutencao-utils');
        const toast = vi.fn();
        window.showToast = toast;

        window.showMessage('success', 'Manutenção registrada com sucesso.');
        window.showMessage('success', 'Ordem de serviço cadastrada com sucesso.');
        window.showMessage('info', 'Formulário limpo');
        expect(toast).not.toHaveBeenCalled();

        window.showMessage('warning', 'Selecione um alarme.');
        expect(toast).toHaveBeenCalledWith('Selecione um alarme.', 'warning');
    });

    it('novo modelo de alarme sem Bootstrap: modal do sistema, sem prompt nativo', () => {
        document.body.innerHTML = `
            <form id="formCadastroAlarme">
                <div class="input-group">
                    <select name="modelo_alarme_id" class="form-select">
                        <option value="">Selecione um modelo...</option>
                    </select>
                    <button type="button" id="btnNovoModeloAlarme">+</button>
                </div>
            </form>`;
        (window as unknown as { prompt?: unknown }).prompt = vi.fn(() => null);

        initNovoModeloAlarme();
        (document.getElementById('btnNovoModeloAlarme') as HTMLButtonElement).click();

        const modal = document.getElementById('modalNovoModeloAlarme') as HTMLElement;
        expect(modal).not.toBeNull();
        expect(modal.style.display).toBe('block');
        expect(modal.classList.contains('show')).toBe(true);
        expect(window.prompt).not.toHaveBeenCalled();
    });
});
