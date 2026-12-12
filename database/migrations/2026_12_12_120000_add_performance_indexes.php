<?php

declare(strict_types=1);

/**
 * Migration: índices de performance (análise de lentidão 2026-12-12).
 *
 * - equipamentos(deleted_at, data_instalacao): o relatório de câmeras
 *   filtra deleted_at IS NULL e ordena por data_instalacao DESC; sem o
 *   composto o otimizador usava idx_equip_deleted_status + filesort.
 * - equipamentos_manutencoes(data_hora) / alarmes_manutencoes(data_hora):
 *   últimas manutenções do dashboard (ORDER BY data_hora DESC LIMIT 5)
 *   passam a varrer o índice de trás para frente em vez de filesort.
 */

return [
    'up' => function (PDO $pdo): void {
        $pdo->exec('ALTER TABLE equipamentos ADD INDEX idx_equip_deleted_data_instalacao (deleted_at, data_instalacao)');
        $pdo->exec('ALTER TABLE equipamentos_manutencoes ADD INDEX idx_eq_manut_data_hora (data_hora)');
        $pdo->exec('ALTER TABLE alarmes_manutencoes ADD INDEX idx_alarm_manut_data_hora (data_hora)');
    },
    'down' => function (PDO $pdo): void {
        $pdo->exec('ALTER TABLE equipamentos DROP INDEX idx_equip_deleted_data_instalacao');
        $pdo->exec('ALTER TABLE equipamentos_manutencoes DROP INDEX idx_eq_manut_data_hora');
        $pdo->exec('ALTER TABLE alarmes_manutencoes DROP INDEX idx_alarm_manut_data_hora');
    },
];
