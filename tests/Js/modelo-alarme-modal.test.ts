import { beforeEach, describe, expect, it, vi } from 'vitest';

import { initNovoModeloAlarme } from '../../src/assets/js/utils/modelo-alarme-modal';

function montarForm(): HTMLSelectElement {
    document.body.innerHTML = `
        <form id="formCadastroAlarme">
            <div class="input-group">
                <select name="modelo_alarme_id" class="form-select">
                    <option value="">Selecione um modelo...</option>
                    <option value="1">INTELBRAS AMT 2018 EG</option>
                    <option value="2">INTELBRAS AMT 8000</option>
                </select>
                <button type="button" id="btnNovoModeloAlarme"><i class="fas fa-plus"></i></button>
            </div>
        </form>
        <div id="anexosSection"></div>
    `;
    return document.querySelector<HTMLSelectElement>('select[name="modelo_alarme_id"]') as HTMLSelectElement;
}

function mockBootstrapModal(): void {
    (window as unknown as { bootstrap: unknown }).bootstrap = {
        Modal: class {
            static instances: unknown[] = [];
            el: HTMLElement;
            shown = false;
            constructor(el: HTMLElement) {
                this.el = el;
                (this.constructor as unknown as { instances: unknown[] }).instances.push(this);
            }
            show(): void {
                this.shown = true;
            }
            hide(): void {
                this.shown = false;
            }
        }
    };
}

describe('novo modelo de central de alarme', () => {
    let select: HTMLSelectElement;

    beforeEach(() => {
        vi.resetModules();
        document.head.innerHTML = '<meta name="csrf-token" content="token-teste">';
        window.showToast = vi.fn();
        select = montarForm();
        (window as unknown as { APP_API_BASE: string }).APP_API_BASE = '/api/';
    });

    it('abre o modal ao clicar no botao +', () => {
        mockBootstrapModal();
        initNovoModeloAlarme();

        (document.getElementById('btnNovoModeloAlarme') as HTMLButtonElement).click();

        const modal = document.getElementById('modalNovoModeloAlarme');
        expect(modal).not.toBeNull();
        expect(document.getElementById('novoModeloAlarmeNome')).not.toBeNull();
    });

    it('rejeita nome curto sem chamar a API', async () => {
        mockBootstrapModal();
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        initNovoModeloAlarme();

        (document.getElementById('btnNovoModeloAlarme') as HTMLButtonElement).click();
        const input = document.getElementById('novoModeloAlarmeNome') as HTMLInputElement;
        input.value = 'A';
        (document.getElementById('btnSalvarNovoModeloAlarme') as HTMLButtonElement).click();
        await Promise.resolve();

        expect(fetchMock).not.toHaveBeenCalled();
        expect(input.classList.contains('is-invalid')).toBe(true);
        vi.unstubAllGlobals();
    });

    it('POST na API e seleciona o novo modelo no select (ordem alfabetica)', async () => {
        mockBootstrapModal();
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            status: 201,
            json: async () => ({ success: true, data: { id: 7, nome: 'INTELBRAS AMT 6000' } })
        });
        vi.stubGlobal('fetch', fetchMock);
        initNovoModeloAlarme();

        (document.getElementById('btnNovoModeloAlarme') as HTMLButtonElement).click();
        const input = document.getElementById('novoModeloAlarmeNome') as HTMLInputElement;
        input.value = 'intelbras amt 6000';
        (document.getElementById('btnSalvarNovoModeloAlarme') as HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(select.value).toBe('7');
        });

        expect(fetchMock).toHaveBeenCalledWith(
            '/api/api_modelos_alarmes',
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({ 'X-CSRF-Token': 'token-teste' })
            })
        );
        const corpo = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
        expect(corpo).toEqual({ nome: 'intelbras amt 6000' });

        // inserido entre AMT 2018 EG e AMT 8000 (ordem alfabetica)
        const valores = Array.from(select.options).map((o) => o.textContent);
        expect(valores).toEqual([
            'Selecione um modelo...',
            'INTELBRAS AMT 2018 EG',
            'INTELBRAS AMT 6000',
            'INTELBRAS AMT 8000'
        ]);
        expect(window.showToast).toHaveBeenCalledWith(
            'Modelo "INTELBRAS AMT 6000" cadastrado e selecionado.',
            'success'
        );
        vi.unstubAllGlobals();
    });

    it('mostra erro da API no feedback sem adicionar opcao', async () => {
        mockBootstrapModal();
        const fetchMock = vi.fn().mockResolvedValue({
            ok: false,
            status: 422,
            json: async () => ({ success: false, message: 'Token CSRF invalido ou ausente.' })
        });
        vi.stubGlobal('fetch', fetchMock);
        initNovoModeloAlarme();

        (document.getElementById('btnNovoModeloAlarme') as HTMLButtonElement).click();
        const input = document.getElementById('novoModeloAlarmeNome') as HTMLInputElement;
        input.value = 'NOVO MODELO X';
        (document.getElementById('btnSalvarNovoModeloAlarme') as HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(input.classList.contains('is-invalid')).toBe(true);
        });

        expect(select.options.length).toBe(3);
        expect(document.getElementById('novoModeloAlarmeFeedback')?.textContent).toBe('Token CSRF invalido ou ausente.');
        vi.unstubAllGlobals();
    });
});
