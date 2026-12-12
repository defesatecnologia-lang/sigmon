import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('Cadastro de alarmes — campo conta com erro', () => {
    let form: HTMLFormElement;
    let input: HTMLInputElement;
    let feedback: HTMLElement;

    beforeEach(async () => {
        document.head.innerHTML = '<meta name="csrf-token" content="token-teste">';
        document.body.className = 'page-cadastro_alarmes';
        document.body.innerHTML = `
            <form id="formCadastroAlarme">
                <input type="number" name="conta" id="alarmeConta" min="1" required>
                <div class="invalid-feedback" id="alarmeContaFeedback">Informe a conta.</div>
                <div class="valid-feedback" id="alarmeContaOkFeedback">Conta disponível.</div>
                <input type="text" name="local" id="nome_local" required value="Central Norte">
                <button id="btnSubmit" type="submit"></button>
            </form>
        `;

        window.showToast = vi.fn();
        window.showSuccessModal = vi.fn();
        (window as any).handleApiError = vi.fn();
        (window as any).APP_API_BASE = '/api/';
        (window as any).fetchWithTimeout = vi.fn();

        vi.resetModules();
        await import('../../src/assets/js/cadastro_alarmes');

        form = document.getElementById('formCadastroAlarme') as HTMLFormElement;
        input = document.getElementById('alarmeConta') as HTMLInputElement;
        feedback = document.getElementById('alarmeContaFeedback') as HTMLElement;
    });

    // Verificacao dinamica (api_alarmes?conta=) responde disponivel; o erro
    // so vem do POST de cadastro (revalidacao do servidor).
    function mockPostDuplicado() {
        (window.fetchWithTimeout as any).mockImplementation(async (url: string) => {
            if (String(url).includes('api_alarmes')) {
                return { ok: true, json: async () => ({ success: true, data: [], pagination: { total: 0 } }) };
            }
            return {
                ok: false,
                status: 422,
                json: async () => ({ success: false, message: 'Ja existe um alarme cadastrado com a conta 12345.' })
            };
        });
    }

    function mockExistenciaConta(total: number) {
        (window.fetchWithTimeout as any).mockImplementation(async (url: string) => {
            if (String(url).includes('api_alarmes')) {
                return {
                    ok: true,
                    json: async () => ({ success: true, data: total > 0 ? [{ conta: 12345 }] : [], pagination: { total } })
                };
            }
            return { ok: true, json: async () => ({ success: true, data: { id: 9 } }) };
        });
    }

    it('marca o campo em vermelho quando a API informa conta duplicada', async () => {
        mockPostDuplicado();
        input.value = '12345';

        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(input.classList.contains('is-invalid')).toBe(true);
        });
        expect(feedback.textContent).toBe('Ja existe um alarme cadastrado com a conta 12345.');
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(window.handleApiError).toHaveBeenCalled();
    });

    it('remove o realce ao digitar uma nova conta', async () => {
        mockPostDuplicado();
        input.value = '12345';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(input.classList.contains('is-invalid')).toBe(true);
        });

        input.value = '54321';
        input.dispatchEvent(new Event('input', { bubbles: true }));

        expect(input.classList.contains('is-invalid')).toBe(false);
        expect(input.classList.contains('is-valid')).toBe(true);
    });

    it('avisa durante a digitacao quando a conta ja existe', async () => {
        mockExistenciaConta(1);
        input.value = '12345';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        // blur dispara a verificacao na hora (sem esperar o debounce)
        input.dispatchEvent(new Event('blur', { bubbles: true }));

        await vi.waitFor(() => {
            expect(input.classList.contains('is-invalid')).toBe(true);
        }, { timeout: 3000, interval: 20 });
        expect(feedback.textContent).toContain('12345');
        const urls = (window.fetchWithTimeout as any).mock.calls.map((c: unknown[]) => String(c[0]));
        expect(urls.some((u: string) => u.includes('api_alarmes') && u.includes('conta=12345'))).toBe(true);
    });

    it('libera o campo quando a conta nao existe', async () => {
        mockExistenciaConta(0);
        input.value = '67890';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('blur', { bubbles: true }));

        await vi.waitFor(() => {
            expect(input.classList.contains('is-valid')).toBe(true);
        }, { timeout: 3000, interval: 20 });
        expect(input.classList.contains('is-invalid')).toBe(false);
    });

    it('impede o envio sem chamar o cadastro quando a conta ja existe', async () => {
        mockExistenciaConta(1);
        input.value = '12345';

        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(input.classList.contains('is-invalid')).toBe(true);
        }, { timeout: 3000, interval: 20 });
        const urls = (window.fetchWithTimeout as any).mock.calls.map((c: unknown[]) => String(c[0]));
        expect(urls.some((u: string) => u.includes('api_cadastrar_alarmes'))).toBe(false);
    });
});
