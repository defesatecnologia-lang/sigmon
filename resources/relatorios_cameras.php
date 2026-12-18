<?php
use App\Services\LookupService;

require_once __DIR__ . '/../inc/check_access.php';
require_once __DIR__ . '/../config/database.php';

requererAcesso('supervisor');

try {
    // Locais NAO sao mais embutidos no HTML: o autocomplete busca sob
    // demanda em api_locais?q=... (ver relatorios.ts). Antes, esta pagina
    // fazia SELECT de todos os locais e serializava id+nome no atributo
    // data-locais a cada carregamento.
    $lookup = new LookupService();
    $statusList = $lookup->getStatusList();
    $regioesList = $lookup->getRegioesList();
    $tiposLocaisList = $lookup->getTableData('tipos_locais');
} catch (Exception $e) {
    error_log("Erro ao carregar dados para relatorio de cameras: " . $e->getMessage());
    $statusList = [];
    $regioesList = [];
    $tiposLocaisList = [];
}
?>

<?php vite_page_css('relatorios-cameras'); ?>

<div class="container-fluid mt-4 mb-4 relatorio-cameras-page">
    <div class="row mb-4 report-screen-heading">
        <div class="col-12 d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div>
                <h2 class="mb-1"><i class="fas fa-camera me-2"></i>Relat&oacute;rio de C&acirc;meras</h2>
                <p class="text-muted mb-0">Consulte e filtre as c&acirc;meras do sistema.</p>
            </div>
            <a href="?page=controle&amp;modulo=cameras" class="btn btn-outline-secondary">
                <i class="fas fa-arrow-left me-1"></i>Voltar
            </a>
        </div>
    </div>

    <div class="filtros-container mb-3">
        <h4 class="mb-4"><i class="fas fa-filter me-2"></i>Filtros</h4>

        <form id="formFiltros">
            <div class="row g-3 align-items-end">
                <div class="col-md-3">
                    <label for="pesquisa" class="form-label">Busca principal</label>
                    <input type="text" class="form-control" id="pesquisa" name="pesquisa" placeholder="IP do equipamento">
                </div>

                <div class="col-md-2">
                    <label for="status" class="form-label">Status</label>
                    <select class="form-select" id="status" name="status">
                        <option value="">Todos</option>
                        <?php foreach ($statusList as $status): ?>
                        <option value="<?= (int)$status->id ?>"><?= htmlspecialchars($status->nome, ENT_QUOTES, 'UTF-8') ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>

                <div class="col-md-2">
                    <label for="regiao" class="form-label">Região</label>
                    <select class="form-select" id="regiao" name="regiao">
                        <option value="">Todas</option>
                        <?php foreach ($regioesList as $regiao): ?>
                        <option value="<?= (int)$regiao->id ?>"><?= htmlspecialchars($regiao->nome, ENT_QUOTES, 'UTF-8') ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>

                <div class="col-md-2">
                    <label for="tipo_local_id" class="form-label">Tipo Local</label>
                    <select class="form-select" id="tipo_local_id" name="tipo_local_id">
                        <option value="">Todos</option>
                        <?php foreach ($tiposLocaisList as $tipoLocal): ?>
                        <option value="<?= (int)$tipoLocal->id ?>"><?= htmlspecialchars($tipoLocal->nome, ENT_QUOTES, 'UTF-8') ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>

                <div class="col-md-3 position-relative">
                    <label for="local" class="form-label">Local</label>
                    <input type="text" class="form-control" id="local" name="local"
                           placeholder="Digite o nome do local..." autocomplete="off">
                    <input type="hidden" id="local_id" name="local_id" value="">
                    <div id="localSuggestions" class="list-group position-absolute w-100 d-none local-suggestions"></div>
                </div>
            </div>

            <div class="row mt-4">
                <div class="col-12 d-flex flex-wrap gap-2">
                    <button type="submit" class="btn btn-primary">
                        <i class="fas fa-search me-1"></i>Buscar
                    </button>
                    <button type="button" id="btnLimpar" class="btn btn-secondary">
                        <i class="fas fa-broom me-1"></i>Limpar Filtros
                    </button>
                    <button type="button" id="btnGerarRelatorio" class="btn btn-primary">
                        <i class="fas fa-file-export me-1"></i>Gerar Relatório
                    </button>
                    <button type="button" id="btnExportar" class="btn btn-success">
                        <i class="fas fa-file-csv me-1"></i>Exportar CSV
                    </button>
                    <button type="button" id="btnImprimir" class="btn btn-outline-primary">
                        <i class="fas fa-print me-1"></i>Imprimir
                    </button>
                    <div class="btn-group">
                        <button type="button" id="btnColunas" class="btn btn-info dropdown-toggle" data-bs-toggle="dropdown" aria-expanded="false">
                            <i class="fas fa-columns me-1"></i>Colunas
                        </button>
                        <ul class="dropdown-menu dropdown-menu-end p-2 menu-colunas-dropdown" id="menuColunas">
                        </ul>
                    </div>
                    <a href="?page=action_logout" class="btn btn-outline-danger ms-auto">
                        <i class="fas fa-sign-out-alt me-1"></i>Sair
                    </a>
                </div>
            </div>
        </form>
    </div>

    <header class="report-print-header" aria-label="Cabeçalho do relatório">
        <img src="<?= htmlspecialchars(BASE_URL, ENT_QUOTES, 'UTF-8') ?>/images/tela_fundo-640.webp" alt="" width="44" height="52">
        <div>
            <div class="report-print-orgao">Guarda Municipal de Londrina</div>
            <h1>Relatório de Câmeras</h1>
            <p>Gerado em: <span id="reportGeneratedAt"></span> |
                Registros exibidos: <span id="reportVisibleCount">0</span> de <span id="reportTotalCount">0</span></p>
        </div>
    </header>

    <div class="total-registros" id="totalRegistros">
        <i class="fas fa-info-circle me-1"></i>Aguardando busca...
    </div>

    <div class="table-container">
        <div class="table-responsive" aria-live="polite" aria-busy="false">
            <table class="table table-hover" id="tabelaResultados">
                <thead>
                    <tr>
                        <th scope="col">ID</th>
                        <th scope="col">Descricao</th>
                        <th scope="col">IP</th>
                        <th scope="col">Porta</th>
                        <th scope="col">Patrimonio</th>
                        <th scope="col">Serie/MAC</th>
                        <th scope="col">Marca</th>
                        <th scope="col">Modelo</th>
                        <th scope="col">Tipo Camera</th>
                        <th scope="col">Regiao</th>
                        <th scope="col">Local</th>
                        <th scope="col">Secretaria</th>
                        <th scope="col">Status</th>
                        <th scope="col">Conta Alarme</th>
                        <th scope="col">Transmissao</th>
                        <th scope="col">Mosaico</th>
                        <th scope="col">Coordenadas</th>
                        <th scope="col">Tipo</th>
                        <th scope="col">Logradouro</th>
                        <th scope="col">Numero</th>
                        <th scope="col">Bairro</th>
                        <th scope="col">Cidade</th>
                        <th scope="col">UF</th>
                        <th scope="col">CEP</th>
                        <th scope="col">Data Instalacao</th>
                        <th scope="col">Criado em</th>
                        <th scope="col">Observacao</th>
                    </tr>
                </thead>
                <tbody id="corpoTabela">
                    <tr>
                        <td colspan="27" class="text-center text-muted py-5">
                            <i class="fas fa-search fa-2x mb-3"></i><br>
                            Use os filtros acima para buscar cameras
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <nav id="paginacao" class="is-hidden">
            <ul class="pagination justify-content-center"></ul>
        </nav>
    </div>
</div>

<div class="loading-overlay is-hidden" id="loadingOverlay">
    <div class="spinner-border text-primary" role="status" aria-hidden="true"></div>
    <div class="mt-3">Carregando dados...</div>
</div>

<?php vite_page_js('relatorios-cameras'); ?>
