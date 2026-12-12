<?php

declare(strict_types=1);

/**
 * Migration: contagem automática do número da Ordem de Serviço.
 *
 * Formato: OS-AAAAMMDD-000001 (data de geração + sequência diária com 6
 * dígitos, compartilhada entre manutenção de câmeras e de alarmes).
 *
 * A tabela os_numero_sequencia guarda o último número por dia (data_os em
 * AAAAMMDD). A geração em ManutencaoService::gerarNumeroOs() faz upsert
 * atômico com LAST_INSERT_ID(), sem race entre requisições simultâneas e
 * sem reusar número de OS excluída.
 *
 * O INSERT...SELECT inicial semeia o contador a partir dos numero_os já
 * existentes no formato novo (nas duas tabelas de manutenção), para o
 * primeiro número gerado não colidir com um número digitado manualmente
 * antes desta migration.
 */

return [
    'up' => function (PDO $pdo): void {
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
    },
    'down' => function (PDO $pdo): void {
        $pdo->exec('DROP TABLE IF EXISTS os_numero_sequencia');
    },
];
