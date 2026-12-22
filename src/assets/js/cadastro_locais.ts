import { bindAppReady } from './utils/app-ready';
import { initTemAlarmeToggle, initCepInput, initBuscarCep, initGeocode } from './utils/locais-utils';
import { initCoordenadasAcoes } from './utils/coordenadas-acoes';

bindAppReady(() => {
  if (!document.body.classList.contains('page-cadastro_locais')) return;
  const API_BASE = window.APP_API_BASE || (window.BASE_URL || '/') + 'index.php?page=api/';

  initTemAlarmeToggle();

  const cepInput = initCepInput();
  if (cepInput) {
    initBuscarCep(cepInput, API_BASE);
  }

  initGeocode(API_BASE);
  initCoordenadasAcoes();
});
