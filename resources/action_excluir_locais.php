<?php
use App\Services\LocaisService;

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../inc/security.php';
require_once __DIR__ . '/../inc/check_access.php';

requererAcesso('supervisor');

if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !isset($_POST['submit'])) {
    header('Location: index.php?page=listar_locais');
    exit;
}

$id_local = filter_input(INPUT_POST, 'id', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
if (!$id_local) {
    $_SESSION['erro'] = 'ID do local inválido.';
    header('Location: index.php?page=listar_locais');
    exit;
}

$voltarConfirmacao = 'Location: index.php?page=excluir_locais&id=' . (int)$id_local;

if (!validateCsrfToken($_POST['csrf_token'] ?? null)) {
    $_SESSION['erro_excluir_local'] = 'Token CSRF inválido. Abra a página de exclusão novamente.';
    header($voltarConfirmacao);
    exit;
}

requererEscopoLocal($id_local);

// Evita tentativas de adivinhar a senha do usuario logado usando este fluxo.
$now = time();
$rateKey = 'rate_limit_excluir_local';
if (!isset($_SESSION[$rateKey]) || $now - $_SESSION[$rateKey]['start'] > 900) {
    $_SESSION[$rateKey] = ['count' => 1, 'start' => $now];
} else {
    $_SESSION[$rateKey]['count']++;
    if ($_SESSION[$rateKey]['count'] > 5) {
        $_SESSION['erro_excluir_local'] = 'Muitas tentativas. Aguarde 15 minutos para tentar novamente.';
        header($voltarConfirmacao);
        exit;
    }
}

$senhaConfirmacao = (string)($_POST['senha_confirmacao'] ?? '');
if ($senhaConfirmacao === '') {
    $_SESSION['erro_excluir_local'] = 'Informe sua senha para confirmar a exclusão.';
    header($voltarConfirmacao);
    exit;
}

$db = db();
$usuarioId = currentUserId();
$userResult = $db->query('SELECT senha FROM usuarios WHERE id = :id', [':id' => $usuarioId]);
$storedHash = '';
if ($userResult['status'] === 'success' && !empty($userResult['data'])) {
    $storedHash = (string)($userResult['data'][0]->senha ?? '');
}

if (!verifyPassword($senhaConfirmacao, $storedHash)) {
    $_SESSION['erro_excluir_local'] = 'Senha incorreta. O local não foi excluído.';
    header($voltarConfirmacao);
    exit;
}

$locaisService = new LocaisService($db);
$local = $locaisService->getById($id_local);
if (!$local) {
    $_SESSION['erro'] = 'Local não encontrado ou já excluído.';
    header('Location: index.php?page=listar_locais');
    exit;
}

// Snapshot usado na auditoria. Nunca registrar a senha informada.
$antes = (array)$local;
$antes['_auditoria'] = [
    'acao' => 'EXCLUSAO_COM_CONFIRMACAO_DE_SENHA',
    'confirmado_por' => $usuarioId,
    'ip' => resolveClientIp(),
    'user_agent' => mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255),
];

try {
    $db->beginTransaction();

    // Faz o trigger de UPDATE do soft delete registrar o usuario correto.
    enableAuditTriggers($db, 'web');

    if (!$locaisService->softDelete($id_local)) {
        $db->rollBack();
        $_SESSION['erro'] = 'Erro ao excluir o local.';
        header('Location: index.php?page=listar_locais');
        exit;
    }

    // O soft delete gera um UPDATE; registra explicitamente a exclusao.
    auditEvent($db, 'locais', $id_local, 'DELETE', $antes, null, 'web');

    $db->commit();
    unset($_SESSION[$rateKey]);
    $_SESSION['sucesso'] = 'Local excluído com sucesso. A operação foi registrada na auditoria.';
} catch (Throwable $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[action_excluir_locais] Falha ao excluir local ' . $id_local . ': ' . $e->getMessage());
    $_SESSION['erro'] = 'Erro ao excluir o local. Tente novamente.';
}

header('Location: index.php?page=listar_locais');
exit;
