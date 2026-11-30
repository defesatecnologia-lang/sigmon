<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Auditoria\AuditoriaPainel;
use PHPUnit\Framework\TestCase;

class AuditoriaPainelTest extends TestCase
{
    public function testEntidadesCobreItensDoPainelESeparaCamerasEAlarmes(): void
    {
        $entidades = AuditoriaPainel::entidades();

        $this->assertArrayHasKey('secretarias', $entidades);
        $this->assertArrayHasKey('usuarios', $entidades);
        $this->assertArrayHasKey('locais', $entidades);
        $this->assertArrayHasKey('tipos_locais', $entidades);
        $this->assertArrayNotHasKey('equipamentos', $entidades);
        $this->assertArrayNotHasKey('central_alarmes', $entidades);
    }

    public function testNormalizarEntidadeRejeitaEntidadeDesconhecida(): void
    {
        $this->assertSame('locais', AuditoriaPainel::normalizarEntidade('locais'));
        $this->assertNull(AuditoriaPainel::normalizarEntidade('equipamentos'));
        $this->assertNull(AuditoriaPainel::normalizarEntidade(''));
    }

    public function testRotuloRegistroUsaNomeESiglaQuandoDisponiveis(): void
    {
        $depois = json_encode(['nome' => 'Secretaria de Educação', 'sigla' => 'SEDUC']);

        $this->assertSame(
            'Secretaria de Educação (SEDUC)',
            AuditoriaPainel::rotuloRegistro(10, null, (string)$depois)
        );
    }

    public function testRotuloRegistroUsaDadosAntesEmExclusao(): void
    {
        $antes = json_encode(['id' => 3, 'nome' => 'Região Central']);

        $this->assertSame('Região Central', AuditoriaPainel::rotuloRegistro(3, (string)$antes, null));
    }

    public function testRotuloRegistroUsaLoginComoFallback(): void
    {
        $dados = json_encode(['nome' => '', 'usuario' => 'joao.silva']);

        $this->assertSame('joao.silva', AuditoriaPainel::rotuloRegistro(42, null, (string)$dados));
    }

    public function testRotuloRegistroUsaIdComoUltimoFallback(): void
    {
        $this->assertSame('#99', AuditoriaPainel::rotuloRegistro(99, null, null));
        $this->assertSame('#99', AuditoriaPainel::rotuloRegistro(99, '{invalido', null));
    }

    public function testResumoDeCadastroEExclusao(): void
    {
        $this->assertSame('Cadastro realizado.', AuditoriaPainel::resumo(1, null, '{}'));
        $this->assertSame('Exclusão realizada.', AuditoriaPainel::resumo(3, '{}', null));
    }

    public function testResumoListaApenasCamposAlterados(): void
    {
        $antes = json_encode(['nome' => 'Antigo', 'sigla' => 'OLD', 'ativo' => 1, 'updated_at' => '2026-11-29 10:00:00']);
        $depois = json_encode(['nome' => 'Novo', 'sigla' => 'OLD', 'ativo' => 0, 'updated_at' => '2026-11-30 10:00:00']);

        $resumo = AuditoriaPainel::resumo(2, (string)$antes, (string)$depois);

        $this->assertStringContainsString('nome', $resumo);
        $this->assertStringContainsString('ativo', $resumo);
        $this->assertStringNotContainsString('sigla', $resumo);
        $this->assertStringNotContainsString('updated_at', $resumo);
    }

    public function testResumoIgnoraMetadadosDeAuditoria(): void
    {
        $antes = json_encode(['nome' => 'Local', '_auditoria' => ['acao' => 'X']]);
        $depois = json_encode(['nome' => 'Local', '_auditoria' => ['acao' => 'Y']]);

        $this->assertSame(
            'Atualização sem mudanças detectadas.',
            AuditoriaPainel::resumo(2, (string)$antes, (string)$depois)
        );
    }
}
