<?php

use App\Api\ApiResponse;
use App\Exception\ServiceException;
use App\Services\LookupService;

try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $lookup = new LookupService();
        $modelos = $lookup->getModelosAlarmes();

        ApiResponse::success(['modelos' => $modelos]);
    }

    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        requireApiAuth('supervisor');

        $lookup = new LookupService();
        $payload = [];
        $raw = file_get_contents('php://input');
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                $payload = $decoded;
            }
        }

        $nome = trim((string)($payload['nome'] ?? ''));
        if ($nome === '') {
            ApiResponse::validationError(['nome' => ['Informe o nome do modelo.']]);
        }

        $modelo = $lookup->criarModeloAlarme($nome);

        ApiResponse::created($modelo, $modelo['id']);
    }

    ApiResponse::error('BAD_REQUEST', 'Metodo nao permitido');
} catch (ServiceException $e) {
    ApiResponse::error($e->getErrorCode(), $e->getMessage());
} catch (Throwable $e) {
    error_log('[api_modelos_alarmes] ' . $e->getMessage());
    ApiResponse::internalError('Erro ao processar modelos de alarmes.');
}
