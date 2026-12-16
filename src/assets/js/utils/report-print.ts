export function initReportPrinting(getVisibleCount: () => number, getTotalCount: () => number): void {
  const printButton = document.getElementById('btnImprimir');
  const generatedAt = document.getElementById('reportGeneratedAt');
  const visibleCount = document.getElementById('reportVisibleCount');
  const totalCount = document.getElementById('reportTotalCount');

  const updatePrintHeader = (): void => {
    if (generatedAt) generatedAt.textContent = new Date().toLocaleString('pt-BR');
    if (visibleCount) visibleCount.textContent = String(getVisibleCount());
    if (totalCount) totalCount.textContent = String(getTotalCount());
  };

  printButton?.addEventListener('click', () => {
    updatePrintHeader();
    window.print();
  });
  window.addEventListener('beforeprint', updatePrintHeader);
}
