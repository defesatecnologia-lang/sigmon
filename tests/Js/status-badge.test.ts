import { describe, it, expect } from 'vitest';
import { getStatusBadgeClass } from '../../src/assets/js/utils/status-badge';

describe('getStatusBadgeClass (listagens de alarmes e cameras)', () => {
  it('atribui uma cor a cada status cadastrado', () => {
    expect(getStatusBadgeClass('FUNCIONANDO')).toBe('bg-success');
    expect(getStatusBadgeClass('PARADA')).toBe('bg-danger');
    expect(getStatusBadgeClass('DESATIVADA')).toBe('bg-secondary');
    expect(getStatusBadgeClass('REMOVIDA')).toBe('bg-dark');
    expect(getStatusBadgeClass('MANUTENCAO')).toBe('bg-warning text-dark');
    expect(getStatusBadgeClass('ATIVO')).toBe('bg-success');
    expect(getStatusBadgeClass('INATIVO')).toBe('bg-secondary');
    expect(getStatusBadgeClass('DESLIGADO')).toBe('bg-secondary');
    expect(getStatusBadgeClass('PENDENTE')).toBe('bg-info text-dark');
  });

  it('sinonimos de funcionamento/partida compartilham a cor do grupo', () => {
    expect(getStatusBadgeClass('ATIVA')).toBe('bg-success');
    expect(getStatusBadgeClass('Operante')).toBe('bg-success');
    expect(getStatusBadgeClass('PARADO')).toBe('bg-danger');
    expect(getStatusBadgeClass('DESATIVADO')).toBe('bg-secondary');
    expect(getStatusBadgeClass('REMOVIDO')).toBe('bg-dark');
  });

  it('inativo/inativa nao sao tratados como ativo/ativa (substring)', () => {
    expect(getStatusBadgeClass('INATIVO')).not.toBe('bg-success');
    expect(getStatusBadgeClass('INATIVA')).not.toBe('bg-success');
    expect(getStatusBadgeClass('INATIVA')).toBe('bg-secondary');
  });

  it('normaliza caixa, espacos e acentos', () => {
    expect(getStatusBadgeClass('  funcionando  ')).toBe('bg-success');
    expect(getStatusBadgeClass('MANUTENÇÃO')).toBe('bg-warning text-dark');
    expect(getStatusBadgeClass('manutencao')).toBe('bg-warning text-dark');
  });

  it('status desconhecido ou vazio usa a cor padrao', () => {
    expect(getStatusBadgeClass('SEM STATUS')).toBe('bg-secondary');
    expect(getStatusBadgeClass('QUALQUER')).toBe('bg-secondary');
    expect(getStatusBadgeClass('')).toBe('bg-secondary');
    expect(getStatusBadgeClass(null)).toBe('bg-secondary');
    expect(getStatusBadgeClass(undefined)).toBe('bg-secondary');
  });
});
