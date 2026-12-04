<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * Garante que a secao de anexos de CRUD (id="anexosSection") seja renderizada
 * no formulario de alarme e de camera.
 *
 * Regressao: anexos-section.php decidia o bloco pelo $modo — variavel generica
 * das paginas ('cadastro', 'editar'). Como cadastro_alarmes.php e
 * editar_alarmes.php definem $modo antes de incluir alarme-form.php, o valor
 * vazava para o partial e a secao de CRUD nao era renderizada: os anexos
 * (fotos/arquivos) desapareciam do formulario de alarme. Agora o partial usa
 * $anexosModo, explicitamente definido em cada include.
 */
class AnexosSectionModoTest extends TestCase
{
    private string $path = '';

    protected function setUp(): void
    {
        $this->path = __DIR__ . '/../../inc/partials/anexos-section.php';
        if (!is_file($this->path)) {
            $this->markTestSkipped('anexos-section.php nao encontrado.');
        }
    }

    private function render(array $vars): string
    {
        extract($vars);
        ob_start();
        include $this->path;
        return (string)ob_get_clean();
    }

    public function testPartialNaoDependeDaVariavelModoDaPagina(): void
    {
        $source = (string)file_get_contents($this->path);
        $this->assertStringNotContainsString(
            '$modo === \'crud\'',
            $source,
            'O partial nao pode decidir o bloco de CRUD pelo $modo generico da pagina.'
        );
        $this->assertStringContainsString('$anexosModo', $source, 'O partial deve usar $anexosModo.');
    }

    public function testCadastroDeAlarmeRenderizaSecaoDeAnexos(): void
    {
        // Simula o que alarme-form.php passa apos "cadastro_alarmes.php" definir $modo='cadastro'.
        $html = $this->render(['modo' => 'cadastro', 'anexosModo' => 'crud', 'pending' => true]);

        $this->assertStringContainsString('id="anexosSection"', $html);
        $this->assertStringContainsString('anexos-section-pending', $html);
        $this->assertStringNotContainsString('secaoAnexosManutencao', $html);
    }

    public function testEdicaoDeAlarmeRenderizaSecaoDeAnexosVisivel(): void
    {
        $html = $this->render(['modo' => 'editar', 'anexosModo' => 'crud', 'pending' => false]);

        $this->assertStringContainsString('id="anexosSection"', $html);
        $this->assertStringNotContainsString('secaoAnexosManutencao', $html);
        // Em edicao a secao nao nasce oculta.
        $this->assertStringNotContainsString('anexos-section-pending', $html);
    }

    public function testCadastroEEdicaoDeCameraContinuamRenderizandoAnexos(): void
    {
        foreach ([['anexosModo' => 'crud', 'pending' => true], ['anexosModo' => 'crud']] as $vars) {
            $this->assertStringContainsString('id="anexosSection"', $this->render($vars));
        }
    }

    public function testManutencaoContinuaRenderizandoBlocoProprio(): void
    {
        $html = $this->render(['anexosModo' => 'manutencao', 'tipo' => 'alarme']);

        $this->assertStringContainsString('secaoAnexosManutencao', $html);
        $this->assertStringContainsString('data-manutencao-alarme-id', $html);
        $this->assertStringNotContainsString('id="anexosSection"', $html);
    }

    public function testPagesDefinemAnexosModoNosIncludes(): void
    {
        $incluAnexos = [
            __DIR__ . '/../../inc/partials/alarme-form.php',
            __DIR__ . '/../../resources/cadastro_cameras.php',
            __DIR__ . '/../../resources/editar_cameras.php',
            __DIR__ . '/../../resources/manutencao_alarmes.php',
            __DIR__ . '/../../resources/manutencao_cameras.php',
        ];
        foreach ($incluAnexos as $arquivo) {
            if (!is_file($arquivo)) {
                $this->markTestSkipped(basename($arquivo) . ' nao encontrado.');
            }
            $fonte = (string)file_get_contents($arquivo);
            $this->assertStringContainsString(
                '$anexosModo',
                $fonte,
                basename($arquivo) . ' deve definir $anexosModo antes de incluir anexos-section.php.'
            );
        }
    }
}