<?php

declare(strict_types=1);

/**
 * Migration: sequência do número da OS passa a ser contínua (não zera por dia).
 *
 * Antes (2026_12_12_130000) o contador era diário: OS-20261212-000042 num
 * dia e OS-20261213-000001 no seguinte. Agora só a data (prefixo) muda na
 * virada de dia e a sequência continua de onde parou:
 * OS-20261212-000042 -> OS-20261213-000043.
 *
 * Substitui a tabela os_numero_sequencia (contador por data) por
 * os_numero_contador (linha única id=1). O valor inicial é o maior número
 * já gerado/usado: máximo do contador antigo e o maior sufixo encontrado
 * nos numero_os existentes das duas tabelas de manutenção — nenhum número
 * é reutilizado na transição.
 */

return [
    'up' => function (PDO $pdo): void {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS os_numero_contador (
                id INT NOT NULL PRIMARY KEY COMMENT 'Sempre 1 (linha única do contador)',
                ultimo_numero INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Último número de OS gerado',
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
              COMMENT='Contador contínuo do número de OS (OS-AAAAMMDD-000001, sequência não zera por dia)'
        ");

        // Semente: maior valor entre o contador antigo (diário) e os
        // sufixos já presentes em numero_os nas duas tabelas.
        $antigo = $pdo->query(
            "SELECT COUNT(*) FROM information_schema.tables
             WHERE table_schema = DATABASE() AND table_name = 'os_numero_sequencia'"
        )->fetchColumn();

        $maxAntigo = $antigo > 0
            ? 'COALESCE((SELECT MAX(ultimo_numero) FROM os_numero_sequencia), 0)'
            : '0';

        $pdo->exec("
            INSERT INTO os_numero_contador (id, ultimo_numero)
            SELECT 1, GREATEST(
                {$maxAntigo},
                COALESCE((
                    SELECT MAX(CAST(SUBSTRING(numero_os, 13) AS UNSIGNED))
                    FROM (
                        SELECT numero_os FROM equipamentos_manutencoes
                        WHERE numero_os REGEXP '^OS-[0-9]{8}-[0-9]+$'
                        UNION ALL
                        SELECT numero_os FROM alarmes_manutencoes
                        WHERE numero_os REGEXP '^OS-[0-9]{8}-[0-9]+$'
                    ) AS existentes
                ), 0)
            )
            ON DUPLICATE KEY UPDATE
                ultimo_numero = GREATEST(ultimo_numero, VALUES(ultimo_numero))
        ");

        $pdo->exec('DROP TABLE IF EXISTS os_numero_sequencia');
    },
    'down' => function (PDO $pdo): void {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS os_numero_sequencia (
                data_os CHAR(8) NOT NULL COMMENT 'Data da sequência (AAAAMMDD)',
                ultimo_numero INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Último número gerado na data',
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (data_os)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
              COMMENT='Contador diário do número de OS (OS-AAAAMMDD-000001)'
        ");

        $pdo->exec("
            INSERT INTO os_numero_sequencia (data_os, ultimo_numero)
            SELECT SUBSTRING(numero_os, 4, 8) AS data_os,
                   MAX(CAST(SUBSTRING(numero_os, 13) AS UNSIGNED)) AS ultimo_numero
            FROM (
                SELECT numero_os FROM equipamentos_manutencoes
                WHERE numero_os REGEXP '^OS-[0-9]{8}-[0-9]+$'
                UNION ALL
                SELECT numero_os FROM alarmes_manutencoes
                WHERE numero_os REGEXP '^OS-[0-9]{8}-[0-9]+$'
            ) AS existentes
            GROUP BY SUBSTRING(numero_os, 4, 8)
            ON DUPLICATE KEY UPDATE
                ultimo_numero = GREATEST(ultimo_numero, VALUES(ultimo_numero))
        ");

        $pdo->exec('DROP TABLE IF EXISTS os_numero_contador');
    },
];
