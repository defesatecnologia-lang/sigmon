<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * Garante que o autocomplete de locais (api_locais) so retorne locais ativos.
 *
 * Regressao: locais duplicados excluidos em "Locais Cadastrados" usam soft
 * delete (deleted_at), porem api_locais nao filtrava deleted_at — os registros
 * excluidos continuavam aparecendo no cadastro/edicao de alarmes e cameras.
 */
class ApiLocaisSoftDeleteTest extends TestCase
{
    private string $source = '';

    protected function setUp(): void
    {
        $path = __DIR__ . '/../../api/v2/api_locais.php';
        if (!is_file($path)) {
            $this->markTestSkipped('api_locais.php nao encontrado.');
        }

        $source = file_get_contents($path);
        if ($source === false) {
            $this->markTestSkipped('Nao foi possivel ler api_locais.php.');
        }

        $this->source = $source;
    }

    public function testConsultaFiltraLocaisSoftDeleted(): void
    {
        $this->assertStringContainsString(
            'l.deleted_at IS NULL',
            $this->source,
            'api_locais deve ignorar locais excluidos logicamente (deleted_at IS NULL).'
        );
    }

    public function testFiltroSoftDeleteIntegraOGrupoDeCondicoesWhere(): void
    {
        $this->assertMatchesRegularExpression(
            '/\$where\s*=\s*\[[^\]]*l\.deleted_at IS NULL/',
            $this->source,
            'A condicao l.deleted_at IS NULL deve fazer parte do array $where (AND), nao de um bloco condicional.'
        );
    }

    public function testConsultaRetornaDadosCompletosDoLocalParaPreenchimento(): void
    {
        // O autocomplete de Nome/Local (cadastro de cameras) preenche o
        // formulario a partir do item selecionado: endereco completo,
        // tipo/regiao/secretaria, coordenadas e central de alarme.
        foreach ([
            'l.tem_alarme',
            'l.alarme_conta',
            'l.horario_funcionamento',
            'sec.nome AS secretaria_nome',
            'tl.nome AS tipo_local_nome',
            'LEFT JOIN secretarias sec',
            'LEFT JOIN tipos_locais tl',
        ] as $trecho) {
            $this->assertStringContainsString(
                $trecho,
                $this->source,
                "api_locais deve selecionar/juntar '{$trecho}' para o autopreenchimento do local."
            );
        }
    }
}