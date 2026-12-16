<?php

declare(strict_types=1);

/**
 * Migration DESTRUTIVA: remove `equipamentos.procedimento_id`.
 *
 * O estado da camera passa a ser descrito apenas por `status_id`
 * (cadastro/edicao nao coletam mais Procedimento). A tabela
 * `procedimentos` e PRESERVADA: continua usada pelas OS de
 * manutencao (`equipamentos_manutencoes.procedimento_id` e
 * `alarmes_manutencoes.procedimento_id`).
 *
 * Efeitos colaterais tratados aqui:
 * - Triggers de auditoria de `equipamentos` (ai/au/bd) que gravavam
 *   `procedimento_id` no JSON sao recriadas sem o campo.
 * - View `vw_equipamentos_analitico` (e `vw_equipamentos_completo`,
 *   que depende dela) sao recriadas sem a coluna/join de procedimento.
 * - FK `fk_equip_procedimento` e indice `idx_equip_procedimento` removidos.
 *
 * ATENCAO: os valores de `procedimento_id` sao PERDIDOS. O `down`
 * recria a coluna/FK/indice/triggers/views, mas os dados voltam NULL.
 *
 * Idempotente: em instalacoes novas (dump ja sem a coluna) o `up`
 * nao faz nada.
 */

$columnExists = function (PDO $pdo): bool {
    $stmt = $pdo->prepare(
        "SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'equipamentos'
           AND column_name = 'procedimento_id' LIMIT 1"
    );
    $stmt->execute();
    return $stmt->fetchColumn() !== false;
};

$dropAuditTriggers = function (PDO $pdo): void {
    $pdo->exec('DROP TRIGGER IF EXISTS trg_equipamentos_ai');
    $pdo->exec('DROP TRIGGER IF EXISTS trg_equipamentos_au');
    $pdo->exec('DROP TRIGGER IF EXISTS trg_equipamentos_bd');
};

// NOTA: as views sao trocadas com CREATE OR REPLACE (nunca DROP VIEW):
// as views originais tem DEFINER=root (criadas no init do MySQL) e um
// DROP VIEW pelo usuario da aplicacao falha com erro 1227 (SYSTEM_USER),
// enquanto o REPLACE funciona com o privilegio padrao.

