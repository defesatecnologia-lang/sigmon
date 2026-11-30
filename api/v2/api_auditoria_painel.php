<?php

use App\Api\ApiResponse;
use App\Auditoria\AuditoriaPainel;

/**
 * Converte uma data (YYYY-MM-DD ou DD/MM/YYYY) para o filtro SQL.
 */
function auditoriaPainelParseDate(?string $value, bool $endOfDay = false): ?string
{
    if (!$value) {
        return null;
    }

    $value = trim($value);
    if ($value === '') {
        return null;
    }

    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1) {
        return $value . ($endOfDay ? ' 23:59:59' : ' 00:00:00');
    }

    if (preg_match('/^\d{2}\/\d{2}\/\d{4}$/', $value) === 1) {
        $parts = explode('/', $value);
        $normalized = $parts[2] . '-' . $parts[1] . '-' . $parts[0];

        return $normalized . ($endOfDay ? ' 23:59:59' : ' 00:00:00');
    }

    return null;
}

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        ApiResponse::error('BAD_REQUEST', 'Apenas GET é permitido');
    }

    $db = db();

    $page = max(1, (int)($_GET['page_num'] ?? 1));
    $perPage = (int)($_GET['per_page'] ?? 20);
    if ($perPage < 1) {
        $perPage = 20;
    }
    if ($perPage > 100) {
        $perPage = 100;
    }
    $offset = ($page - 1) * $perPage;

    $entidades = array_keys(AuditoriaPainel::entidades());
    $entidade = AuditoriaPainel::normalizarEntidade((string)($_GET['entidade'] ?? ''));
    $usuarioId = (int)($_GET['usuario_id'] ?? 0);
    $registroId = (int)($_GET['registro_id'] ?? 0);
    $operacao = strtoupper(trim((string)($_GET['operacao'] ?? '')));
    $busca = trim((string)($_GET['busca'] ?? ''));
    $dataInicial = auditoriaPainelParseDate($_GET['data_inicial'] ?? null, false);
    $dataFinal = auditoriaPainelParseDate($_GET['data_final'] ?? null, true);

    $params = [];
    if ($entidade !== null) {
        $where = ['a.entidade = :entidade'];
        $params[':entidade'] = $entidade;
    } else {
        $placeholders = [];
        foreach ($entidades as $index => $nomeEntidade) {
            $placeholder = ':entidade_' . $index;
            $placeholders[] = $placeholder;
            $params[$placeholder] = $nomeEntidade;
        }
        $where = ['a.entidade IN (' . implode(', ', $placeholders) . ')'];
    }

    if ($usuarioId > 0) {
        $where[] = 'a.changed_by = :usuario_id';
        $params[':usuario_id'] = $usuarioId;
    }

    if ($registroId > 0) {
        $where[] = 'a.entidade_id = :registro_id';
        $params[':registro_id'] = $registroId;
    }

    if (in_array($operacao, ['INSERT', 'UPDATE', 'DELETE'], true)) {
        $mapa = ['INSERT' => 1, 'UPDATE' => 2, 'DELETE' => 3];
        $where[] = 'a.operacao_id = :operacao_id';
        $params[':operacao_id'] = $mapa[$operacao];
    }

    if ($dataInicial !== null) {
        $where[] = 'a.created_at >= :data_inicial';
        $params[':data_inicial'] = $dataInicial;
    }

    if ($dataFinal !== null) {
        $where[] = 'a.created_at <= :data_final';
        $params[':data_final'] = $dataFinal;
    }

    if ($busca !== '') {
        // PDO com EMULATE_PREPARES=false não permite reutilizar o mesmo
        // placeholder nomeado; cada ocorrência recebe um nome próprio.
        $likeSafe = '%' . str_replace(['%', '_'], ['\%', '\_'], $busca) . '%';
        $where[] = "(u.nome LIKE :busca_nome OR u.usuario LIKE :busca_login
            OR CAST(a.entidade_id AS CHAR) LIKE :busca_id
            OR CAST(a.dados_antes AS CHAR) LIKE :busca_antes
            OR CAST(a.dados_depois AS CHAR) LIKE :busca_depois)";
        $params[':busca_nome'] = $likeSafe;
        $params[':busca_login'] = $likeSafe;
        $params[':busca_id'] = $likeSafe;
        $params[':busca_antes'] = $likeSafe;
        $params[':busca_depois'] = $likeSafe;
    }

    $whereSql = implode(' AND ', $where);

    $countSql = "
        SELECT COUNT(*) as total
        FROM auditoria_eventos a
        LEFT JOIN usuarios u ON u.id = a.changed_by
        WHERE {$whereSql}
    ";
    $countResult = $db->query($countSql, $params);
    $total = 0;
    if ($countResult['status'] === 'success' && !empty($countResult['data'])) {
        $total = (int)($countResult['data'][0]->total ?? 0);
    }

    $sql = "
        SELECT
            a.id,
            a.entidade,
            a.entidade_id,
            a.operacao_id,
            a.dados_antes,
            a.dados_depois,
            a.origem,
            a.created_at,
            a.changed_by as usuario_id,
            u.nome as usuario_nome,
            u.usuario as usuario_login
        FROM auditoria_eventos a
        LEFT JOIN usuarios u ON u.id = a.changed_by
        WHERE {$whereSql}
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT :limit_auditoria OFFSET :offset_auditoria
    ";
    $params[':limit_auditoria'] = $perPage;
    $params[':offset_auditoria'] = $offset;
    $result = $db->query($sql, $params);

    $operacoes = [1 => 'INSERT', 2 => 'UPDATE', 3 => 'DELETE'];
    $rows = [];
    if ($result['status'] === 'success') {
        foreach ($result['data'] as $item) {
            $operacaoId = (int)$item->operacao_id;
            $entidadeItem = (string)$item->entidade;
            $entidadeId = (int)$item->entidade_id;

            $row = (array)$item;
            $row['operacao'] = $operacoes[$operacaoId] ?? 'OUTRO';
            $row['entidade_label'] = AuditoriaPainel::rotuloEntidade($entidadeItem);
            $row['registro'] = AuditoriaPainel::rotuloRegistro(
                $entidadeId,
                $item->dados_antes ?? null,
                $item->dados_depois ?? null
            );
            $row['resumo'] = AuditoriaPainel::resumo(
                $operacaoId,
                $item->dados_antes ?? null,
                $item->dados_depois ?? null
            );
            $rows[] = $row;
        }
    }

    ApiResponse::paginated($rows, $page, $perPage, $total);
} catch (Throwable $e) {
    error_log('[api_auditoria_painel] ' . $e->getMessage());
    ApiResponse::internalError('Erro ao carregar auditoria.');
}
