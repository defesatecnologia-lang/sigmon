/**
 * Aplica mascara de endereco MAC em um campo de formulario.
 *
 * Normaliza a entrada para o formato `AA:BB:CC:DD:EE:FF`, aceitando
 * digitacao com ou sem separadores (`:`, `-` ou espacos).
 */
export function initMacMask(form: HTMLElement | null, selector = '[name="mac"]'): void {
  if (!form) return;

  const input = form.querySelector<HTMLInputElement>(selector);
  if (!input) return;

  const formatar = (valor: string): string => {
    const hex = valor.replace(/[^0-9A-Fa-f]/g, '').toUpperCase().slice(0, 12);
    const grupos = hex.match(/.{1,2}/g);
    return grupos ? grupos.join(':') : '';
  };

  input.addEventListener('input', () => {
    input.value = formatar(input.value);
  });

  input.addEventListener('blur', () => {
    input.value = formatar(input.value);
  });
}
