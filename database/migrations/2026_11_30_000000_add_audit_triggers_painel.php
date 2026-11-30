<?php

declare(strict_types=1);

/**
 * Migration: triggers de auditoria para as tabelas lookup do painel.
 *
 * `secretarias`, `usuarios` e `locais` já possuíam triggers. As demais tabelas
 * editáveis em `?page=admin_tabelas` (regiões, tipos, marcas e status) não
 * tinham cobertura. Sem esses triggers, alterações no painel não apareciam na
 * auditoria.
 *
 * Os triggers gravam em `auditoria_buffer`, que é descarregado para
 * `auditoria_eventos` pelo event scheduler. O usuário/origem vêm de
 * `@app_user_id`/`@app_origem`, definidos por `enableAuditTriggers()`.
 */

$tables = [
    'regioes',
    'tipos_locais',
    'tipos_equipamento',
    'tipos_secretaria',
    'marcas',
    'status',
];

return [
    'up' => function (PDO $pdo) use ($tables): void {
        $existsStmt = $pdo->prepare(
            "SELECT 1 FROM information_schema.tables
             WHERE table_schema = DATABASE() AND table_name = ?
             LIMIT 1"
        );

        foreach ($tables as $table) {
            $existsStmt->execute([$table]);
            if ($existsStmt->fetchColumn() === false) {
                continue;
            }

            $pdo->exec("DROP TRIGGER IF EXISTS trg_{$table}_ai");
            $pdo->exec("
                CREATE TRIGGER trg_{$table}_ai
                AFTER INSERT ON {$table}
                FOR EACH ROW
                BEGIN
                    INSERT INTO auditoria_buffer (entidade, entidade_id, operacao_id, dados_antes, dados_depois, changed_by, origem)
                    VALUES ('{$table}', NEW.id, 1, NULL,
                        JSON_OBJECT('id', NEW.id, 'nome', NEW.nome),
                        @app_user_id, @app_origem);
                END
            ");

            $pdo->exec("DROP TRIGGER IF EXISTS trg_{$table}_au");
            $pdo->exec("
                CREATE TRIGGER trg_{$table}_au
                AFTER UPDATE ON {$table}
                FOR EACH ROW
                BEGIN
                    INSERT INTO auditoria_buffer (entidade, entidade_id, operacao_id, dados_antes, dados_depois, changed_by, origem)
                    VALUES ('{$table}', NEW.id, 2,
                        JSON_OBJECT('id', OLD.id, 'nome', OLD.nome),
                        JSON_OBJECT('id', NEW.id, 'nome', NEW.nome),
                        @app_user_id, @app_origem);
                END
            ");

            $pdo->exec("DROP TRIGGER IF EXISTS trg_{$table}_bd");
            $pdo->exec("
                CREATE TRIGGER trg_{$table}_bd
                BEFORE DELETE ON {$table}
                FOR EACH ROW
                BEGIN
                    INSERT INTO auditoria_buffer (entidade, entidade_id, operacao_id, dados_antes, dados_depois, changed_by, origem)
                    VALUES ('{$table}', OLD.id, 3,
                        JSON_OBJECT('id', OLD.id, 'nome', OLD.nome),
                        NULL, @app_user_id, @app_origem);
                END
            ");
        }
    },
    'down' => function (PDO $pdo) use ($tables): void {
        foreach ($tables as $table) {
            $pdo->exec("DROP TRIGGER IF EXISTS trg_{$table}_ai");
            $pdo->exec("DROP TRIGGER IF EXISTS trg_{$table}_au");
            $pdo->exec("DROP TRIGGER IF EXISTS trg_{$table}_bd");
        }
    },
];
