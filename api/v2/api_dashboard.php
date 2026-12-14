<?php

use App\Api\ApiResponse;

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        ApiResponse::error('BAD_REQUEST', 'Apenas GET é permitido');
    }

    $currentUser = $_SESSION['usuario'];

    // A chave de cache precisa refletir o escopo REAL da consulta:
    // apenas nivel 'user' e restrito a secretaria; admin/supervisor veem
    // o global. Antes a chave era dashboard:{secretaria_id do usuario},
    // entao um admin com secretaria_id=X populava a mesma chave lida por
    // um usuario 'user' da secretaria X (payload global p/ usuario restrito).
    $usuarioSecretariaId = getUsuarioSecretariaId();
    $escoparPorSecretaria = $usuarioSecretariaId !== null && resolveUserAccessLevel($_SESSION['usuario'] ?? null) === 'user';
    $dashboardCacheKey = $escoparPorSecretaria
        ? "dashboard:sec:{$usuarioSecretariaId}"
        : 'dashboard:global';

    if (function_exists('apcu_fetch')) {
        $cached = apcu_fetch($dashboardCacheKey);
        if (is_array($cached)) {
            ApiResponse::success($cached);
        }
    }

    $db = db();
    $equipScope = '';
    $equipScopeDerived = '';
    $alarmScope = '';
    $equipParams = [];
    $alarmParams = [];
    if ($escoparPorSecretaria) {
        $equipScope = ' AND e.secretaria_id = :secretaria_id_equip';
        // Placeholder distinto p/ o subquery derivado (prepare nativo nao
        // aceita o mesmo named parameter 2x na mesma query).
        $equipScopeDerived = ' AND e2.secretaria_id = :secretaria_id_equip_derived';
        $equipParams[':secretaria_id_equip'] = $usuarioSecretariaId;
        $alarmScope = ' AND EXISTS (SELECT 1 FROM locais l_sec WHERE l_sec.alarme_conta = ca.conta AND l_sec.secretaria_id = :secretaria_id_alarm AND l_sec.deleted_at IS NULL)';
        $alarmParams[':secretaria_id_alarm'] = $usuarioSecretariaId;
    }

    $stats = [
        'total' => 0,
        'ativas' => 0,
        'manutencao' => 0,
        'desativadas' => 0,
        'atrasada' => 0,
        'uptime' => 0,
        'alarmes_total' => 0,
        'alarmes_manutencao' => 0,
        'alarmes_atrasadas' => 0,
        'alarmes_funcionando' => 0,
        'alarmes_parados' => 0,
        'alarmes_resolvidos_hoje' => 0,
        'alarmes_em_analise' => 0,
    ];

    // 1 varredura em equipamentos para status + tipo + tipo_camera
    // (antes eram 3 GROUP BYs separados, cada um varrendo a tabela).
    // As tabelas de lookup sao pequenas; o PHP agrega por dimensao.
    $result = $db->query("
        SELECT
            COALESCE(s.nome, 'SEM STATUS') as status,
            COALESCE(te.nome, 'SEM TIPO') as tipo,
            COALESCE(tc.nome, 'SEM TIPO') as tipo_camera,
            COUNT(*) as quantidade
        FROM equipamentos e
        LEFT JOIN status s ON e.status_id = s.id
        LEFT JOIN tipos_equipamento te ON e.tipo_equipamento_id = te.id
        LEFT JOIN tipo_cameras tc ON e.tipo_camera_id = tc.id
        WHERE e.deleted_at IS NULL$equipScope
        GROUP BY s.id, s.nome, te.id, te.nome, tc.id, tc.nome
    ", $equipParams);
    $equipGroupRows = $result['status'] === 'success' ? $result['data'] : [];

    $statusMap = [];
    $tiposMap = [];
    $cameraTipoMap = [];
    foreach ($equipGroupRows as $row) {
        $qtd = (int)($row->quantidade ?? 0);
        $statusMap[$row->status] = ($statusMap[$row->status] ?? 0) + $qtd;
        $tiposMap[$row->tipo] = ($tiposMap[$row->tipo] ?? 0) + $qtd;
        $cameraTipoMap[$row->tipo_camera] = ($cameraTipoMap[$row->tipo_camera] ?? 0) + $qtd;
        $stats['total'] += $qtd;
    }
    foreach ($statusMap as $nome => $qtd) {
        if ($nome === 'FUNCIONANDO') {
            $stats['ativas'] = $qtd;
        }
        if ($nome === 'MANUTENCAO') {
            $stats['manutencao'] = $qtd;
        }
        if ($nome === 'DESATIVADA') {
            $stats['desativadas'] = $qtd;
        }
    }
    $toCountRows = function (array $map, string $key): array {
        $rows = [];
        foreach ($map as $label => $qtd) {
            $rows[] = (object)[$key => $label, 'quantidade' => $qtd];
        }
        usort($rows, fn($a, $b) => $b->quantidade <=> $a->quantidade);
        return $rows;
    };
    $statusData = $toCountRows($statusMap, 'status');
    $tipos = $toCountRows($tiposMap, 'tipo');
    $cameraTipoData = $toCountRows($cameraTipoMap, 'tipo');

    $result = $db->query("
        SELECT COUNT(DISTINCT m.equipamento_id) as atrasada
        FROM equipamentos_manutencoes m
        JOIN equipamentos e ON m.equipamento_id = e.id
        WHERE e.deleted_at IS NULL$equipScope
          AND m.data_hora < DATE_SUB(NOW(), INTERVAL 7 DAY)
          AND e.status_id = (SELECT id FROM status WHERE nome = 'MANUTENCAO' LIMIT 1)
    ", $equipParams);
    $stats['atrasada'] = $result['status'] === 'success' ? (int)($result['data'][0]->atrasada ?? 0) : 0;

    $stats['uptime'] = $stats['total'] > 0 ? (int)round(($stats['ativas'] / $stats['total']) * 100) : 0;

    $result = $db->query("
        SELECT
            COALESCE(s.nome, 'SEM STATUS') as status,
            COUNT(*) as quantidade
        FROM central_alarmes ca
        LEFT JOIN status s ON ca.status_id = s.id
        WHERE ca.deleted_at IS NULL$alarmScope
        GROUP BY ca.status_id, s.nome
        ORDER BY quantidade DESC
    ", $alarmParams);
    $alarmStatusData = $result['status'] === 'success' ? $result['data'] : [];
    foreach ($alarmStatusData as $row) {
        $nome = $row->status ?? '';
        $qtd = (int)($row->quantidade ?? 0);
        $stats['alarmes_total'] += $qtd;
        $resolvedNome = strtoupper(trim(($nome === 'SEM STATUS') ? 'ATIVO' : $nome));
        if ($resolvedNome === 'ATIVO' || $resolvedNome === 'FUNCIONANDO') {
            $stats['alarmes_manutencao'] += $qtd;
            $stats['alarmes_funcionando'] += $qtd;
        } elseif (in_array($resolvedNome, ['PARADO', 'PARADA'], true)) {
            // "Parados" = somente status PARADO/PARADA, mesma regra do
            // card em resources/controle.php.
            $stats['alarmes_parados'] += $qtd;
        }
    }

    // 1 varredura em alarmes_manutencoes para os 3 indicadores
    // (antes: COUNT DISTINCT atrasadas + SUM resolvidos/em_analise).
    // "Resolvidos hoje" usa data_execucao (gravada na finalizacao),
    // nao data_hora (abertura) — mesmo COALESCE do historico.
    $result = $db->query("
        SELECT
            COUNT(DISTINCT CASE
                WHEN am.os_status_id IN (1, 2)
                 AND am.data_hora < DATE_SUB(NOW(), INTERVAL 7 DAY)
                THEN am.alarme_id END) AS atrasadas,
            SUM(CASE WHEN am.os_status_id = 3 AND DATE(COALESCE(am.data_execucao, am.data_hora)) = CURDATE() THEN 1 ELSE 0 END) AS resolvidos,
            SUM(CASE WHEN am.os_status_id IN (1, 2) THEN 1 ELSE 0 END) AS em_analise
        FROM alarmes_manutencoes am
        JOIN central_alarmes ca ON am.alarme_id = ca.id
        WHERE ca.deleted_at IS NULL$alarmScope
    ", $alarmParams);
    if ($result['status'] === 'success' && !empty($result['data'])) {
        $stats['alarmes_atrasadas'] = (int)($result['data'][0]->atrasadas ?? 0);
        $stats['alarmes_resolvidos_hoje'] = (int)($result['data'][0]->resolvidos ?? 0);
        $stats['alarmes_em_analise'] = (int)($result['data'][0]->em_analise ?? 0);
    }

    // Ultimas manutencoes: cameras E alarmes na mesma lista (antes so lia
    // equipamentos_manutencoes e nenhuma OS de alarme aparecia no widget).
    // Duas consultas (LIMIT 5 cada) mescladas aqui — UNION entre as tabelas
    // quebra com "Illegal mix of collations" nas colunas de texto. O front
    // usa camera_nome para os dois (alarme: local da central) e serie_mac
    // = conta do alarme; tipo/os_status_id identificam origem e situacao.
    $result = $db->query("
        SELECT
            COALESCE(l.nome, CONCAT('EQUIPAMENTO ', e.id)) as camera_nome,
            e.numero_serie as serie_mac,
            COALESCE(NULLIF(m.descricao, ''), m.problemas) as descricao,
            m.data_hora,
            sec.nome as tecnico_responsavel,
            s.nome as status,
            'camera' AS tipo,
            m.equipamento_id AS equipamento_id,
            m.os_status_id AS os_status_id
        FROM equipamentos_manutencoes m
        JOIN equipamentos e ON m.equipamento_id = e.id
        LEFT JOIN secretarias sec ON m.secretaria_id = sec.id
        LEFT JOIN status s ON e.status_id = s.id
        LEFT JOIN locais l ON e.local_id = l.id
        WHERE e.deleted_at IS NULL$equipScope
        ORDER BY m.data_hora DESC
        LIMIT 5
    ", $equipParams);
    $manutencoesCamera = $result['status'] === 'success' ? $result['data'] : [];

    $result = $db->query("
        SELECT
            COALESCE(ca.local, CONCAT('ALARME ', ca.id)) as camera_nome,
            CAST(ca.conta AS CHAR) as serie_mac,
            COALESCE(NULLIF(am.descricao, ''), am.problemas) as descricao,
            am.data_hora,
            u.nome as tecnico_responsavel,
            COALESCE(sa.nome, ca.status) as status,
            'alarme' AS tipo,
            ca.id AS equipamento_id,
            am.os_status_id AS os_status_id
        FROM alarmes_manutencoes am
        JOIN central_alarmes ca ON ca.id = am.alarme_id
        LEFT JOIN usuarios u ON u.id = COALESCE(am.executado_por, am.created_by)
        LEFT JOIN status sa ON ca.status_id = sa.id
        WHERE ca.deleted_at IS NULL$alarmScope
        ORDER BY am.data_hora DESC
        LIMIT 5
    ", $alarmParams);
    $manutencoesAlarme = $result['status'] === 'success' ? $result['data'] : [];

    $manutencoes = array_merge($manutencoesCamera, $manutencoesAlarme);
    usort($manutencoes, fn($a, $b) => strcmp((string)($b->data_hora ?? ''), (string)($a->data_hora ?? '')));
    $manutencoes = array_slice($manutencoes, 0, 5);

    $result = $db->query("
        SELECT
            e.id,
            COALESCE(l.nome, CONCAT('EQUIPAMENTO ', e.id)) as nome,
            e.numero_serie as numero_serie,
            l.nome as localizacao,
            s.nome as status,
            DATEDIFF(NOW(), m.data_hora) as dias_atraso,
            m.data_hora as ultima_manutencao
        FROM equipamentos e
        JOIN status s ON e.status_id = s.id
        LEFT JOIN locais l ON e.local_id = l.id
        LEFT JOIN (
            -- Restrito aos equipamentos em MANUTENCAO (antes o derivado
            -- agrupava TODAS as manutencoes do sistema: full scan + GROUP BY)
            SELECT m.equipamento_id, MAX(m.data_hora) as data_hora
            FROM equipamentos_manutencoes m
            JOIN equipamentos e2 ON e2.id = m.equipamento_id
            WHERE m.os_status_id IN (1, 2)
              AND e2.deleted_at IS NULL$equipScopeDerived
              AND e2.status_id = (SELECT id FROM status WHERE nome = 'MANUTENCAO' LIMIT 1)
            GROUP BY m.equipamento_id
        ) m ON m.equipamento_id = e.id
        WHERE e.deleted_at IS NULL$equipScope
          AND s.nome = 'MANUTENCAO'
          AND (m.data_hora IS NULL OR m.data_hora < DATE_SUB(NOW(), INTERVAL 7 DAY))
        ORDER BY m.data_hora ASC
        LIMIT 5
    ", $escoparPorSecretaria
        ? array_merge($equipParams, [':secretaria_id_equip_derived' => $usuarioSecretariaId])
        : $equipParams);
    $problemas = $result['status'] === 'success' ? $result['data'] : [];

    $responsePayload = [
        'stats' => $stats,
        'tipos' => $tipos,
        'manutencoes' => $manutencoes,
        'problemas' => $problemas,
        'status_data' => $statusData,
        'alarm_status_data' => $alarmStatusData,
        'camera_tipo_data' => $cameraTipoData,
        'user_info' => [
            'nome' => $currentUser->nome ?? $currentUser->usuario ?? 'Usuário',
            'nivel_acesso' => $currentUser->nivel_acesso ?? 'user'
        ],
    ];

    if (function_exists('apcu_store')) {
        // 300s (antes 60s): o polling de 30s do cliente agora reusa o
        // cache na maioria das requisicoes, mesmo com APCu por processo.
        apcu_store($dashboardCacheKey, $responsePayload, 300);
    }

    ApiResponse::success($responsePayload);
} catch (Throwable $e) {
    error_log('[api_dashboard] ' . $e->getMessage());
    ApiResponse::internalError('Erro ao carregar dashboard.');
}
