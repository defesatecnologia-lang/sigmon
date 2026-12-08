<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Api\RequestValidator;
use PHPUnit\Framework\TestCase;

/**
 * Regressao: as regras min/max sao de TAMANHO (caracteres).
 *
 * validateMax usava is_numeric(), que tratava a string "12345" como numero e
 * comparava 12345 > 100 — reprovando qualquer busca textual com valor numerico
 * >= 101. Na pratica, digitar uma conta de alarme no filtro da pagina de
 * ordem de servico fazia api_alarmes responder 422 VALIDATION_ERROR (o select
 * mostrava "Erro ao carregar alarmes") em vez de trazer o alarme.
 */
class RequestValidatorSizeRulesTest extends TestCase
{
    public function testBuscaNumericaGrandePassaNaRegraDeTamanho(): void
    {
        // Regras exatas de api/v2/api_alarmes.php
        $v = new RequestValidator([
            'page_num' => '1',
            'per_page' => '50',
            'busca' => '123456',
        ]);
        $v->validate([
            'id' => 'numeric|min:0',
            'page_num' => 'numeric|min:1',
            'per_page' => 'numeric|min:1|max:100',
            'status' => 'string|max:50',
            'regiao' => 'string|max:50',
            'conta' => 'numeric|min:0',
            'nome' => 'string|max:100',
            'busca' => 'string|max:100',
        ]);

        $this->assertFalse($v->fails(), 'Busca por conta grande nao deve falhar na validacao: ' . json_encode($v->errors()));
    }

    public function testBuscaAcimaDoLimiteDeCaracteresReprova(): void
    {
        $v = new RequestValidator(['busca' => str_repeat('9', 101)]);
        $v->validate(['busca' => 'string|max:100']);

        $this->assertTrue($v->fails());
    }

    public function testBuscaNoLimiteDeCaracteresPassa(): void
    {
        $v = new RequestValidator(['busca' => str_repeat('9', 100)]);
        $v->validate(['busca' => 'string|max:100']);

        $this->assertFalse($v->fails());
    }

    public function testMinPorTamanhoParaStringNumerica(): void
    {
        $v = new RequestValidator(['codigo' => '12345']);
        $v->validate(['codigo' => 'string|min:5']);
        $this->assertFalse($v->fails());

        $v2 = new RequestValidator(['codigo' => '12']);
        $v2->validate(['codigo' => 'string|min:5']);
        $this->assertTrue($v2->fails());
    }

    public function testMinMaxNumericosParaValoresNumericosDeVerdade(): void
    {
        // Payload JSON pode entregar int/float reais: nesse caso min/max
        // continuam comparando o valor (ex.: per_page, alarme_id).
        $v = new RequestValidator(['per_page' => 100, 'alarme_id' => 7]);
        $v->validate([
            'per_page' => 'numeric|min:1|max:100',
            'alarme_id' => 'numeric|min:1',
        ]);
        $this->assertFalse($v->fails(), json_encode($v->errors()));

        $v2 = new RequestValidator(['per_page' => 101]);
        $v2->validate(['per_page' => 'numeric|min:1|max:100']);
        $this->assertTrue($v2->fails());

        $v3 = new RequestValidator(['alarme_id' => 0]);
        $v3->validate(['alarme_id' => 'numeric|min:1']);
        $this->assertTrue($v3->fails());
    }

    public function testPerPageComoStringNumericaContinuaValido(): void
    {
        // $_GET entrega strings: "100" tem 3 caracteres e 100 de valor,
        // ambos dentro do limite.
        $v = new RequestValidator(['per_page' => '100']);
        $v->validate(['per_page' => 'numeric|min:1|max:100']);
        $this->assertFalse($v->fails());
    }

    public function testApiCamerasTambemAceitaBuscaNumericaGrande(): void
    {
        // Regras exatas de api/v2/api_cameras.php
        $v = new RequestValidator([
            'busca' => '123456',
            'per_page' => '50',
            'excluir_manutencao' => '1',
            'status' => 'ativo',
        ]);
        $v->validate([
            'id' => 'numeric|min:0',
            'busca' => 'string|max:100',
            'excluir_manutencao' => 'string|max:5',
            'page_num' => 'numeric|min:1',
            'per_page' => 'numeric|min:1|max:200',
            'modelo_id' => 'numeric|min:1',
            'local_id' => 'numeric|min:1',
            'status' => 'string|max:50',
        ]);
        $this->assertFalse($v->fails(), json_encode($v->errors()));
    }
}