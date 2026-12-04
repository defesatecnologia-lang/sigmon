import { beforeEach, describe, expect, it, vi } from 'vitest';

import '../../src/assets/js/utils/showSuccessModal';

describe('showSuccessModal', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        delete (window as { bootstrap?: unknown }).bootstrap;
    });

    it('renderiza botao OK padrao quando nao ha acoes', () => {
        window.showSuccessModal('Cadastro Realizado!', 'Tudo certo.');

        const actions = document.getElementById('sucessoModalActions');
        expect(actions?.querySelectorAll('button').length).toBe(1);
        expect(actions?.textContent).toContain('OK');
        expect(document.getElementById('sucessoModalTitle')?.textContent).toBe('Cadastro Realizado!');
        expect(document.getElementById('sucessoModalMessage')?.textContent).toBe('Tudo certo.');
    });

    it('renderiza botoes de acao customizados e executa o callback', () => {
        const finalizar = vi.fn();
        const anexar = vi.fn();

        window.showSuccessModal('Cadastro Realizado!', 'Alarme cadastrado.', [
            { label: 'Finalizar', icon: 'fa-check', variant: 'success', onClick: finalizar },
            { label: 'Anexar imagens', icon: 'fa-paperclip', variant: 'outline-primary', onClick: anexar }
        ]);

        const buttons = document.querySelectorAll<HTMLButtonElement>('#sucessoModalActions button');
        expect(buttons.length).toBe(2);
        expect(buttons[0].textContent).toContain('Finalizar');
        expect(buttons[1].textContent).toContain('Anexar imagens');

        buttons[1].click();
        expect(anexar).toHaveBeenCalledTimes(1);
        expect(finalizar).not.toHaveBeenCalled();

        buttons[0].click();
        expect(finalizar).toHaveBeenCalledTimes(1);
    });

    it('reconstroi as acoes quando chamado novamente', () => {
        const segunda = vi.fn();

        window.showSuccessModal('Primeiro', 'msg', [{ label: 'A', onClick: vi.fn() }]);
        window.showSuccessModal('Segundo', 'msg', [{ label: 'B', onClick: segunda }]);

        const buttons = document.querySelectorAll<HTMLButtonElement>('#sucessoModalActions button');
        expect(buttons.length).toBe(1);
        expect(buttons[0].textContent).toContain('B');
        expect(document.getElementById('sucessoModalTitle')?.textContent).toBe('Segundo');

        buttons[0].click();
        expect(segunda).toHaveBeenCalledTimes(1);
    });

    it('acao sem onClick apenas fecha sem erro', () => {
        window.showSuccessModal('Titulo', 'msg', [{ label: 'Só fechar' }]);

        const button = document.querySelector<HTMLButtonElement>('#sucessoModalActions button');
        expect(() => button?.click()).not.toThrow();
    });
});
