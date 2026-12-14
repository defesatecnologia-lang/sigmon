<?php
require_once __DIR__ . '/../inc/check_access.php';
requererAcesso('user');

$modulo = $_GET['modulo'] ?? 'cameras';

$isCamera = $modulo === 'cameras';

$header = $isCamera
    ? ['class' => 'bg-primary', 'icon' => 'fa-camera',     'title' => 'Controle de C&acirc;meras']
    : ['class' => 'bg-danger',  'icon' => 'fa-bell',       'title' => 'Controle de Alarmes'];

$usuarioSecretariaId = getUsuarioSecretariaId();
$nivelAcesso = resolveUserAccessLevel($_SESSION['usuario'] ?? null);
$escoparPorSecretaria = $usuarioSecretariaId !== null && $nivelAcesso === 'user';
$scope = '';
$params = [];

if ($escoparPorSecretaria) {
    $scope = $isCamera
        ? ' AND e.secretaria_id = :secretaria_id'
        : ' AND EXISTS (SELECT 1 FROM locais l_sec WHERE l_sec.alarme_conta = ca.conta AND l_sec.secretaria_id = :secretaria_id AND l_sec.deleted_at IS NULL)';
    $params[':secretaria_id'] = $usuarioSecretariaId;
}

$statValues = [];

