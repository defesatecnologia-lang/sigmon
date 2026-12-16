<?php

use App\Api\ApiResponse;

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        ApiResponse::error('BAD_REQUEST', 'Apenas GET é permitido');
    }

    $db = db();

    $q = trim($_GET['q'] ?? '');
    $tipoLocalId = filter_input(INPUT_GET, 'tipo_local_id', FILTER_VALIDATE_INT);
    $limit = filter_input(INPUT_GET, 'limit', FILTER_VALIDATE_INT, ['options' => ['default' => 20, 'min_range' => 1, 'max_range' => 100]]);

    $secretariaId = getUsuarioSecretariaId();
    $nivel = resolveUserAccessLevel($_SESSION['usuario'] ?? null);

    // Soft delete: locais excluidos em "Locais Cadastrados" (deleted_at preenchido)
    // nao podem ser oferecidos no autocomplete de alarmes/cameras.
    $where = ['1=1', 'l.deleted_at IS NULL'];
    $params = [];

    if ($q !== '') {
        $where[] = 'l.nome LIKE ?';
        $params[] = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
    }

    if ($tipoLocalId) {
        $where[] = 'l.tipo_local_id = ?';
        $params[] = $tipoLocalId;
    }

    // Mesmo criterio de escopo do dashboard/relatorios: apenas nivel
    // 'user' e restrito a propria secretaria; admin/supervisor veem
    // todos (supervisor tem acesso global — ver verificarEscopoEquipamento).
    if ($nivel === 'user' && $secretariaId !== null) {
        $where[] = 'l.secretaria_id = ?';
        $params[] = $secretariaId;
    }

    $sql = "SELECT l.id, l.nome, l.logradouro, l.bairro, l.cidade, l.uf, l.cep, l.numero,
                   l.descricao_posicao, l.regiao_id, l.secretaria_id, l.latitude, l.longitude,
                   l.tipo_local_id, l.tem_alarme, l.alarme_conta, l.horario_funcionamento,
                   ce.descricao AS tipo_logradouro_nome,
                   r.nome AS regiao_nome, sec.nome AS secretaria_nome,
                   tl.nome AS tipo_local_nome
            FROM locais l
            LEFT JOIN classificacao_enderecos ce ON ce.id = l.classificacao_endereco_id
            LEFT JOIN regioes r ON r.id = l.regiao_id
            LEFT JOIN secretarias sec ON sec.id = l.secretaria_id
            LEFT JOIN tipos_locais tl ON tl.id = l.tipo_local_id
            WHERE " . implode(' AND ', $where) . "
            ORDER BY l.nome ASC
            LIMIT ?";
    $fetchLimit = $limit * 3;
    $params[] = $fetchLimit;
    $result = $db->query($sql, $params);

    if ($result['status'] === 'success') {
        $rows = $result['data'] ?? [];
        if ($q !== '' && count($rows) > 0) {
            $qUpper = strtoupper($q);
            usort($rows, function ($a, $b) use ($qUpper) {
                $aNome = strtoupper($a->nome ?? '');
                $bNome = strtoupper($b->nome ?? '');
                $aScore = ($aNome === $qUpper) ? 0 : (str_starts_with($aNome, $qUpper) ? 1 : 2);
                $bScore = ($bNome === $qUpper) ? 0 : (str_starts_with($bNome, $qUpper) ? 1 : 2);
                return $aScore <=> $bScore;
            });
            $rows = array_slice($rows, 0, $limit);
        }

        ApiResponse::success([
            'data' => $rows,
            'count' => count($rows),
        ]);
    }

    ApiResponse::internalError('Erro ao buscar locais.');
} catch (Throwable $e) {
    error_log('[api_locais] ' . $e->getMessage());
    ApiResponse::internalError('Erro ao buscar locais.');
}
