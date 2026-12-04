<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Garante que a listagem de alarmes continue devolvendo os campos de endereco
 * usados pelo formulario de edicao (fillForm) e o vinculo com o local.
 *
 * O formulario preenche os campos pelo atributo "name"; por isso os aliases
 * precisam ser exatamente bairro, cidade, uf, cep e local_id.
 */
class AlarmeListFieldsTest extends TestCase
{
    private string $source = '';

    protected function setUp(): void
    {
        $path = __DIR__ . '/../../api/v2/api_alarmes.php';
        if (!is_file($path)) {
            $this->markTestSkipped('Endpoint api_alarmes.php nao encontrado.');
        }

        $source = file_get_contents($path);
        if ($source === false) {
            $this->markTestSkipped('Nao foi possivel ler api_alarmes.php.');
        }

        $this->source = $source;
    }

    #[DataProvider('camposDeEnderecoProvider')]
    public function testListagemDevolveCamposDeEndereco(string $campoAlarme, string $campoLocal): void
    {
        $this->assertStringContainsString(
            "COALESCE(NULLIF(a.{$campoAlarme}, ''), NULLIF(l.{$campoLocal}, '')) AS {$campoAlarme}",
            $this->source,
            "api_alarmes deve devolver o campo {$campoAlarme} (alarme com fallback no local)."
        );
    }

    public static function camposDeEnderecoProvider(): array
    {
        return [
            'endereco' => ['endereco', 'logradouro'],
            'numero' => ['numero', 'numero'],
            'bairro' => ['bairro', 'bairro'],
            'cidade' => ['cidade', 'cidade'],
            'uf' => ['uf', 'uf'],
            'cep' => ['cep', 'cep'],
        ];
    }

    public function testListagemDevolveLocalIdComFallbackPorConta(): void
    {
        $this->assertStringContainsString(
            'COALESCE(a.alarme_local_id, l.id) AS local_id',
            $this->source,
            'api_alarmes deve devolver local_id para o formulario de edicao.'
        );
        $this->assertStringContainsString(
            'LEFT JOIN locais l ON l.id = COALESCE(',
            $this->source,
            'api_alarmes deve vincular o local por alarme_local_id.'
        );
        $this->assertStringContainsString(
            'lc.alarme_conta = a.conta',
            $this->source,
            'api_alarmes deve manter fallback por conta para alarmes antigos.'
        );
        $this->assertStringContainsString(
            'ln.nome = a.local',
            $this->source,
            'api_alarmes deve tentar o nome como ultimo fallback para alarmes antigos.'
        );
        $this->assertStringContainsString(
            'HAVING COUNT(*) = 1',
            $this->source,
            'O fallback por nome so deve ser usado quando o nome for unico.'
        );
    }

    public function testDadosDoAlarmeTemPrioridadeSobreOsDoLocal(): void
    {
        $this->assertStringNotContainsString(
            'COALESCE(l.bairro, a.bairro) AS bairro',
            $this->source,
            'Dados gravados no alarme nao podem ser sobrescritos silenciosamente pelo local.'
        );
    }
}
