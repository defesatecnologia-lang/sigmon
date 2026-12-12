import { bindAppReady } from './utils/app-ready';
import { initAutocomplete, type AutocompleteItem } from './utils/autocomplete-utils';
import { preencherCamposLocal } from './utils/alarme-local-fill';
import { limparContaInvalida, marcarContaInvalida } from './utils/alarme-conta-field';
import { initMacMask } from './utils/mac-mask';
import { initNovoModeloAlarme } from './utils/modelo-alarme-modal';
import type { SuccessModalAction } from './utils/showSuccessModal';

(function (): void {
  let formDirty = false;
  let savedAlarmeId: string | null = null;

  function getApiBase(): string {
    return window.APP_API_BASE || '';
  }

  function campoConta(form: HTMLFormElement): HTMLInputElement | null {
    return form.querySelector<HTMLInputElement>('[name="conta"]');
  }

  function limparErroConta(form: HTMLFormElement): void {
    const input = campoConta(form);
    input?.classList.remove('is-invalid', 'is-valid');
    input?.removeAttribute('aria-invalid');
    const feedback = document.getElementById('alarmeContaFeedback');
    if (feedback) feedback.textContent = 'Informe a conta.';
  }

  function marcarErroConta(form: HTMLFormElement, mensagem: string): void {
    if (!/conta/i.test(mensagem)) return;

    const input = campoConta(form);
    marcarContaInvalida(input, mensagem, 'alarmeContaFeedback');
    input?.focus();
  }

  function setupContaField(form: HTMLFormElement): void {
    const input = campoConta(form);
    input?.addEventListener('input', () => {
      if (input.classList.contains('is-invalid')) {
        limparContaInvalida(input);
      }
    });
  }

  function setupLocalAutocomplete(): void {
    initAutocomplete({
      inputId: 'nome_local',
      apiUrlBase: getApiBase() + 'api_locais',
      dropdownClass: 'autocomplete-dropdown-camera',
      onSelect: (item: AutocompleteItem) => {
        preencherCamposLocal(item as unknown as Record<string, unknown>);
      },
    });
  }

  function formToPayload(form: HTMLFormElement): Record<string, string> {
    const data: Record<string, string> = {};
    const fd = new FormData(form);
    for (const [k, v] of fd.entries()) {
      const value = String(v || '').trim();
      if (value === '') continue;
      data[k] = value;
    }
    return data;
  }

  function setupCharCounters(): void {
    document.querySelectorAll('.char-counter').forEach((el) => {
      const target = document.querySelector((el as HTMLElement).getAttribute('data-target') || '');
      if (!target) return;
      const update = () => { target.textContent = String((el as HTMLInputElement).value.length); };
      el.addEventListener('input', update);
      update();
    });
  }

  function setupDirtyTracking(form: HTMLFormElement): void {
    form.querySelectorAll('input, select, textarea').forEach((el) => {
      el.addEventListener('change', () => { formDirty = true; });
      el.addEventListener('input', () => { formDirty = true; });
    });
  }

  function setupBeforeUnload(): void {
    window.addEventListener('beforeunload', (e: BeforeUnloadEvent) => {
      if (!formDirty) return;
      e.preventDefault();
      e.returnValue = '';
    });
  }

  function atualizarContadores(scope: HTMLElement): void {
    scope.querySelectorAll<HTMLElement>('.char-counter[data-target]').forEach((el) => {
      const target = document.querySelector(el.getAttribute('data-target') || '');
      if (!target) return;
      target.textContent = String((el as unknown as HTMLTextAreaElement).value.length);
    });
  }

  function finalizarCadastro(): void {
    const form = document.getElementById('formCadastroAlarme') as HTMLFormElement;
    if (!form) return;
    form.reset();
    form.classList.remove('was-validated');
    form.querySelectorAll('.is-valid, .is-invalid').forEach((el) => el.classList.remove('is-valid', 'is-invalid'));
    atualizarContadores(form);
    formDirty = false;

    const btn = document.getElementById('btnSubmit') as HTMLButtonElement;
    const btnFinalizar = document.getElementById('btnFinalizar');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-save me-1"></i>Salvar';
    }
    if (btnFinalizar) {
      btnFinalizar.classList.add('d-none');
    }

    const anexosSection = document.getElementById('anexosSection');
    if (anexosSection) {
      anexosSection.classList.remove('anexos-section-visible');
      const list = anexosSection.querySelector('.anexos-list');
      if (list) {
        list.removeAttribute('data-equipamento-id');
        list.removeAttribute('data-alarme-id');
      }
    }

    savedAlarmeId = null;

    window.showToast('Cadastro concluído! Você já pode cadastrar um novo alarme.', 'success');

    const firstField = form.querySelector('input:not([type="hidden"]), select') as HTMLElement | null;
    if (firstField) {
      firstField.focus();
      // scrollIntoView pode nao existir em ambientes embarcados/antigos:
      // nunca deve interromper a limpeza do formulario.
      firstField.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }

  function revelarAnexos(): void {
    if (!savedAlarmeId) return;
    const anexosSection = document.getElementById('anexosSection');
    if (!anexosSection) return;

    anexosSection.classList.add('anexos-section-visible');
    const list = anexosSection.querySelector('.anexos-list');
    if (list) list.setAttribute('data-alarme-id', savedAlarmeId);
    if (window.initAnexoSection) {
      window.initAnexoSection(anexosSection);
    }

    document.getElementById('btnFinalizar')?.classList.remove('d-none');

    anexosSection.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }

  async function handleSubmit(event: Event): Promise<void> {
    event.preventDefault();

    const form = event.currentTarget as HTMLFormElement;
    limparErroConta(form);

    if (!form.checkValidity()) {
      form.classList.add('was-validated');
      return;
    }

    const btn = document.getElementById('btnSubmit') as HTMLButtonElement;
    const payload = formToPayload(form);
    const token = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';

    try {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status"></span>Salvando...';
      const response = await fetchWithTimeout(`${getApiBase()}api_cadastrar_alarmes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
          Accept: 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        const erro = await response.json().catch(() => null);
        const mensagem = erro?.message || `Falha ao cadastrar alarme. (HTTP ${response.status})`;
        marcarErroConta(form, mensagem);
        throw new Error(mensagem);
      }
      const result = await response.json();
      if (!result.success) {
        const mensagem = result.message || 'Falha ao cadastrar alarme.';
        marcarErroConta(form, mensagem);
        throw new Error(mensagem);
      }

      formDirty = false;
      const idResponse = result.data?.resource?.alarme_id ?? result.data?.id;
      savedAlarmeId = idResponse !== null && idResponse !== undefined && String(idResponse).trim() !== ''
        ? String(idResponse)
        : null;

      const alarmMsg = result.data?.resource?.message || 'Alarme cadastrado com sucesso!';

      // O popup encerra o fluxo em 1 clique; anexar imagens fica opcional.
      const actions: SuccessModalAction[] = [{
        label: 'Finalizar',
        icon: 'fa-check',
        variant: 'success',
        onClick: () => finalizarCadastro()
      }];
      if (savedAlarmeId && document.getElementById('anexosSection')) {
        actions.push({
          label: 'Anexar imagens',
          icon: 'fa-paperclip',
          variant: 'outline-primary',
          onClick: () => revelarAnexos()
        });
      }
      if (typeof window.showSuccessModal === 'function') {
        window.showSuccessModal('Cadastro Realizado!', alarmMsg, actions);
      } else {
        window.showToast(alarmMsg, 'success');
      }

      // Mostrar os anexos assim que o alarme existir. O mesmo modal continua
      // oferecendo a acao "Anexar imagens", mas a secao nao fica indisponivel.
      if (savedAlarmeId && document.getElementById('anexosSection')) {
        revelarAnexos();
      } else if (typeof window.showSuccessModal !== 'function') {
        finalizarCadastro();
      }

      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-check-circle me-1"></i>Salvo';
    } catch (error) {
      handleApiError(error, 'Erro ao cadastrar alarme.');
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-save me-1"></i>Salvar';
    }
  }

  function init(): void {
    if (!document.body.classList.contains('page-cadastro_alarmes')) return;
    if (!document.body.classList.contains('page-cadastro_alarmes')) return;
    const form = document.getElementById('formCadastroAlarme') as HTMLFormElement;
    if (!form) return;
    if (window.aplicarUppercaseUniversal) {
      window.aplicarUppercaseUniversal(form);
    }
    setupCharCounters();
    setupContaField(form);
    setupDirtyTracking(form);
    setupBeforeUnload();
    setupLocalAutocomplete();
    initMacMask(form);
    initNovoModeloAlarme();
    form.addEventListener('submit', handleSubmit);
    document.getElementById('btnFinalizar')?.addEventListener('click', finalizarCadastro);
  }

  bindAppReady(init);
})();
export {};