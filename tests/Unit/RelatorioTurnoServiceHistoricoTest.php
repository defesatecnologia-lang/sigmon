<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\RelatorioTurnoService;
use PHPUnit\Framework\TestCase;

class RelatorioTurnoServiceHistoricoTest extends TestCase
{
    private $dbMock;

    protected function setUp(): void
    {
        $this->dbMock = $this->createMock(\database::class);
    }

    private function service(): RelatorioTurnoService
    {
        return new RelatorioTurnoService($this->dbMock);
    }

    public function testTurnoAnteriorPulaDomingoAntesDoExpedienteDeSegunda(): void
    {
        $this->assertSame(
            ['data' => '2026-12-19', 'turno' => 'DIURNO'],
            $this->service()->turnoAnteriorInfo('2026-12-21', 'DIURNO')
        );
    }

    public function testTurnoAnteriorUsaExpedienteDiurnoDoDiaAnterior(): void
    {
        $this->assertSame(
            ['data' => '2026-12-21', 'turno' => 'DIURNO'],
            $this->service()->turnoAnteriorInfo('2026-12-22', 'DIURNO')
        );
    }

    public function testTurnoAtualPermaneceDiurnoInclusiveForaDoHorarioDeExpediente(): void
    {
        $this->assertSame(
            ['data' => '2026-12-21', 'turno' => 'DIURNO'],
            $this->service()->turnoAtual(new \DateTimeImmutable('2026-12-21 22:00:00'))
        );
    }

    public function testIntervaloMesReferenciaDezembroViraParaJaneiro(): void
    {
        $intervalo = $this->service()->intervaloMesReferencia('2026-12-14');

        $this->assertSame('2026-12-14', $intervalo['referencia']);
        $this->assertSame('2026-12', $intervalo['mes']);
        $this->assertSame('2026-12-01', $intervalo['inicio']);
        $this->assertSame('2027-01-01', $intervalo['fim_exclusivo']);
    }

    public function testIntervaloMesReferenciaFevereiro(): void
    {
        $intervalo = $this->service()->intervaloMesReferencia('2024-02-29');

        $this->assertSame('2024-02-01', $intervalo['inicio']);
        $this->assertSame('2024-03-01', $intervalo['fim_exclusivo']);
    }

    public function testIntervaloMesSemReferenciaUsaMesDoTurnoAtual(): void
    {
        $service = $this->service();
        $intervalo = $service->intervaloMesReferencia();
        $turnoAtual = $service->turnoAtual();

        $this->assertSame(substr($turnoAtual['data'], 0, 7), $intervalo['mes']);
        $this->assertSame(substr($turnoAtual['data'], 0, 8) . '01', $intervalo['inicio']);
    }

    public function testIntervaloMesReferenciaInvalidaLancaExcecao(): void
    {
        $this->expectException(\App\Exception\ServiceException::class);
        $this->service()->intervaloMesReferencia('14/12/2026');
    }

    public function testGetHistoricoFiltraPeloMesDaReferencia(): void
    {
        $capturado = [];
        $rows = [(object)['id' => 3, 'data' => '2026-11-30', 'turno' => 'NOTURNO']];
        $this->dbMock->method('query')
            ->willReturnCallback(function ($sql, $params = []) use (&$capturado, $rows) {
                $capturado = ['sql' => $sql, 'params' => $params];
                return ['status' => 'success', 'data' => $rows];
            });

        $historico = $this->service()->getHistorico(null, RelatorioTurnoService::HISTORICO_MAX_MENSAL, '2026-11-15');

        $this->assertSame($rows, $historico);
        $this->assertStringContainsString('rt.data >= ? AND rt.data < ?', $capturado['sql']);
        // Fechamento mensal: só novembro/2026, nada de meses anteriores.
        $this->assertSame(['2026-11-01', '2026-12-01', 62], $capturado['params']);
    }

    public function testGetHistoricoComSecretariaMantemOrdemDosParametros(): void
    {
        $capturado = [];
        $this->dbMock->method('query')
            ->willReturnCallback(function ($sql, $params = []) use (&$capturado) {
                $capturado = ['sql' => $sql, 'params' => $params];
                return ['status' => 'success', 'data' => []];
            });

        $this->service()->getHistorico(7, 10, '2026-12-14');

        $this->assertStringContainsString('EXISTS', $capturado['sql']);
        $this->assertSame(['2026-12-01', '2027-01-01', 7, 10], $capturado['params']);
    }

    public function testGetHistoricoLimitaAoMaximoMensal(): void
    {
        $paramsCapturados = [];
        $this->dbMock->method('query')
            ->willReturnCallback(function ($sql, $params = []) use (&$paramsCapturados) {
                $paramsCapturados = $params;
                return ['status' => 'success', 'data' => []];
            });

        $this->service()->getHistorico(null, 500, '2026-12-14');

        $this->assertSame(RelatorioTurnoService::HISTORICO_MAX_MENSAL, end($paramsCapturados));
    }

    public function testConsultarRelatorioRetornaHistoricoDoMesMesmoSemRelatorio(): void
    {
        $rows = [(object)['id' => 3, 'data' => '2026-12-10', 'turno' => 'DIURNO']];
        $this->dbMock->method('query')
            ->willReturnCallback(function ($sql, $params = []) use ($rows) {
                if (str_contains($sql, 'rt.data >= ?')) {
                    return ['status' => 'success', 'data' => $rows];
                }
                return ['status' => 'success', 'data' => []];
            });

        $dados = $this->service()->consultarRelatorio('2026-12-14', 'DIURNO');

        $this->assertNull($dados['relatorio']);
        $this->assertSame($rows, $dados['historico']);
        $this->assertSame('2026-12', $dados['historico_mes']);
    }

    public function testConsultarRelatorioComDataInvalidaUsaMesAtual(): void
    {
        $this->dbMock->method('query')
            ->willReturn(['status' => 'success', 'data' => []]);

        $service = $this->service();
        $dados = $service->consultarRelatorio('data-invalida', 'DIURNO');

        $this->assertSame(substr($service->turnoAtual()['data'], 0, 7), $dados['historico_mes']);
        $this->assertSame([], $dados['historico']);
    }

    public function testHistoricoVisiveisPadraoEhTres(): void
    {
        $this->assertSame(3, RelatorioTurnoService::HISTORICO_VISIVEIS);
    }
}
