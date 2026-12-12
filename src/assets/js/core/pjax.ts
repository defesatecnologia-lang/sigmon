import { nextAppVisit } from '../utils/app-ready';

/**
 * Navegação parcial (PJAX/Turbo-lite) sobre o MPA PHP existente.
 *
 * Escopo deliberado (compatibilidade primeiro):
 * - Intercepta SOMENTE cliques em <a> internos "?page=..." que apontam
 *   para páginas renderizadas pelo layout (header/footer). Não toca em:
 *   formulários (POST segue como navegação completa, como hoje),
 *   downloads/anexos (page=api/*), ações (action_*, logout),
 *   target=_blank, links externos, modificadores (ctrl/shift/meio),
 *   âncoras da mesma página, ou qualquer coisa com [data-no-pjax].
 * - URLs são as MESMAS "?page=..." de sempre: pushState/popstate com
 *   histórico real (voltar/avançar), acesso direto por URL continua
 *   sendo um load completo normal do servidor.
 * - O servidor responde só o fragmento da página quando recebe
 *   X-Requested-With: PJAX (public/index.php [10]) — sem header/footer,
 *   que persistem no cliente (#app-main é a única região trocada).
 *   Se a sessão expirou, o servidor sinaliza X-Pjax-Login e o cliente
 *   faz navegação completa; qualquer outra falha (HTTP/rede) também
 *   cai para navegação completa. Autenticação/permissão seguem no
 *   servidor a cada fetch.
 * - <style> do fragmento é extraído antes do parse e reinserido com a
 *   nonce do documento vivo (a nonce do documento buscado é outra e o
 *   CSP bloquearia; o próprio DOMParser também dispara a violação).
 *   Scripts e <link> de CSS são reinseridos como clones (scripts via
 *   innerHTML não executam; módulos já avaliados não reexecutam, mas
 *   os callbacks via bindAppReady persistem e rodam no 'app:ready').
 * - Snapshot em memória das últimas visitas para voltar/avançar
 *   instantâneo (com scroll restaurado), como no Turbo. A chave do
 *   snapshot é a URL rastreada pelo engine (currentKey) — usar
 *   location.href no popstate salvaria a página errada na chave errada.
 * - Estado de carregamento: barra de progresso (CSS externo — o CSP
 *   proíbe style attr) + aria-busy em #app-main durante o fetch/swap.
 */

const MAIN_ID = 'app-main';
const MAX_SNAPSHOTS = 20;

interface Snapshot {
  // Nós DOM vivos (movidos para um DocumentFragment), NÃO HTML
  // serializado: reparse via innerHTML redispararia a checagem de CSP
  // nos atributos style presentes (canvases, barras) e perderia
  // bitmaps de canvas/estado. Mover nós preserva tudo (como o
  // bfcache do Turbo) — listeners mantidos, scripts não reexecutam.
  fragment: DocumentFragment;
  bodyClass: string;
  scrollY: number;
}

interface ExtractedStyle {
  attrs: Array<[string, string]>;
  text: string;
}

const snapshots = new Map<string, Snapshot>();
let navigating = false;
let currentTarget = '';
let currentKey = '';
let abortController: AbortController | null = null;

function currentNonce(): string | null {
  // NaO usar getAttribute('nonce'): para elementos inseridos pelo parser
  // o atributo e ocultado (retorna ""), expondo o valor so via propriedade.
  const el = document.querySelector('script[nonce], style[nonce]') as HTMLElement | null;
  return el?.nonce || null;
}

