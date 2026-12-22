<?php

use App\Api\ApiResponse;
use App\Api\RequestValidator;

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        ApiResponse::error('BAD_REQUEST', 'Apenas GET é permitido');
    }

    $validator = new RequestValidator($_GET);
    $validator->validate([
        'id' => 'numeric|min:0',
        'busca' => 'string|max:100',
        // Filtros separados (tela de OS de cameras): um campo para IP e outro
        // para nome do local, no mesmo padrao de api_alarmes (nome/conta).
        'ip' => 'string|max:45',
        'nome' => 'string|max:100',
        'excluir_manutencao' => 'string|max:5',
        'page_num' => 'numeric|min:1',
        'per_page' => 'numeric|min:1|max:200',
        'status' => 'string|max:50',
        'modelo_id' => 'numeric|min:1',
        'local_id' => 'numeric|min:1',
    ]);

    if ($validator->fails()) {
        ApiResponse::validationError($validator->errors());
    }

    $id = max(0, (int)($_GET['id'] ?? 0));
    $busca = trim((string)($_GET['busca'] ?? ''));
    $filtroIp = trim((string)($_GET['ip'] ?? ''));
    $filtroNome = trim((string)($_GET['nome'] ?? ''));

    $status = trim($_GET['status'] ?? '');
    $modeloId = (int)($_GET['modelo_id'] ?? 0);
    $localId = (int)($_GET['local_id'] ?? 0);
    $excluirManutencao = !empty($_GET['excluir_manutencao']);
    $page = max(1, (int)($_GET['page_num'] ?? 1));
    $perPage = (int)($_GET['per_page'] ?? 50);
    if ($perPage < 1) {
        $perPage = 50;
    }
    if ($perPage > 200) {
        $perPage = 200;
    }
    $offset = ($page - 1) * $perPage;

    $db = db();

    $whereParts = ['e.tipo_equipamento_id = :tipo_equipamento_id', 'e.deleted_at IS NULL'];
    $params = [':tipo_equipamento_id' => 1];

    $usuarioSecretariaId = getUsuarioSecretariaId();
    if ($usuarioSecretariaId !== null && resolveUserAccessLevel($_SESSION['usuario'] ?? null) === 'user') {
        $whereParts[] = 'e.secretaria_id = :secretaria_id';
        $params[':secretaria_id'] = $usuarioSecretariaId;
    }

    if ($id > 0) {
        $whereParts[] = 'e.id = :id';
        $params[':id'] = $id;
    }

    if ($busca !== '') {
        $likeSafe = str_replace(['%', '_'], ['\%', '\_'], $busca);
        $buscaParam = '%' . $likeSafe . '%';

        $buscaParts = [];
        $isIp = filter_var($busca, FILTER_VALIDATE_IP);

        if ($isIp) {
            if (filter_var($busca, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                $buscaParts[] = 'INET_ATON(e.ip) = INET_ATON(:busca_ip)';
                $params[':busca_ip'] = $busca;
            } else {
                $buscaParts[] = 'e.ip = :busca_ip';
                $params[':busca_ip'] = $busca;
            }
        } else {
            $buscaParts[] = '(e.ip LIKE :busca_ip_like OR e.numero_serie LIKE :busca_serie)';
            $params[':busca_ip_like'] = $buscaParam;
            $params[':busca_serie'] = $buscaParam;
        }

        if (strlen($busca) >= 3) {
            $buscaParts[] = 'MATCH(l.nome, l.logradouro, l.bairro) AGAINST(:busca_fulltext IN BOOLEAN MODE)';
            $params[':busca_fulltext'] = $busca . '*';

            $buscaParts[] = 'MATCH(cm.nome) AGAINST(:busca_modelo IN BOOLEAN MODE)';
            $params[':busca_modelo'] = $busca . '*';

            $buscaParts[] = 'MATCH(sec.nome) AGAINST(:busca_secretaria IN BOOLEAN MODE)';
            $params[':busca_secretaria'] = $busca . '*';
        } else {
            $buscaParts[] = '(l.nome LIKE :busca_local OR cm.nome LIKE :busca_cm OR sec.nome LIKE :busca_sec OR CAST(e.id AS CHAR) LIKE :busca_id)';
            $params[':busca_local'] = $buscaParam;
            $params[':busca_cm'] = $buscaParam;
            $params[':busca_sec'] = $buscaParam;
            $params[':busca_id'] = $buscaParam;
        }

        $whereParts[] = '(' . implode(' OR ', $buscaParts) . ')';
    }

    if ($status !== '') {
        // A tela de listagem envia o ID selecionado no <option>; a API
        // também mantém suporte ao nome do status para clientes existentes.
        if (ctype_digit($status)) {
            $whereParts[] = 'e.status_id = :status_id';
            $params[':status_id'] = (int)$status;
        } else {
            $whereParts[] = 's.nome = :status';
            $params[':status'] = strtoupper($status);
        }
    }

    // IP: match exato quando o valor e um IP valido; prefixo (LIKE) quando o
    // usuario ainda esta digitando ("10.0.").
    if ($filtroIp !== '') {
        $ipLikeSafe = str_replace(['%', '_'], ['\%', '\_'], $filtroIp);
        if (filter_var($filtroIp, FILTER_VALIDATE_IP)) {
            if (filter_var($filtroIp, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                $whereParts[] = 'INET_ATON(e.ip) = INET_ATON(:filtro_ip)';
            } else {
                $whereParts[] = 'e.ip = :filtro_ip';
            }
            $params[':filtro_ip'] = $filtroIp;
        } else {
            $whereParts[] = 'e.ip LIKE :filtro_ip_like';
            $params[':filtro_ip_like'] = '%' . $ipLikeSafe . '%';
        }
    }

    // Nome do local (ou modelo/secretaria) — busca parcial.
    if ($filtroNome !== '') {
        $nomeLikeSafe = str_replace(['%', '_'], ['\%', '\_'], $filtroNome);
        $whereParts[] = '(l.nome LIKE :filtro_nome OR cm.nome LIKE :filtro_nome OR sec.nome LIKE :filtro_nome)';
        $params[':filtro_nome'] = '%' . $nomeLikeSafe . '%';
    }

    if ($modeloId > 0) {
        $whereParts[] = 'e.modelo_id = :modelo_id';
        $params[':modelo_id'] = $modeloId;
    }

    if ($localId > 0) {
        $whereParts[] = 'e.local_id = :local_id';
        $params[':local_id'] = $localId;
    }

    $cacheKeyParts = [
        'cameras',
        (string)($usuarioSecretariaId ?? 0),
        resolveUserAccessLevel($_SESSION['usuario'] ?? null),
        $id, $busca, $filtroIp, $filtroNome, $status, $modeloId, $localId,
        $excluirManutencao ? '1' : '0',
        $page, $perPage,
    ];
    $camerasCacheKey = 'cameras:' . md5(implode('|', $cacheKeyParts));

    if (function_exists('apcu_fetch') && empty($_GET['nocache'])) {
        $cached = apcu_fetch($camerasCacheKey);
        if (is_array($cached) && isset($cached['data'])) {
            ApiResponse::paginated($cached['data'], $cached['page'], $cached['per_page'], $cached['total']);
        }
    }

    $whereSql = 'WHERE ' . implode(' AND ', $whereParts);

    $baseFrom = "
        FROM equipamentos e
        LEFT JOIN status s ON e.status_id = s.id
        LEFT JOIN locais l ON e.local_id = l.id
        LEFT JOIN secretarias sec ON e.secretaria_id = sec.id
        LEFT JOIN catalogo_modelos cm ON e.modelo_id = cm.id
        LEFT JOIN origem_link ol ON e.origem_link_id = ol.id
        LEFT JOIN equipamentos_camera ec ON ec.equipamento_id = e.id
        LEFT JOIN equipamentos_lpr elpr ON elpr.equipamento_id = e.id
        LEFT JOIN equipamentos_dvr edvr ON edvr.equipamento_id = e.id
        LEFT JOIN equipamentos_totem etot ON etot.equipamento_id = e.id
        LEFT JOIN classificacao_enderecos ce ON l.classificacao_endereco_id = ce.id
        LEFT JOIN tipo_cameras tc ON e.tipo_camera_id = tc.id
        LEFT JOIN regioes rg ON e.regiao_id = rg.id
        LEFT JOIN (
            SELECT equipamento_id, MIN(os_status_id) AS manutencao_status
            FROM equipamentos_manutencoes
            WHERE os_status_id IN (1, 2)
            GROUP BY equipamento_id
        ) em ON em.equipamento_id = e.id
        {$whereSql}
    ";

    // A contagem precisa dos mesmos joins referenciados no WHERE (busca por nome
    // de local/modelo/secretaria usa l/cm/sec). Sem eles a contagem quebrava
    // com "Unknown column" e a busca por nome nao retornava nada. Todos os
    // tres joins sao N:1 a partir de equipamentos (nao multiplicam linhas).
    $countBaseFrom = "
        FROM equipamentos e
        LEFT JOIN status s ON e.status_id = s.id
        LEFT JOIN locais l ON e.local_id = l.id
        LEFT JOIN secretarias sec ON e.secretaria_id = sec.id
        LEFT JOIN catalogo_modelos cm ON e.modelo_id = cm.id
        {$whereSql}
    ";

    $countSql = "SELECT COUNT(*) AS total {$countBaseFrom}";
    $countResult = $db->query($countSql, $params);
    if (!$countResult || $countResult['status'] !== 'success') {
        ApiResponse::internalError('Erro ao contar câmeras.');
    }
    $total = !empty($countResult['data']) ? (int)($countResult['data'][0]->total ?? 0) : 0;

    $sql = "SELECT
                e.id,
                COALESCE(l.nome, CONCAT('EQUIPAMENTO ', e.id)) AS descricao,
                CASE WHEN em.manutencao_status IS NOT NULL THEN 1 ELSE 0 END AS em_manutencao,
                e.ip,
                e.numero_serie,
                e.numero_serie AS serie_mac,
                e.data_instalacao,
                e.observacao,
                e.local_id,
                e.secretaria_id,
                e.status_id,
                e.modelo_id,
                e.marca_id,
                e.tipo_equipamento_id AS tipo_id,
                e.tipo_camera_id,
                tc.nome AS tipo_camera_nome,
                e.transmissao_id,
                e.origem_link_id,
                e.patrimonio,
                e.regiao_id,
                rg.nome AS regiao_nome,
                ec.mosaico,
                ec.coordenadas,
                ec.numero_ruas,
                ol.inscricao,
                s.nome AS status_nome,
                l.nome AS local_nome,
                l.logradouro AS local_logradouro,
                l.bairro AS local_bairro,
                l.cidade AS local_cidade,
                l.uf AS local_uf,
                l.cep AS local_cep,
                l.numero AS local_numero,
                l.descricao_posicao,
                ce.descricao AS tipo_logradouro,
                l.tem_alarme,
                l.alarme_conta,
                sec.nome AS secretaria_nome,
                cm.nome AS modelo_nome,
                elpr.sentido_via AS lpr_sentido_via,
                elpr.faixa_monitorada AS lpr_faixa_monitorada,
                elpr.url_acesso AS lpr_url_acesso,
                elpr.leitura_noturna AS lpr_leitura_noturna,
                edvr.modelo AS dvr_modelo,
                edvr.canais AS dvr_canais,
                edvr.armazenamento_tb AS dvr_armazenamento_tb,
                etot.quantidade_cameras AS totem_quantidade_cameras,
                etot.tem_facial AS totem_tem_facial,
                etot.tem_lpr AS totem_tem_lpr
            {$baseFrom}
            ORDER BY e.id DESC
            LIMIT :limit_val OFFSET :offset_val";

    $params[':limit_val'] = $perPage;
    $params[':offset_val'] = $offset;

    $result = $db->query($sql, $params);
    if (!$result || $result['status'] !== 'success') {
        ApiResponse::internalError('Erro ao buscar câmeras.');
    }

    $data = $result['data'] ?? [];

    if (function_exists('apcu_store') && empty($_GET['nocache'])) {
        apcu_store($camerasCacheKey, [
            'data' => $data,
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
        ], 30);
    }

    ApiResponse::paginated($data, $page, $perPage, $total);
} catch (Throwable $e) {
    error_log('[api_cameras] ' . $e->getMessage());
    ApiResponse::internalError();
}
