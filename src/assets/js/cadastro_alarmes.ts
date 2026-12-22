import { bindAppReady } from './utils/app-ready';
import { initAutocomplete, type AutocompleteItem } from './utils/autocomplete-utils';
import { preencherCamposLocal } from './utils/alarme-local-fill';
import { limparContaInvalida, marcarContaInvalida } from './utils/alarme-conta-field';
import { initMacMask } from './utils/mac-mask';
import { initNovoModeloAlarme } from './utils/modelo-alarme-modal';
import type { SuccessModalAction } from './utils/showSuccessModal';
import { reportInvalidForm } from './utils/ui-utils';
import { initCoordenadasAcoes } from './utils/coordenadas-acoes';

(function (): void {
  let formDirty = false;
  let savedAlarmeId: string | null = null;
  let contaTimer: ReturnType<typeof setTimeout> | null = null;
  let contaSeq = 0;
  let contaAbort: AbortController | null = null;
  let contaVerificada: { valor: string; existe: boolean } | null = null;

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

  function normalizarConta(valor: string): string | null {
    const t = valor.trim();
    if (!/^\d+$/.test(t) || Number(t) < 1) return null;
    return String(Number(t));
  }

  /**
   * Verificacao dinamica de duplicidade da conta (api_alarmes?conta= exato).
   * Retorna true se a conta ja existe. Falha de rede/abort retorna false
   * (fail-open): o servidor revalida no salvar.
   */
  async function verificarContaDisponivel(input: HTMLInputElement): Promise<boolean> {
    const valor = normalizarConta(input.value);
    if (!valor) return false;
    if (contaVerificada && contaVerificada.valor === valor) return contaVerificada.existe;

    contaAbort?.abort();
    const controller = new AbortController();
    contaAbort = controller;
    const seq = ++contaSeq;

    try {
      const response = await fetchWithTimeout(
        `${getApiBase()}api_alarmes&conta=${encodeURIComponent(valor)}&per_page=1&nocache=1`,
        { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store', signal: controller.signal }
      );
      if (!response.ok) return false;
      const payload = await response.json() as { success?: boolean; data?: unknown; pagination?: { total?: number } };
      if (seq !== contaSeq) return false;
      const total = Number(payload?.pagination?.total ?? (Array.isArray(payload.data) ? payload.data.length : 0));
      const existe = payload?.success === true && total > 0;
      contaVerificada = { valor, existe };

      if (normalizarConta(input.value) === valor) {
        if (existe) {
          marcarContaInvalida(input, `Já existe um alarme cadastrado com a conta ${valor}.`, 'alarmeContaFeedback');
        } else {
          limparContaInvalida(input);
          const feedback = document.getElementById('alarmeContaFeedback');
          if (feedback) feedback.textContent = 'Informe a conta.';
        }
      }
      return existe;
    } catch {
      return false;
    }
  }

  function agendarVerificacaoConta(input: HTMLInputElement): void {
    if (contaTimer) {
      clearTimeout(contaTimer);
      contaTimer = null;
    }
    const valor = normalizarConta(input.value);
    if (contaVerificada && valor !== contaVerificada.valor) {
      contaVerificada = null;
    }
    if (!valor || (contaVerificada && contaVerificada.valor === valor)) return;
    contaTimer = setTimeout(() => {
      contaTimer = null;
      void verificarContaDisponivel(input);
    }, 400);
  }

  function setupContaField(form: HTMLFormElement): void {
    const input = campoConta(form);
    input?.addEventListener('input', () => {
      if (input.classList.contains('is-invalid')) {
        limparContaInvalida(input);
      }
      agendarVerificacaoConta(input);
    });
    input?.addEventListener('blur', () => {
      if (contaTimer) {
        clearTimeout(contaTimer);
        contaTimer = null;
        void verificarContaDisponivel(input);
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

  function beforeUnloadHandler(e: BeforeUnloadEvent): void {
    if (!formDirty) return;
    // O PJAX nao descarrega o documento: este listener sobrevive a troca
    // de pagina e nao pode avisar por um formulario que ja saiu da tela
    // (ex.: prompt falso ao salvar o cadastro de locais, via POST).
    if (!document.body.classList.contains('page-cadastro_alarmes')) return;
    if (!document.getElementById('formCadastroAlarme')) return;
    e.preventDefault();
    e.returnValue = '';
  }

  function setupBeforeUnload(): void {
    window.removeEventListener('beforeunload', beforeUnloadHandler);
    window.addEventListener('beforeunload', beforeUnloadHandler);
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
    contaVerificada = null;

    // Sem toast aqui: o sucesso ja foi confirmado no modal de cadastro;
    // "Finalizar" apenas limpa o formulario em silencio.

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

    const contaInput = campoConta(form);
    if (contaInput && await verificarContaDisponivel(contaInput)) {
      contaInput.focus();
      return;
    }

    limparErroConta(form);

    if (!form.checkValidity()) {
      // Toast do sistema (nunca o balao nativo do navegador) no primeiro erro.
      reportInvalidForm(form);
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
      contaVerificada = null;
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
    initCoordenadasAcoes(form);
    form.addEventListener('submit', handleSubmit);
    document.getElementById('btnFinalizar')?.addEventListener('click', finalizarCadastro);
  }

  bindAppReady(init);
})();
export {};