$createAuditTriggers = function (PDO $pdo, bool $comProcedimento): void {
    $procNew = $comProcedimento ? "'procedimento_id', NEW.procedimento_id," : '';
    $procOld = $comProcedimento ? "'procedimento_id', OLD.procedimento_id," : '';

    $pdo->exec("
        CREATE TRIGGER trg_equipamentos_ai
        AFTER INSERT ON equipamentos
        FOR EACH ROW
        BEGIN
            INSERT INTO auditoria_buffer (
                entidade, entidade_id, operacao_id, dados_antes, dados_depois, changed_by, origem
            ) VALUES (
                'equipamentos', NEW.id, 1, NULL,
                JSON_OBJECT(
                    'id', NEW.id,
                    'codigo_publico', NEW.codigo_publico,
                    'tipo_equipamento_id', NEW.tipo_equipamento_id,
                    'tipo_camera_id', NEW.tipo_camera_id,
                    'status_id', NEW.status_id,
                    {$procNew}
                    'regiao_id', NEW.regiao_id,
                    'local_id', NEW.local_id,
                    'secretaria_id', NEW.secretaria_id,
                    'marca_id', NEW.marca_id,
                    'modelo_id', NEW.modelo_id,
                    'patrimonio', NEW.patrimonio,
                    'numero_serie', NEW.numero_serie,
                    'ip', NEW.ip,
                    'porta', NEW.porta,
                    'transmissao_id', NEW.transmissao_id,
                    'origem_link_id', NEW.origem_link_id,
                    'data_instalacao', NEW.data_instalacao,
                    'observacao', NEW.observacao
                ),
                @app_user_id, @app_origem
            );

            INSERT INTO equipamentos_status_historico (equipamento_id, status_id, observacao, changed_by)
            VALUES (NEW.id, NEW.status_id, 'Cadastro inicial', @app_user_id);
        END
    ");

    $pdo->exec("
        CREATE TRIGGER trg_equipamentos_au
        AFTER UPDATE ON equipamentos
        FOR EACH ROW
        BEGIN
            INSERT INTO auditoria_buffer (
                entidade, entidade_id, operacao_id, dados_antes, dados_depois, changed_by, origem
            ) VALUES (
                'equipamentos', NEW.id, 2,
                JSON_OBJECT(
                    'status_id', OLD.status_id,
                    'tipo_camera_id', OLD.tipo_camera_id,
                    {$procOld}
                    'regiao_id', OLD.regiao_id,
                    'local_id', OLD.local_id,
                    'secretaria_id', OLD.secretaria_id,
                    'marca_id', OLD.marca_id,
                    'modelo_id', OLD.modelo_id,
                    'patrimonio', OLD.patrimonio,
                    'numero_serie', OLD.numero_serie,
                    'ip', OLD.ip,
                    'porta', OLD.porta,
                    'transmissao_id', OLD.transmissao_id,
                    'origem_link_id', OLD.origem_link_id,
                    'data_instalacao', OLD.data_instalacao,
                    'observacao', OLD.observacao
                ),
                JSON_OBJECT(
                    'status_id', NEW.status_id,
                    'tipo_camera_id', NEW.tipo_camera_id,
                    {$procNew}
                    'regiao_id', NEW.regiao_id,
                    'local_id', NEW.local_id,
                    'secretaria_id', NEW.secretaria_id,
                    'marca_id', NEW.marca_id,
                    'modelo_id', NEW.modelo_id,
                    'patrimonio', NEW.patrimonio,
                    'numero_serie', NEW.numero_serie,
                    'ip', NEW.ip,
                    'porta', NEW.porta,
                    'transmissao_id', NEW.transmissao_id,
                    'origem_link_id', NEW.origem_link_id,
                    'data_instalacao', NEW.data_instalacao,
                    'observacao', NEW.observacao
                ),
                @app_user_id, @app_origem
            );

            IF NOT (NEW.status_id <=> OLD.status_id) THEN
                INSERT INTO equipamentos_status_historico (equipamento_id, status_id, observacao, changed_by)
                VALUES (NEW.id, NEW.status_id, 'Alteracao de status', @app_user_id);
            END IF;
        END
    ");

    $pdo->exec("
        CREATE TRIGGER trg_equipamentos_bd
        BEFORE DELETE ON equipamentos
        FOR EACH ROW
        BEGIN
            INSERT INTO auditoria_buffer (
                entidade, entidade_id, operacao_id, dados_antes, dados_depois, changed_by, origem
            ) VALUES (
                'equipamentos', OLD.id, 3,
                JSON_OBJECT(
                    'id', OLD.id,
                    'codigo_publico', OLD.codigo_publico,
                    'tipo_equipamento_id', OLD.tipo_equipamento_id,
                    'tipo_camera_id', OLD.tipo_camera_id,
                    'status_id', OLD.status_id,
                    {$procOld}
                    'regiao_id', OLD.regiao_id,
                    'local_id', OLD.local_id,
                    'secretaria_id', OLD.secretaria_id,
                    'marca_id', OLD.marca_id,
                    'modelo_id', OLD.modelo_id,
                    'patrimonio', OLD.patrimonio,
                    'numero_serie', OLD.numero_serie,
                    'ip', OLD.ip,
                    'porta', OLD.porta,
                    'transmissao_id', OLD.transmissao_id,
                    'origem_link_id', OLD.origem_link_id,
                    'data_instalacao', OLD.data_instalacao,
                    'observacao', OLD.observacao
                ),
                NULL,
                @app_user_id, @app_origem
            );
        END
    ");
};

$createAnaliticoViews = function (PDO $pdo, bool $comProcedimento): void {
    $colunaProcedimento = $comProcedimento ? '    p.nome AS procedimento,' : '';
    $joinProcedimento = $comProcedimento ? 'LEFT JOIN procedimentos p ON p.id = e.procedimento_id' : '';

    $pdo->exec("
        CREATE OR REPLACE VIEW vw_equipamentos_analitico AS
        SELECT
            e.id,
            e.codigo_publico,
            te.nome AS tipo_equipamento,
            s.nome AS status,
            {$colunaProcedimento}
            r.nome AS regiao,
            sec.nome AS secretaria,
            sec.sigla AS secretaria_sigla,
            ts.nome AS secretaria_tipo,
            l.nome AS local,
            tl.nome AS tipo_local,
            ce.descricao AS classificacao_endereco,
            m.nome AS marca,
            cm.nome AS modelo,
            e.ip,
            e.porta,
            el.url_acesso,
            e.patrimonio,
            e.numero_serie,
            tr.tipo AS tipo_transmissao,
            ol.nome AS origem_link,
            e.data_instalacao,
            e.created_at,
            e.updated_at
        FROM equipamentos e
        LEFT JOIN tipos_equipamento te ON te.id = e.tipo_equipamento_id
        LEFT JOIN status s ON s.id = e.status_id
        {$joinProcedimento}
        LEFT JOIN regioes r ON r.id = e.regiao_id
        LEFT JOIN secretarias sec ON sec.id = e.secretaria_id
        LEFT JOIN tipos_secretaria ts ON ts.id = sec.tipo_id
        LEFT JOIN locais l ON l.id = e.local_id
        LEFT JOIN tipos_locais tl ON tl.id = l.tipo_local_id
        LEFT JOIN classificacao_enderecos ce ON ce.id = l.classificacao_endereco_id
        LEFT JOIN marcas m ON m.id = e.marca_id
        LEFT JOIN catalogo_modelos cm ON cm.id = e.modelo_id
        LEFT JOIN equipamentos_lpr el ON el.equipamento_id = e.id
        LEFT JOIN transmissoes tr ON tr.id = e.transmissao_id
        LEFT JOIN origem_link ol ON ol.id = e.origem_link_id
        WHERE e.deleted_at IS NULL
    ");

    $pdo->exec("
        CREATE OR REPLACE VIEW vw_equipamentos_completo AS
        SELECT
            v.*,
            ec.mosaico,
            ec.coordenadas,
            ec.numero_ruas,
            el.sentido_via,
            el.faixa_monitorada,
            el.leitura_noturna,
            ed.canais,
            ed.armazenamento_tb,
            et.altura_metros
        FROM vw_equipamentos_analitico v
        LEFT JOIN equipamentos_camera ec ON ec.equipamento_id = v.id
        LEFT JOIN equipamentos_lpr el ON el.equipamento_id = v.id
        LEFT JOIN equipamentos_dvr ed ON ed.equipamento_id = v.id
        LEFT JOIN equipamentos_totem et ON et.equipamento_id = v.id
    ");
};

return [
    'up' => function (PDO $pdo) use ($columnExists, $dropAuditTriggers, $createAuditTriggers, $createAnaliticoViews): void {
        if (!$columnExists($pdo)) {
            return;
        }

        // Triggers/views referenciam a coluna: remove/substitui antes do DROP COLUMN.
        $dropAuditTriggers($pdo);
        $createAnaliticoViews($pdo, false);

        $fkStmt = $pdo->prepare(
            "SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
             WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'equipamentos'
               AND CONSTRAINT_NAME = 'fk_equip_procedimento' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
             LIMIT 1"
        );
        $fkStmt->execute();
        if ($fkStmt->fetchColumn() !== false) {
            $pdo->exec('ALTER TABLE equipamentos DROP FOREIGN KEY fk_equip_procedimento');
        }

        $idxStmt = $pdo->prepare(
            "SELECT 1 FROM information_schema.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'equipamentos'
               AND INDEX_NAME = 'idx_equip_procedimento' LIMIT 1"
        );
        $idxStmt->execute();
        if ($idxStmt->fetchColumn() !== false) {
            $pdo->exec('ALTER TABLE equipamentos DROP INDEX idx_equip_procedimento');
        }

        $pdo->exec('ALTER TABLE equipamentos DROP COLUMN procedimento_id');

        $createAuditTriggers($pdo, false);
    },
    'down' => function (PDO $pdo) use ($columnExists, $dropAuditTriggers, $createAuditTriggers, $createAnaliticoViews): void {
        if ($columnExists($pdo)) {
            return;
        }

        $dropAuditTriggers($pdo);

        $pdo->exec('ALTER TABLE equipamentos ADD COLUMN procedimento_id INT NULL AFTER status_id');
        $pdo->exec('ALTER TABLE equipamentos ADD CONSTRAINT fk_equip_procedimento FOREIGN KEY (procedimento_id) REFERENCES procedimentos(id) ON DELETE SET NULL');
        $pdo->exec('CREATE INDEX idx_equip_procedimento ON equipamentos(procedimento_id)');

        $createAuditTriggers($pdo, true);
        $createAnaliticoViews($pdo, true);
    },
];
