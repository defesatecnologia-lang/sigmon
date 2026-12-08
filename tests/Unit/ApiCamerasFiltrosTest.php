<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * api_cameras: filtros separados de IP e Nome/Local (tela de OS de cameras) e
 * joins da query de contagem.
 *
 * Regressao 1: $countBaseFrom so tinha LEFT JOIN status, porem o WHERE pode
 * referenciar l.nome / cm.nome / sec.nome (busca por nome de local, modelo ou
 * secretaria) — a contagem quebrava com "Unknown column" e a busca por nome
 * nao retornava resultado nenhum.
 * Regressao 2: a tela usava um campo unico (busca) para IP e nome; agora
 * api_cameras aceita ip= (exato ou prefixo) e nome= (parcial).
 */
class ApiCamerasFiltrosTest extends TestCase
{
    private string $source = '';

    protected function setUp(): void
    {
        $path = __DIR__ . '/../../api/v2/api_cameras.php';
        if (!is_file($path)) {
            $this->markTestSkipped('api_cameras.php nao encontrado.');
        }
        $source = file_get_contents($path);
        if ($source === false) {
            $this->markTestSkipped('Nao foi possivel ler api_cameras.php.');
        }
        $this->source = $source;
    }

    public function testContagemTemOsJoinsUsadosNoWhere(): void
    {
        preg_match('/\$countBaseFrom\s*=\s*"(.*?)"/s', $this->source, $m);
        $this->assertNotEmpty($m, 'Bloco $countBaseFrom nao encontrado.');
        $from = $m[1];

        foreach (['LEFT JOIN locais l', 'LEFT JOIN secretarias sec', 'LEFT JOIN catalogo_modelos cm'] as $join) {
            $this->assertStringContainsString(
                $join,
                $from,
                "A query de contagem precisa de {$join}: o WHERE referencia essas tabelas na busca por nome."
            );
        }
    }

    public function testAceitaFiltroSeparadoDeIp(): void
    {
        $this->assertStringContainsString("'ip' => 'string|max:45'", $this->source);
        $this->assertStringContainsString('INET_ATON(e.ip) = INET_ATON(:filtro_ip)', $this->source);
        $this->assertStringContainsString('e.ip LIKE :filtro_ip_like', $this->source);
    }

    public function testAceitaFiltroSeparadoDeNome(): void
    {
        $this->assertStringContainsString("'nome' => 'string|max:100'", $this->source);
        $this->assertStringContainsString(
            '(l.nome LIKE :filtro_nome OR cm.nome LIKE :filtro_nome OR sec.nome LIKE :filtro_nome)',
            $this->source
        );
    }

    public function testCacheConsideraOsNovosFiltros(): void
    {
        // Sem os filtros na chave, uma busca poderia devolver resultado em cache
        // de outra busca.
        preg_match('/\$cacheKeyParts\s*=\s*\[(.*?)\];/s', $this->source, $m);
        $this->assertNotEmpty($m, 'Bloco $cacheKeyParts nao encontrado.');
        $this->assertStringContainsString('$filtroIp', $m[1]);
        $this->assertStringContainsString('$filtroNome', $m[1]);
    }

    public function testFiltroBuscaGenericoContinuaDisponivel(): void
    {
        $this->assertStringContainsString("'busca' => 'string|max:100'", $this->source);
    }
}