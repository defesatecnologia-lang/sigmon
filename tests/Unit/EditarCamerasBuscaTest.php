<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * editar_cameras: a busca da camera a editar era um campo unico
 * (id="filtroBuscaCamera", placeholder "Local, IP ou tipo de camera"), que
 * mandava ?busca=<termo> para api_cameras. Agora sao dois filtros
 * independentes — Nome/Local e IP — no mesmo padrao das telas de manutencao:
 * api_cameras?nome= e api_cameras?ip=.
 *
 * Regressao: o campo unico nao deixava claro ao usuario qual busca fazer e
 * ainda reaproveitava o parametro generico ?busca=, sujeito as regras de
 * tamanho do RequestValidator.
 */
class EditarCamerasBuscaTest extends TestCase
{
    private string $path = '';

    protected function setUp(): void
    {
        $this->path = __DIR__ . '/../../resources/editar_cameras.php';
        if (!is_file($this->path)) {
            $this->markTestSkipped('resources/editar_cameras.php nao encontrado.');
        }
    }

    private function resource(): string
    {
        $source = file_get_contents($this->path);
        $this->assertIsString($source, 'Nao foi possivel ler resources/editar_cameras.php.');
        return (string)$source;
    }

    public function testTemCampoSeparadoDeNomeLocal(): void
    {
        $source = $this->resource();
        $this->assertStringContainsString('id="filtroLocalCamera"', $source);
        $this->assertStringContainsString('for="filtroLocalCamera"', $source);
    }

    public function testTemCampoSeparadoDeIp(): void
    {
        $source = $this->resource();
        $this->assertStringContainsString('id="filtroIpCamera"', $source);
        $this->assertStringContainsString('for="filtroIpCamera"', $source);
    }

    public function testNaoTemCampoUnicoDeBusca(): void
    {
        $this->assertStringNotContainsString(
            'filtroBuscaCamera',
            $this->resource(),
            'O campo unico de busca nao deve existir mais: foram separados Nome/Local e IP.'
        );
    }

    public function testMantemBotaoDeBuscaESelect(): void
    {
        $source = $this->resource();
        $this->assertStringContainsString('id="btnBuscarCamera"', $source);
        $this->assertStringContainsString('id="cameraSelector"', $source);
    }
}