<?php

declare(strict_types=1);

namespace App\Auditoria;

/**
 * Regras de apresentação da auditoria do painel de administração.
 *
 * Câmeras e alarmes possuem telas de auditoria próprias. Esta classe cobre os
 * itens gerenciados pelo painel: usuários, locais e as tabelas lookup.
 */
final class AuditoriaPainel
{
    /** @var array<string, string> */
    public const ENTIDADES = [
        'secretarias'       => 'Secretarias',
        'usuarios'          => 'Usuários',
        'locais'            => 'Locais',
        'regioes'           => 'Regiões',
        'tipos_locais'      => 'Tipos de Local',
        'tipos_equipamento' => 'Tipos de Equipamento',
        'tipos_secretaria'  => 'Tipos de Secretaria',
        'marcas'            => 'Marcas',
        'status'            => 'Status',
    ];

    private const CAMPOS_IGNORADOS = ['_auditoria', 'created_at', 'updated_at'];

    /**
     * @return array<string, string>
     */
    public static function entidades(): array
    {
        return self::ENTIDADES;
    }

    public static function normalizarEntidade(string $entidade): ?string
    {
        $entidade = trim($entidade);

        return array_key_exists($entidade, self::ENTIDADES) ? $entidade : null;
    }

    public static function rotuloEntidade(string $entidade): string
    {
        return self::ENTIDADES[$entidade] ?? $entidade;
    }

    /**
     * @return array<string, mixed>
     */
    public static function decodificar(?string $json): array
    {
        if ($json === null || trim($json) === '') {
            return [];
        }

        $dados = json_decode($json, true);

        return is_array($dados) ? $dados : [];
    }

    public static function rotuloRegistro(int $entidadeId, ?string $dadosAntes, ?string $dadosDepois): string
    {
        $antes = self::decodificar($dadosAntes);
        $depois = self::decodificar($dadosDepois);
        $dados = $depois !== [] ? $depois : $antes;

        $nome = self::valorTexto($dados, 'nome');
        $sigla = self::valorTexto($dados, 'sigla');

        if ($nome !== '' && $sigla !== '') {
            return $nome . ' (' . $sigla . ')';
        }
        if ($nome !== '') {
            return $nome;
        }

        $usuario = self::valorTexto($dados, 'usuario');
        if ($usuario !== '') {
            return $usuario;
        }

        return '#' . $entidadeId;
    }

    /**
     * @param array<string, mixed> $dados
     */
    private static function valorTexto(array $dados, string $campo): string
    {
        $valor = $dados[$campo] ?? null;

        return is_scalar($valor) ? trim((string)$valor) : '';
    }

    public static function resumo(int $operacaoId, ?string $dadosAntes, ?string $dadosDepois): string
    {
        if ($operacaoId === 1) {
            return 'Cadastro realizado.';
        }
        if ($operacaoId === 3) {
            return 'Exclusão realizada.';
        }
        if ($operacaoId !== 2) {
            return 'Alteração registrada.';
        }

        $antes = self::decodificar($dadosAntes);
        $depois = self::decodificar($dadosDepois);

        if ($antes === [] || $depois === []) {
            return 'Atualização realizada.';
        }

        $camposAlterados = [];
        $campos = array_unique(array_merge(array_keys($antes), array_keys($depois)));

        foreach ($campos as $campo) {
            $campo = (string)$campo;
            if (in_array($campo, self::CAMPOS_IGNORADOS, true)) {
                continue;
            }

            $valorAntigo = $antes[$campo] ?? null;
            $valorNovo = $depois[$campo] ?? null;
            if ($valorAntigo !== $valorNovo) {
                $camposAlterados[] = $campo;
            }
        }

        if ($camposAlterados === []) {
            return 'Atualização sem mudanças detectadas.';
        }

        return 'Campos alterados: ' . implode(', ', array_slice($camposAlterados, 0, 8));
    }
}
