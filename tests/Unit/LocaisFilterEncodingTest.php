<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * Garante que o filtro "Nome" de Locais Cadastrados preserve acentos.
 *
 * Regressao: FILTER_SANITIZE_FULL_SPECIAL_CHARS convertia "PÚBLICO" em
 * "P&Uacute;BLICO"; com o htmlspecialchars() da saida o valor era exibido
 * literalmente como "&Uacute;" no campo de busca apos selecionar no autocomplete.
 */
class LocaisFilterEncodingTest extends TestCase
{
    private string $source = '';

    protected function setUp(): void
    {
        $path = __DIR__ . '/../../resources/listar_locais.php';
        if (!is_file($path)) {
            $this->markTestSkipped('Pagina listar_locais.php nao encontrada.');
        }

        $source = file_get_contents($path);
        if ($source === false) {
            $this->markTestSkipped('Nao foi possivel ler listar_locais.php.');
        }

        $this->source = $source;
    }

    public function testFiltroNomeNaoConverteAcentosEmEntidadesHtml(): void
    {
        $this->assertStringNotContainsString(
            'FILTER_SANITIZE_FULL_SPECIAL_CHARS',
            $this->source,
            'O filtro de nome nao pode sanitizar com FILTER_SANITIZE_FULL_SPECIAL_CHARS (gera &Uacute;).'
        );
    }

    public function testFiltroNomeDecodificaEntidadesAntigasDaSessao(): void
    {
        $this->assertStringContainsString(
            'html_entity_decode(',
            $this->source,
            'O filtro deve normalizar entidades HTML antigas salvas na sessao.'
        );
    }

    public function testDecodificacaoRestauraONomeComAcento(): void
    {
        $this->assertSame(
            'ARQUIVO PÚBLICO DE LONDRINA',
            html_entity_decode('ARQUIVO P&Uacute;BLICO DE LONDRINA', ENT_QUOTES | ENT_HTML5, 'UTF-8')
        );
    }
}
