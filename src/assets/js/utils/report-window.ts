import { escapeHtml } from './html';

export interface ReportWindowData {
  titulo: string;
  meta: string;
  colunas: string[];
  linhas: string[][];
}

/**
 * Abre a janela na hora do clique (gesto do usuario, sem bloqueio de
 * popup) e o relatorio e escrito nela com escreverRelatorioNaJanela()
 * depois que os dados sao buscados — mesmo padrao de
 * manutencao_cameras.ts / manutencao_alarmes.ts ("Gerar Relatorio").
 */
export function abrirJanelaRelatorio(): WindowProxy | null {
  return window.open('', '_blank');
}

export function montarHtmlRelatorio(dados: ReportWindowData): string {
  // CSP herdado da janela-mae: o <style>/<script> precisam da nonce atual
  const cspNonce = (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce || '';
  const logoUrl = (window.BASE_URL || '/') + 'images/tela_fundo-640.webp';

  const cabecalhoColunas = dados.colunas
    .map((coluna) => `<th>${escapeHtml(coluna)}</th>`)
    .join('');
  const linhasHtml = dados.linhas
    .map((linha) => `<tr>${linha.map((celula) => `<td>${escapeHtml(celula || '')}</td>`).join('')}</tr>`)
    .join('');

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(dados.titulo)}</title>
  <style nonce="${escapeHtml(cspNonce)}">
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; font-size: 12px; color: #222222; margin: 0; padding: 20px; background: #f4f6f8; }
    .pagina { background: #ffffff; padding: 20px 24px; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.12); }
    h1 { font-size: 16px; margin: 2px 0; color: #333333; }
    .meta { color: #555555; }
    .cabecalho { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #1f3a5f; padding-bottom: 10px; margin-bottom: 16px; }
    .cabecalho .logo { height: 52px; width: auto; max-width: 120px; object-fit: contain; }
    .cabecalho .orgao { font-size: 18px; font-weight: bold; color: #1f3a5f; }
    .toolbar { display: flex; justify-content: flex-end; margin-bottom: 12px; }
    .toolbar button { font: inherit; font-weight: bold; color: #ffffff; background: #0d6efd; border: 0; border-radius: 6px; padding: 8px 16px; cursor: pointer; }
    .toolbar button:hover { background: #0b5ed7; }
    .tabela-wrap { overflow-x: auto; }
    table { border-collapse: collapse; width: 100%; font-size: 11px; }
    th, td { border: 1px solid #bbbbbb; padding: 4px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #eef2f7; color: #1f3a5f; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    @media print {
      body { padding: 0; background: #ffffff; }
      .pagina { padding: 0; box-shadow: none; }
      .toolbar { display: none; }
      table { font-size: 7.5pt; }
      thead { display: table-header-group; }
      tr { break-inside: auto; page-break-inside: auto; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button type="button" id="btnImprimirRelatorio">Imprimir / Salvar PDF</button>
  </div>
  <div class="pagina">
    <div class="cabecalho">
      <img class="logo" src="${escapeHtml(logoUrl)}" alt="" width="44" height="52">
      <div>
        <div class="orgao">Guarda Municipal de Londrina</div>
        <h1>${escapeHtml(dados.titulo)}</h1>
        <div class="meta">${escapeHtml(dados.meta)}</div>
      </div>
    </div>
    <div class="tabela-wrap">
      <table>
        <thead><tr>${cabecalhoColunas}</tr></thead>
        <tbody>${linhasHtml}</tbody>
      </table>
    </div>
  </div>
  <script nonce="${escapeHtml(cspNonce)}">document.getElementById('btnImprimirRelatorio')?.addEventListener('click', function () { window.print(); });<\/script>
</body>
</html>`;
}

export function escreverRelatorioNaJanela(janela: WindowProxy, dados: ReportWindowData): void {
  janela.document.open();
  janela.document.write(montarHtmlRelatorio(dados));
  janela.document.close();
}