if ($isCamera) {
    $result = db()->query("
        SELECT COALESCE(s.nome, 'SEM STATUS') AS status, COUNT(*) AS quantidade
        FROM equipamentos e
        LEFT JOIN status s ON s.id = e.status_id
        WHERE e.deleted_at IS NULL{$scope}
        GROUP BY s.id, s.nome
    ", $params);

    $statValues = [
        'totais' => 0,
        'ativas' => 0,
        'manutencao' => 0,
        'desativadas' => 0,
    ];
    foreach (($result['status'] === 'success' ? $result['data'] : []) as $row) {
        $quantidade = (int)($row->quantidade ?? 0);
        $status = strtoupper(trim((string)($row->status ?? '')));
        $statValues['totais'] += $quantidade;
        if ($status === 'FUNCIONANDO') {
            $statValues['ativas'] = $quantidade;
        } elseif ($status === 'MANUTENCAO') {
            $statValues['manutencao'] = $quantidade;
        } elseif ($status === 'DESATIVADA') {
            $statValues['desativadas'] = $quantidade;
        }
    }
} else {
    $result = db()->query("
        SELECT COALESCE(s.nome, 'SEM STATUS') AS status, COUNT(*) AS quantidade
        FROM central_alarmes ca
        LEFT JOIN status s ON s.id = ca.status_id
        WHERE ca.deleted_at IS NULL{$scope}
        GROUP BY s.id, s.nome
    ", $params);

    $statValues = [
        'funcionando' => 0,
        'parados' => 0,
        'resolvidos' => 0,
        'em_analise' => 0,
    ];
    foreach (($result['status'] === 'success' ? $result['data'] : []) as $row) {
        $quantidade = (int)($row->quantidade ?? 0);
        $status = strtoupper(trim((string)($row->status ?? '')));
        if ($status === 'ATIVO' || $status === 'FUNCIONANDO') {
            $statValues['funcionando'] += $quantidade;
        } elseif ($status === 'PARADO' || $status === 'PARADA') {
            // "Parados" = somente status PARADO/PARADA (nao somar
            // INATIVO/DESATIVADO/DESATIVADA, que sao outros estados).
            $statValues['parados'] += $quantidade;
        }
    }

    $manutencaoScope = $escoparPorSecretaria
        ? ' AND EXISTS (SELECT 1 FROM locais l_sec WHERE l_sec.alarme_conta = ca.conta AND l_sec.secretaria_id = :secretaria_id AND l_sec.deleted_at IS NULL)'
        : '';

    // "Resolvidos hoje" = OS finalizadas hoje: a data da execução
    // (data_execucao, gravada na finalização), nao a da abertura
    // (data_hora) — mesmo COALESCE do historico de manutencao.
    $result = db()->query("
        SELECT
            SUM(CASE WHEN m.os_status_id = 3 AND DATE(COALESCE(m.data_execucao, m.data_hora)) = CURDATE() THEN 1 ELSE 0 END) AS resolvidos,
            SUM(CASE WHEN m.os_status_id IN (1, 2) THEN 1 ELSE 0 END) AS em_analise
        FROM alarmes_manutencoes m
        JOIN central_alarmes ca ON ca.id = m.alarme_id
        WHERE ca.deleted_at IS NULL{$manutencaoScope}
    ", $params);

    if ($result['status'] === 'success' && !empty($result['data'])) {
        $statValues['resolvidos'] = (int)($result['data'][0]->resolvidos ?? 0);
        $statValues['em_analise'] = (int)($result['data'][0]->em_analise ?? 0);
    }
}

$stats = $isCamera ? [
    ['label' => 'C&acirc;meras Totais',            'class' => 'bg-primary', 'value' => $statValues['totais']],
    ['label' => 'Ativas',                          'class' => 'bg-success', 'value' => $statValues['ativas']],
    ['label' => 'Em Manuten&ccedil;&atilde;o',    'class' => 'bg-warning', 'value' => $statValues['manutencao']],
    ['label' => 'Desativadas',                     'class' => 'bg-secondary', 'value' => $statValues['desativadas']],
] : [
    ['label' => 'Funcionando',    'class' => 'bg-success', 'value' => $statValues['funcionando']],
    ['label' => 'Resolvidos Hoje', 'class' => 'bg-info', 'value' => $statValues['resolvidos']],
    ['label' => 'Parados',        'class' => 'bg-danger', 'value' => $statValues['parados']],
    ['label' => 'Manuten&ccedil;&atilde;o', 'class' => 'bg-warning', 'value' => $statValues['em_analise']],
];

$actions = $isCamera ? [
    ['icon' => 'fa-plus-circle',    'color' => 'text-primary',   'title' => 'Cadastro',        'desc' => 'Nova c&acirc;mera no sistema',                     'page' => 'cadastro_cameras',    'btn' => 'btn-primary',    'access' => 'supervisor'],
    ['icon' => 'fa-list',           'color' => 'text-success',   'title' => 'Listagem',        'desc' => 'Visualizar e gerenciar c&acirc;meras',               'page' => 'listar_cameras',      'btn' => 'btn-success',    'access' => 'user'],
    ['icon' => 'fa-pen-to-square',  'color' => 'text-warning',   'title' => 'Edi&ccedil;&atilde;o',  'desc' => 'Alterar dados das c&acirc;meras cadastradas',            'page' => 'editar_cameras',      'btn' => 'btn-warning text-dark', 'access' => 'supervisor'],
    ['icon' => 'fa-tools',          'color' => 'text-info',      'title' => 'Manuten&ccedil;&atilde;o', 'desc' => 'Registrar manuten&ccedil;&atilde;o e acompanhar hist&oacute;rico', 'page' => 'manutencao_cameras',  'btn' => 'btn-info text-white', 'access' => 'user'],
    ['icon' => 'fa-chart-bar',      'color' => 'text-secondary', 'title' => 'Relat&oacute;rios',   'desc' => 'Relat&oacute;rios e exporta&ccedil;&atilde;o',            'page' => 'relatorios_cameras',  'btn' => 'btn-secondary',  'access' => 'supervisor'],
    ['icon' => 'fa-clipboard-check','color' => 'text-dark',      'title' => 'Auditoria',       'desc' => 'Acompanhar altera&ccedil;&otilde;es no cadastro',          'page' => 'auditoria_cameras',   'btn' => 'btn-dark',       'access' => 'admin'],
] : [
    ['icon' => 'fa-plus-circle',    'color' => 'text-primary',   'title' => 'Cadastro',   'desc' => 'Novo alarme no sistema',         'page' => 'cadastro_alarmes',   'btn' => 'btn-primary',    'access' => 'supervisor'],
    ['icon' => 'fa-list',           'color' => 'text-success',   'title' => 'Listagem',   'desc' => 'Visualizar e gerenciar alarmes',  'page' => 'listar_alarmes',     'btn' => 'btn-success',    'access' => 'user'],
    ['icon' => 'fa-pen-to-square',  'color' => 'text-warning',   'title' => 'Edicao',     'desc' => 'Alterar dados dos alarmes cadastrados',  'page' => 'editar_alarmes',     'btn' => 'btn-warning text-dark', 'access' => 'supervisor'],
    ['icon' => 'fa-tools',          'color' => 'text-success',   'title' => 'Manutencao', 'desc' => 'Registrar manutencao e acompanhar historico', 'page' => 'manutencao_alarmes', 'btn' => 'btn-success',   'access' => 'user'],
    ['icon' => 'fa-chart-bar',      'color' => 'text-secondary', 'title' => 'Relat&oacute;rios',  'desc' => 'Relat&oacute;rios e exporta&ccedil;&atilde;o',   'page' => 'relatorios_alarmes', 'btn' => 'btn-secondary',  'access' => 'supervisor'],
    ['icon' => 'fa-clipboard-check','color' => 'text-dark',      'title' => 'Auditoria',  'desc' => 'Acompanhar altera&ccedil;&otilde;es no cadastro',    'page' => 'auditoria_alarmes',  'btn' => 'btn-dark',       'access' => 'admin'],
];
?>

<div class="container-fluid mt-4">
    <div class="row">
        <div class="col-12">
            <div class="card shadow">
                <div class="card-header <?= $header['class'] ?> text-white">
                    <h3 class="mb-0">
                        <i class="fas <?= $header['icon'] ?> me-2"></i><?= $header['title'] ?>
                    </h3>
                </div>
                <div class="card-body">
                    <div class="row mb-4">
                        <?php foreach ($stats as $s): ?>
                        <div class="col-md-3">
                            <div class="card <?= $s['class'] ?> text-white">
                                <div class="card-body text-center">
                                    <h1 class="mb-0"><?= (int)$s['value'] ?></h1>
                                    <p class="mb-0"><?= $s['label'] ?></p>
                                </div>
                            </div>
                        </div>
                        <?php endforeach; ?>
                    </div>

                    <div class="row">
                        <?php foreach ($actions as $a): ?>
                        <?php if (userHasAccess($a['access'])): ?>
                        <div class="col-md-3 mb-3">
                            <div class="card h-100">
                                <div class="card-body text-center">
                                    <i class="fas <?= $a['icon'] ?> fa-3x <?= $a['color'] ?> mb-3"></i>
                                    <h5><?= $a['title'] ?></h5>
                                    <p><?= $a['desc'] ?></p>
                                    <a href="?page=<?= $a['page'] ?>" class="btn <?= $a['btn'] ?>"><?= $a['title'] ?></a>
                                </div>
                            </div>
                        </div>
                        <?php endif; ?>
                        <?php endforeach; ?>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>
