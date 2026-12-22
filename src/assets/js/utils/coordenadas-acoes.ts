/**
 * Acoes sobre latitude/longitude nos formularios (cameras, alarmes, locais):
 * copiar as coordenadas e abrir o mapa na localizacao.
 *
 * Marcacao esperada: um container [data-coordenadas] envolvendo os campos e
 * os botoes [data-coordenadas-copy] / [data-coordenadas-mapa]. Dentro dele,
 * ou pares [data-coordenadas-lat]/[data-coordenadas-lng], ou um unico campo
 * [data-coordenadas-input] (ex.: input "coordenadas" da camera).
 */

export interface Coordenadas {
  lat: number;
  lng: number;
}

export function parseCoordenadas(texto: string): Coordenadas | null {
  const m = texto.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function urlMapaCoordenadas({ lat, lng }: Coordenadas): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

function lerCoordenadasDoContainer(container: HTMLElement): Coordenadas | null {
  const latEl = container.querySelector<HTMLInputElement>('[data-coordenadas-lat]');
  const lngEl = container.querySelector<HTMLInputElement>('[data-coordenadas-lng]');
  if (latEl && lngEl) {
    return parseCoordenadas(`${latEl.value.trim()}, ${lngEl.value.trim()}`);
  }
  const input = container.querySelector<HTMLInputElement>('[data-coordenadas-input], input[name="coordenadas"]');
  return input ? parseCoordenadas(input.value) : null;
}

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Cai para o fallback abaixo (contexto nao seguro/permissao negada).
  }
  const ta = document.createElement('textarea');
  ta.value = texto;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

function avisar(mensagem: string, tipo: 'success' | 'warning' | 'danger' = 'warning'): void {
  if (typeof window.showToast === 'function') window.showToast(mensagem, tipo);
}

export function initCoordenadasAcoes(scope: HTMLElement | Document = document): void {
  scope.querySelectorAll<HTMLButtonElement>('[data-coordenadas-copy], [data-coordenadas-mapa]').forEach((btn) => {
    if (btn.dataset.coordenadasBound) return;
    btn.dataset.coordenadasBound = '1';

    btn.addEventListener('click', async () => {
      const container = btn.closest<HTMLElement>('[data-coordenadas]') ?? document.body;
      const coords = lerCoordenadasDoContainer(container);
      if (!coords) {
        avisar('Informe coordenadas validas no formato latitude, longitude.', 'warning');
        return;
      }

      if (btn.hasAttribute('data-coordenadas-copy')) {
        const texto = `${coords.lat}, ${coords.lng}`;
        if (await copiarTexto(texto)) {
          avisar('Coordenadas copiadas.', 'success');
        } else {
          avisar('Nao foi possivel copiar as coordenadas.', 'danger');
        }
        return;
      }

      window.open(urlMapaCoordenadas(coords), '_blank', 'noopener,noreferrer');
    });
  });
}
