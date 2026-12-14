import { describe, it, expect, beforeEach, vi } from 'vitest';
import '../../src/assets/js/modules/dashboard-charts';

describe('grafico de status de alarmes (home)', () => {
  beforeEach(() => {
    document.body.innerHTML = '<canvas id="alarmChart"></canvas>';
  });

  it('fatia Parada usa a mesma lista do card Parados do controle de alarmes', () => {
    const manager = new (window as any).ChartManager();
    const createChart = vi.fn();
    manager.createChart = createChart;

    manager.updateAlarmStatusChart([
      { status: 'ATIVO', quantidade: 10 },
      { status: 'FUNCIONANDO', quantidade: 5 },
      // Somente PARADO/PARADA contam como "parados" (regra do card).
      { status: 'PARADA', quantidade: 1 },
      { status: 'PARADO', quantidade: 2 },
      // Fora da regra do card: nao podem inflar a fatia "Parada".
      { status: 'INATIVO', quantidade: 3 },
      { status: 'DESATIVADA', quantidade: 2 },
      { status: 'DESLIGADO', quantidade: 7 },
      { status: 'MANUTENCAO', quantidade: 4 },
      { status: 'PENDENTE', quantidade: 2 },
      { status: 'SEM STATUS', quantidade: 6 },
    ]);

    expect(createChart).toHaveBeenCalledTimes(1);
    const data = createChart.mock.calls[0][2];
    const mapa = Object.fromEntries(data.labels.map((label: string, i: number) => [label, data.datasets[0].data[i]]));

    // Mesmos numeros dos cards Funcionando/Parados do controle de alarmes.
    expect(mapa['Funcionando']).toBe(15);
    expect(mapa['Parada']).toBe(3);
    expect(mapa['Sem Alarme']).toBe(6);
    expect(mapa['Outros']).toBe(18);

    // O total central continua sendo a soma de todos os alarmes.
    const options = createChart.mock.calls[0][3];
    expect(options.plugins.centerText.text).toBe('Total\n42');
  });
});
