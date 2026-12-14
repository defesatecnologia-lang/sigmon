// Cor do badge por status (listagens de alarmes e de cameras).
// Mesma regra dos cards de resources/controle.php: funcionando=verde,
// parada=vermelho, manutencao=amarelo. Status fora de operacao por decisao
// (inativo/desativado/desligado) nao sao "parados": cinza. Removida: escuro.
const STATUS_BADGE_CLASSES: Record<string, string> = {
  funcionando: 'bg-success',
  ativo: 'bg-success',
  ativa: 'bg-success',
  operante: 'bg-success',
  parada: 'bg-danger',
  parado: 'bg-danger',
  manutencao: 'bg-warning text-dark',
  pendente: 'bg-info text-dark',
  inativo: 'bg-secondary',
  inativa: 'bg-secondary',
  desativado: 'bg-secondary',
  desativada: 'bg-secondary',
  desligado: 'bg-secondary',
  desligada: 'bg-secondary',
  removido: 'bg-dark',
  removida: 'bg-dark',
};

const FALLBACK_BADGE_CLASS = 'bg-secondary';

function normalizarStatus(statusNome: string | null | undefined): string {
  return (statusNome || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '');
}

export function getStatusBadgeClass(statusNome: string | null | undefined): string {
  const status = normalizarStatus(statusNome);
  if (!status) return FALLBACK_BADGE_CLASS;

  const exata = STATUS_BADGE_CLASSES[status];
  if (exata) return exata;

  // Variantes/composicoes nao cadastradas: negativos primeiro, para
  // "inativo"/"desativada" nao casarem como "ativo"/"ativa" por substring.
  if (status.includes('manutencao')) return STATUS_BADGE_CLASSES.manutencao;
  if (status.includes('parada') || status.includes('parado')) return STATUS_BADGE_CLASSES.parada;
  if (status.includes('pendente')) return STATUS_BADGE_CLASSES.pendente;
  if (status.includes('removido') || status.includes('removida')) return STATUS_BADGE_CLASSES.removido;
  if (
    status.includes('inativo') || status.includes('inativa') ||
    status.includes('desativado') || status.includes('desativada') ||
    status.includes('desligado') || status.includes('desligada')
  ) {
    return STATUS_BADGE_CLASSES.inativo;
  }
  if (
    status.includes('funcionando') || status.includes('operante') ||
    status.includes('ativo') || status.includes('ativa')
  ) {
    return STATUS_BADGE_CLASSES.ativo;
  }
  return FALLBACK_BADGE_CLASS;
}
