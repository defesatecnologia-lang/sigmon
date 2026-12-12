import { bindAppReady } from './utils/app-ready';
import { initAutocomplete } from './utils/autocomplete-utils';

bindAppReady(() => {
  if (!document.body.classList.contains('page-listar_locais')) return;
    const input = document.getElementById('filtro_nome') as HTMLInputElement | null;
    if (!input) return;
    const form = input.form;
    if (!form) return;

    initAutocomplete({
        inputId: 'filtro_nome',
        apiUrlBase: (window.APP_API_BASE || '') + 'api_locais',
        onSelect: (_item, _input) => {
            form.submit();
        },
    });

    // Aplica/persiste o filtro assim que o usuario altera um select
    // (os filtros ficam salvos na sessao para sobreviver a navegacao).
    document.querySelectorAll<HTMLSelectElement>('#formFiltrosLocais select, #formFiltrosExtrasLocais select')
        .forEach(select => {
            select.addEventListener('change', () => select.form?.submit());
        });
});
