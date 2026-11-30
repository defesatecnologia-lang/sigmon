<?php
use App\Auditoria\AuditoriaPainel;

requererAcesso('admin');

$entidadesAuditoria = AuditoriaPainel::entidades();
?>

<?php vite_page_css('auditoria-painel'); ?>

<div class="container-fluid mt-4 mb-4 auditoria-page">
    <div class="row mb-3">
        <div class="col-12">
            <div class="mb-3 d-flex flex-wrap gap-2">
                <a href="?page=administracao" class="btn btn-outline-secondary">
                    <i class="fas fa-arrow-left me-1"></i>Voltar ao Painel
                </a>
                <a href="?page=auditoria_cameras" class="btn btn-outline-dark">
                    <i class="fas fa-camera me-1"></i>Auditoria de Câmeras
                </a>
                <a href="?page=auditoria_alarmes" class="btn btn-outline-danger">
                    <i class="fas fa-bell me-1"></i>Auditoria de Alarmes
                </a>
            </div>
            <h2 class="mb-1"><i class="fas fa-clipboard-list me-2"></i>Auditoria do Painel</h2>
            <p class="text-muted mb-0">Alterações em usuários, locais, secretarias e demais tabelas do painel de administração.</p>
        </div>
    </div>

    <div class="card-box mb-3">
        <form id="formAuditoria" class="row g-3">
            <div class="col-md-2">
                <label for="data_inicial" class="form-label">Data inicial</label>
                <input type="date" id="data_inicial" name="data_inicial" class="form-control">
            </div>
            <div class="col-md-2">
                <label for="data_final" class="form-label">Data final</label>
                <input type="date" id="data_final" name="data_final" class="form-control">
            </div>
            <div class="col-md-2">
                <label for="operacao" class="form-label">Ação</label>
                <select id="operacao" name="operacao" class="form-select">
                    <option value="">Todas</option>
                    <option value="INSERT">Cadastro</option>
                    <option value="UPDATE">Edição</option>
                    <option value="DELETE">Exclusão</option>
                </select>
            </div>
            <div class="col-md-3">
                <label for="entidade" class="form-label">Item do painel</label>
                <select id="entidade" name="entidade" class="form-select">
                    <option value="">Todos</option>
                    <?php foreach ($entidadesAuditoria as $chave => $rotulo): ?>
                    <option value="<?= htmlspecialchars($chave, ENT_QUOTES, 'UTF-8') ?>"><?= htmlspecialchars($rotulo, ENT_QUOTES, 'UTF-8') ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div class="col-md-3">
                <label for="busca" class="form-label">Busca</label>
                <input type="text" id="busca" name="busca" class="form-control" placeholder="Nome, login, ID...">
            </div>
            <div class="col-md-2">
                <label for="usuario_id" class="form-label">ID do usuário</label>
                <input type="number" id="usuario_id" name="usuario_id" class="form-control" min="1" placeholder="Ex: 12">
            </div>
            <div class="col-md-2">
                <label for="registro_id" class="form-label">ID do registro</label>
                <input type="number" id="registro_id" name="registro_id" class="form-control" min="1" placeholder="Ex: 7">
            </div>
            <div class="col-12 d-flex gap-2">
                <button type="submit" class="btn btn-primary">
                    <i class="fas fa-search me-1"></i>Buscar
                </button>
                <button type="button" id="btnLimparAuditoria" class="btn btn-secondary">
                    <i class="fas fa-broom me-1"></i>Limpar
                </button>
            </div>
        </form>
    </div>

    <div class="card-box">
        <div class="d-flex justify-content-between align-items-center mb-3">
            <h5 class="mb-0">Registros</h5>
            <small class="text-muted" id="totalAuditoria">Aguardando busca...</small>
        </div>
        <div class="table-responsive">
            <table class="table table-hover align-middle">
                <thead>
                    <tr>
                        <th>Data/Hora</th>
                        <th>Item</th>
                        <th>Registro</th>
                        <th>Usuário</th>
                        <th>Ação</th>
                        <th>Origem</th>
                        <th>Resumo</th>
                    </tr>
                </thead>
                <tbody id="auditoriaTabelaCorpo">
                    <tr>
                        <td colspan="7" class="text-center text-muted py-4">Use os filtros para consultar a auditoria.</td>
                    </tr>
                </tbody>
            </table>
        </div>
        <nav class="mt-3">
            <ul class="pagination justify-content-center mb-0" id="auditoriaPaginacao"></ul>
        </nav>
    </div>
</div>

<?php vite_page_js('auditoria-painel'); ?>