function ensureProgressBar(): HTMLDivElement {
  let el = document.getElementById('pjax-progress') as HTMLDivElement | null;
  if (!el) {
    el = document.createElement('div');
    el.id = 'pjax-progress';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

function showProgress(): void {
  const el = ensureProgressBar();
  el.classList.remove('done');
  el.classList.add('active');
}

function hideProgress(): void {
  const el = document.getElementById('pjax-progress');
  if (!el) return;
  el.classList.remove('active');
  el.classList.add('done');
  window.setTimeout(() => el.classList.remove('done'), 350);
}

function normalizePathname(pathname: string): string {
  return pathname === '/' ? '/index.php' : pathname;
}

function isPjaxableLink(anchor: HTMLAnchorElement): boolean {
  if (anchor.hasAttribute('download')) return false;
  if (anchor.target && anchor.target !== '_self') return false;
  if (anchor.closest('[data-no-pjax]')) return false;

  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#')) return false;

  let url: URL;
  try {
    url = new URL(anchor.href);
  } catch {
    return false;
  }
  if (url.origin !== location.origin) return false;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (normalizePathname(url.pathname) !== normalizePathname(location.pathname)) return false;

  // Mesma página (só muda a âncora/fragmento): navegação nativa.
  if (url.search === location.search) return false;

  const page = url.searchParams.get('page') ?? '';
  if (page === '') return false;
  // APIs (incl. downloads de anexos/exports), ações e logout: load completo.
  if (page.startsWith('api/') || page.startsWith('action_') || page === 'logout') return false;
  return true;
}

function saveSnapshot(urlHref: string): void {
  const main = document.getElementById(MAIN_ID);
  if (!main || main.childNodes.length === 0) return;
  const fragment = document.createDocumentFragment();
  while (main.firstChild) {
    fragment.appendChild(main.firstChild);
  }
  snapshots.set(urlHref, {
    fragment,
    bodyClass: document.body.className,
    scrollY: window.scrollY,
  });
  while (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value;
    if (oldest === undefined) break;
    snapshots.delete(oldest);
  }
}

/**
 * Restaura o snapshot movendo os nós de volta (sem reparse):
 * nextAppVisit + app:ready para a página reinicializar sobre o DOM
 * restaurado (listeners/estado dos nós vivos são preservados).
 */
function restoreSnapshot(snap: Snapshot): boolean {
  const main = document.getElementById(MAIN_ID);
  if (!main) return false;
  nextAppVisit();
  document.body.className = snap.bodyClass;
  while (snap.fragment.firstChild) {
    main.appendChild(snap.fragment.firstChild);
  }
  document.dispatchEvent(new Event('app:ready'));
  window.scrollTo(0, snap.scrollY);
  main.focus({ preventScroll: true });
  return true;
}

/**
 * Extrai os <style>...</style> do HTML antes de qualquer parse no
 * documento vivo (o DOMParser dispararia violação de CSP com a nonce
 * estrangeira). Eles voltam depois como elementos novos com a nonce
 * do documento atual.
 */
function extractStyles(html: string): { html: string; styles: ExtractedStyle[] } {
  const styles: ExtractedStyle[] = [];
  const stripped = html.replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi, (_m, attrs: string, text: string) => {
    const parsed: Array<[string, string]> = [];
    const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let am: RegExpExecArray | null;
    while ((am = attrRe.exec(attrs)) !== null) {
      parsed.push([am[1], am[2] ?? am[3] ?? am[4] ?? '']);
    }
    styles.push({ attrs: parsed, text });
    return '';
  });
  return { html: stripped, styles };
}

async function renderFragment(fragmentHtml: string, bodyClass: string, savedScroll: number | null): Promise<boolean> {
  const main = document.getElementById(MAIN_ID);
  if (!main) return false;

  nextAppVisit();

  const { html, styles } = extractStyles(fragmentHtml);
  const holder = document.createElement('div');
  holder.innerHTML = html;

  const scriptEls = Array.from(holder.querySelectorAll('script'));
  const styleLinkEls = Array.from(holder.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  scriptEls.forEach((s) => s.remove());
  styleLinkEls.forEach((l) => l.remove());
  // Atributos style do HTML buscado: o CSP (style-src-attr 'none')
  // bloquearia na inserção; nenhum template do servidor os usa e os
  // dinâmicos são reaplicados pela init da página (bindAppReady).
  holder.querySelectorAll('[style]').forEach((el) => el.removeAttribute('style'));

  document.body.className = bodyClass;
  main.replaceChildren(...Array.from(holder.childNodes));

  const nonce = currentNonce();

  // <style> inline da página, com a nonce do documento vivo
  if (styles.length > 0) {
    const frag = document.createDocumentFragment();
    for (const st of styles) {
      const el = document.createElement('style');
      for (const [name, value] of st.attrs) {
        if (name.toLowerCase() !== 'nonce') el.setAttribute(name, value);
      }
      if (nonce) el.setAttribute('nonce', nonce);
      el.textContent = st.text;
      frag.appendChild(el);
    }
    main.insertBefore(frag, main.firstChild);
  }

  // <link> de CSS como clones (link movido de nó inerte pode não carregar)
  if (styleLinkEls.length > 0) {
    const frag = document.createDocumentFragment();
    for (const link of styleLinkEls) {
      const clone = document.createElement('link');
      for (const attr of Array.from(link.attributes)) {
        clone.setAttribute(attr.name, attr.value);
      }
      frag.appendChild(clone);
    }
    main.insertBefore(frag, main.firstChild);
  }

  // Scripts como clones: executam ao inserir (innerHTML jamais executaria)
  const loads: Promise<void>[] = [];
  for (const script of scriptEls) {
    const clone = document.createElement('script');
    for (const attr of Array.from(script.attributes)) {
      if (attr.name.toLowerCase() === 'nonce') continue;
      clone.setAttribute(attr.name, attr.value);
    }
    if (nonce && !script.src) clone.setAttribute('nonce', nonce);
    clone.textContent = script.textContent;
    if (script.src) {
      loads.push(
        new Promise<void>((resolve) => {
          clone.addEventListener('load', () => resolve(), { once: true });
          clone.addEventListener('error', () => resolve(), { once: true });
        })
      );
    }
    main.appendChild(clone);
  }
  if (loads.length > 0) {
    await Promise.race([
      Promise.allSettled(loads),
      new Promise((resolve) => window.setTimeout(resolve, 3000)),
    ]);
  }

  document.dispatchEvent(new Event('app:ready'));

  if (savedScroll !== null) {
    window.scrollTo(0, savedScroll);
  } else {
    window.scrollTo(0, 0);
  }
  main.focus({ preventScroll: true });
  return true;
}

async function navigateTo(url: URL, opts: { push: boolean; isPopstate?: boolean }): Promise<void> {
  const key = url.href;
  if (navigating && currentTarget === key) return;

  abortController?.abort();
  abortController = new AbortController();
  const signal = abortController.signal;

  navigating = true;
  currentTarget = key;
  const main = document.getElementById(MAIN_ID);
  main?.setAttribute('aria-busy', 'true');
  showProgress();

  try {
    if (opts.isPopstate) {
      const snap = snapshots.get(key);
      if (snap) {
        // Captura a pagina atual so no momento da troca (ela fica
        // visivel durante o fetch, sem flash em branco).
        saveSnapshot(currentKey);
        if (restoreSnapshot(snap)) {
          currentKey = key;
          return;
        }
      }
    }

    if (opts.push) {
      history.pushState({ pjax: true }, '', url.href);
    }

    const response = await fetch(url.href, {
      headers: { 'X-Requested-With': 'PJAX' },
      credentials: 'same-origin',
      signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    // SW sem rede (resposta sintetica 200 marcada): trata como falha
    // e cai para o fallback de navegacao completa abaixo.
    if (response.headers.get('x-sw-network-error') === '1') {
      throw new Error('Falha de rede (SW)');
    }
    if (response.headers.get('x-pjax-login') === '1') {
      window.location.href = url.href;
      return;
    }

    const html = await response.text();
    if (html.includes('action_login_submit')) {
      window.location.href = url.href;
      return;
    }

    const pageParam = url.searchParams.get('page') ?? '';
    const bodyClass = pageParam ? `page-${pageParam}` : document.body.className;
    saveSnapshot(currentKey);
    const ok = await renderFragment(html, bodyClass, null);
    if (!ok) {
      window.location.href = url.href;
      return;
    }
    currentKey = key;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    // Rede/servidor: fallback de navegação completa (comportamento atual)
    window.location.href = url.href;
  } finally {
    navigating = false;
    main?.setAttribute('aria-busy', 'false');
    hideProgress();
  }
}

function onDocumentClick(event: MouseEvent): void {
  if (event.defaultPrevented) return;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

  const target = event.target as HTMLElement | null;
  const anchor = target?.closest?.('a') as HTMLAnchorElement | null;
  if (!anchor || !isPjaxableLink(anchor)) return;

  event.preventDefault();
  void navigateTo(new URL(anchor.href), { push: true });
}

function onPopState(): void {
  void navigateTo(new URL(location.href), { push: false, isPopstate: true });
}

function initPjax(): void {
  // Páginas de autenticação permanecem em navegação clássica completa.
  if (document.body.classList.contains('page-login')) return;
  if (document.body.classList.contains('page-recuperar_senha')) return;
  const main = document.getElementById(MAIN_ID);
  if (!main) return;

  main.setAttribute('aria-busy', 'false');
  currentKey = location.href;
  ensureProgressBar();
  if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
  }
  document.addEventListener('click', onDocumentClick);
  window.addEventListener('popstate', onPopState);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPjax, { once: true });
} else {
  initPjax();
}
