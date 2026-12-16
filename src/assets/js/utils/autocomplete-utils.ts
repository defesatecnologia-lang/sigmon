export interface AutocompleteItem {
  nome: string;
  [key: string]: unknown;
}

export interface AutocompleteOptions {
  inputId: string;
  apiUrlBase: string;
  minLength?: number;
  debounceMs?: number;
  dropdownClass?: string;
  extraParams?: () => string;
  /** Texto principal do item no dropdown (padrao: item.nome). */
  label?: (item: AutocompleteItem) => string;
  /** Linha secundaria discreta sob o rotulo (ex.: endereco do local). */
  detail?: (item: AutocompleteItem) => string | null;
  onSelect?: (item: AutocompleteItem, input: HTMLInputElement) => void;
}

export function initAutocomplete(options: AutocompleteOptions): void {
  const initialize = () => {
    const input = document.getElementById(options.inputId) as HTMLInputElement | null;
    if (!input) return;

    const {
      minLength = 3,
      debounceMs = 300,
      dropdownClass = 'autocomplete-dropdown',
      extraParams,
      label,
      detail,
      onSelect,
      apiUrlBase,
    } = options;

    const dropdown = document.createElement('div');
    dropdown.className = dropdownClass;
    dropdown.style.display = 'none';
    const wrapper = input.parentNode as HTMLElement | null;
    if (!wrapper) return;
    wrapper.style.position = 'relative';
    wrapper.appendChild(dropdown);

    input.addEventListener('input', () => {
      clearTimeout((input as unknown as Record<string, ReturnType<typeof setTimeout>>)._timer);
      const val = input.value.trim();
      if (val.length < minLength) {
        dropdown.style.display = 'none';
        return;
      }
      (input as unknown as Record<string, ReturnType<typeof setTimeout>>)._timer = setTimeout(() => {
        let url = apiUrlBase + '&q=' + encodeURIComponent(val);
        if (extraParams) url += extraParams();
        fetchWithTimeout(url)
          .then(r => r.json())
          .then(data => {
            dropdown.innerHTML = '';
            const items = data.data?.data ?? (Array.isArray(data.data) ? data.data : []);
            if (items.length > 0) {
              items.forEach((item: AutocompleteItem) => {
                const el = document.createElement('div');
                el.className = 'dropdown-item';
                el.textContent = label ? label(item) : item.nome;
                const detalhe = detail ? detail(item) : null;
                if (detalhe) {
                  const sub = document.createElement('div');
                  sub.className = 'autocomplete-item-detail';
                  sub.textContent = detalhe;
                  el.appendChild(sub);
                }
                el.dataset.value = item.nome;
                el.addEventListener('click', () => {
                  input.value = el.dataset.value ?? '';
                  dropdown.style.display = 'none';
                  if (onSelect) onSelect(item, input);
                });
                dropdown.appendChild(el);
              });
              dropdown.style.display = 'block';
            } else {
              dropdown.style.display = 'none';
            }
          })
          .catch(() => { dropdown.style.display = 'none'; });
      }, debounceMs);
    });

    document.addEventListener('click', (e) => {
      if (!wrapper.contains(e.target as Node)) dropdown.style.display = 'none';
    });

    input.addEventListener('blur', () => {
      setTimeout(() => { dropdown.style.display = 'none'; }, 200);
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize, { once: true });
  } else {
    initialize();
  }
}
