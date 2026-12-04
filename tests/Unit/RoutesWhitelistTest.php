<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * Guarda de roteamento: o public/index.php converte em 404 qualquer pagina
 * que nao esteja na whitelist de inc/pages.php — e essa checagem roda ANTES
 * do dispatch das rotas registradas ($routes). Um handler existente e
 * registrado, mas fora da whitelist, fica inatingivel (ex.: action_administracao,
 * que quebrava criar/editar/excluir nas Tabelas Lookup).
 */
class RoutesWhitelistTest extends TestCase
{
    private function collectTargets(string $pattern): array
    {
        $targets = [];
        $dirs = [
            __DIR__ . '/../../resources',
            __DIR__ . '/../../accounts',
            __DIR__ . '/../../auth',
            __DIR__ . '/../../inc',
        ];
        foreach ($dirs as $dir) {
            $files = array_merge(glob($dir . '/*.php') ?: [], glob($dir . '/partials/*.php') ?: []);
            foreach ($files as $file) {
                $content = (string) file_get_contents($file);
                if (preg_match_all($pattern, $content, $m)) {
                    foreach ($m[1] as $target) {
                        $targets[$target] = basename($file);
                    }
                }
            }
        }
        return $targets;
    }

    public function testFormActionTargetsAreWhitelisted(): void
    {
        $targets = $this->collectTargets('/action="\?page=([a-z_]+)"/');
        $this->assertNotEmpty($targets, 'Nenhum form action "?page=..." encontrado — regex do teste precisa de revisao.');

        $pages = require __DIR__ . '/../../inc/pages.php';
        $missing = array_diff(array_keys($targets), $pages);

        $this->assertSame(
            [],
            $missing,
            'Paginas usadas em <form action="?page=..."> mas ausentes de inc/pages.php (voltam 404): '
            . implode(', ', $missing)
        );
    }

    public function testLinkTargetsAreWhitelisted(): void
    {
        $targets = $this->collectTargets('/href="[^"]*\?page=([a-z_]+)"/');
        $this->assertNotEmpty($targets, 'Nenhum href "?page=..." encontrado — regex do teste precisa de revisao.');

        $pages = require __DIR__ . '/../../inc/pages.php';
        $missing = array_diff(array_keys($targets), $pages);

        $this->assertSame(
            [],
            $missing,
            'Paginas usadas em <a href="?page=..."> mas ausentes de inc/pages.php (voltam 404): '
            . implode(', ', $missing)
        );
    }

    public function testActionRoutesRegisteredInIndexAreWhitelisted(): void
    {
        $index = (string) file_get_contents(__DIR__ . '/../../public/index.php');
        $this->assertTrue(
            (bool) preg_match('/\$routes\s*=\s*\[(.*?)\n\];/s', $index, $m),
            'Bloco $routes nao encontrado em public/index.php.'
        );

        preg_match_all("/'([a-z_]+)'\s*=>\s*\[/", $m[1], $routeNames);
        $this->assertNotEmpty($routeNames[1]);

        $pages = require __DIR__ . '/../../inc/pages.php';
        $missing = array_diff($routeNames[1], $pages);

        $this->assertSame(
            [],
            $missing,
            'Rotas registradas em $routes (public/index.php) mas ausentes de inc/pages.php: '
            . implode(', ', $missing)
        );
    }
}
