<?php
use App\Services\LocaisService;

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../inc/check_access.php';
requererAcesso('supervisor');

$db = db();
$locaisService = new LocaisService($db);

$erroExclusao = $_SESSION['erro_excluir_local'] ?? '';
unset($_SESSION['erro_excluir_local']);

$id_local = filter_input(INPUT_GET, 'id', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
if (!$id_local) {
    $_SESSION['erro'] = 'ID do local inválido.';
    header('Location: index.php?page=listar_locais');
    exit;
}

$local = $locaisService->getById($id_local);
if (!$local) {
    $_SESSION['erro'] = 'Local não encontrado ou já excluído.';
    header('Location: index.php?page=listar_locais');
    exit;
}

requererEscopoLocal($id_local);

$h = static fn($valor): string => htmlspecialchars((string)($valor ?? ''), ENT_QUOTES, 'UTF-8');
$endereco = array_filter([
    trim((string)($local->logradouro ?? '')),
    trim((string)($local->numero ?? '')),
    trim((string)($local->bairro ?? '')),
    trim((string)($local->cidade ?? '')),
    trim((string)($local->uf ?? '')),
], static fn($parte): bool => $parte !== '');
?>
<div class="container mt-4">
    <div class="row justify-content-center">
        <div class="col-lg-8">
            <div class="card shadow-sm">
                <div class="card-header bg-danger text-white d-flex justify-content-between align-items-center">
                    <h4 class="mb-0"><i class="fas fa-trash-alt me-2"></i>Excluir Local</h4>
                    <a href="?page=listar_locais" class="btn btn-outline-light btn-sm">
                        <i class="fas fa-arrow-left me-1"></i>Voltar
                    </a>
                </div>
                <div class="card-body">
                    <?php if ($erroExclusao): ?>
                        <div class="alert alert-danger alert-dismissible fade show" role="alert">
                            <i class="fas fa-exclamation-triangle me-2"></i>
                            <?= $h($erroExclusao) ?>
                            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
                        </div>
                    <?php endif; ?>

                    <div class="alert alert-warning" role="alert">
                        <i class="fas fa-exclamation-triangle me-2"></i>
                        <strong>Confirmação necessária.</strong> Informe sua senha para excluir este local.
                        A operação é registrada na auditoria com o seu usuário, IP e data/hora.
                    </div>

                    <dl class="row mb-4">
                        <dt class="col-sm-3">Nome</dt>
                        <dd class="col-sm-9"><?= $h($local->nome) ?></dd>
                        <?php if (!empty($local->tipo_local_nome)): ?>
                            <dt class="col-sm-3">Tipo</dt>
                            <dd class="col-sm-9"><?= $h($local->tipo_local_nome) ?></dd>
                        <?php endif; ?>
                        <?php if ($endereco): ?>
                            <dt class="col-sm-3">Endereço</dt>
                            <dd class="col-sm-9"><?= $h(implode(', ', $endereco)) ?></dd>
                        <?php endif; ?>
                    </dl>

                    <form method="post" action="?page=action_excluir_locais" novalidate>
                        <input type="hidden" name="csrf_token" value="<?= $h(getCsrfToken()) ?>">
                        <input type="hidden" name="id" value="<?= (int)$id_local ?>">

                        <div class="mb-3">
                            <label for="senha_confirmacao" class="form-label">Senha do usuário</label>
                            <input type="password" class="form-control" id="senha_confirmacao"
                                name="senha_confirmacao" autocomplete="current-password" required>
                            <div class="form-text">Digite a senha da conta logada para confirmar a exclusão.</div>
                        </div>

                        <div class="d-flex flex-wrap gap-2">
                            <button type="submit" name="submit" class="btn btn-danger">
                                <i class="fas fa-trash-alt me-1"></i>Confirmar exclusão
                            </button>
                            <a href="?page=listar_locais" class="btn btn-secondary">
                                <i class="fas fa-times me-1"></i>Cancelar
                            </a>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    </div>
</div>
