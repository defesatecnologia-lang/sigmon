/**
 * Inicialização de página ciente da navegação parcial (PJAX).
 *
 * Substitui o padrão `readyState/DOMContentLoaded` das folhas de página:
 * - load completo: roda no DOMContentLoaded (ou imediato se o módulo
 *   executou depois dele, como acontece ao inserir via PJAX);
 * - navegação PJAX: o engine chama `nextAppVisit()` e dispara
 *   `app:ready` após novo conteúdo + scripts — o callback roda de novo
 *   para a nova visita (módulos em cache NÃO reexecutam), mas no máximo
 *   uma vez por visita (guarda por visitId — immediate-run e app:ready
 *   da mesma visita não duplicam).
 *
 * Callbacks de outras páginas também ouvem o `app:ready` das visitas
 * alheias; cada init deve começar com a guarda de página, ex.:
 *   if (!document.body.classList.contains('page-cadastro_cameras')) return;
 * (o <body> recebe a classe da página destino a cada troca PJAX).
 */
type AppReadyCallback = () => void;

let visitId = 0;
const lastRunVisit = new WeakMap<AppReadyCallback, number>();

export function nextAppVisit(): void {
  visitId++;
}

export function bindAppReady(callback: AppReadyCallback): void {
  const run = (): void => {
    if (lastRunVisit.get(callback) === visitId) return;
    lastRunVisit.set(callback, visitId);
    callback();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run, { once: true });
  } else {
    run();
  }
  document.addEventListener('app:ready', run);
}
