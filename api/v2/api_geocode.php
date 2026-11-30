<?php

use App\Api\ApiResponse;

const GEOCODE_HTTP_TIMEOUT = 10;
const GEOCODE_CONNECT_TIMEOUT = 3;
const GEOCODE_CACHE_TTL = 2592000;      // 30 dias
const GEOCODE_NEGATIVE_TTL = 3600;      // 1 hora para enderecos nao encontrados

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        ApiResponse::error('BAD_REQUEST', 'Apenas GET é permitido');
    }

    $query = trim((string)($_GET['q'] ?? ''));
    if ($query === '') {
        ApiResponse::error('BAD_REQUEST', 'Endereço não informado.');
    }

    function geocodeNormalize(string $value): string
    {
        $value = html_entity_decode($value, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $value = function_exists('mb_strtolower')
            ? mb_strtolower($value, 'UTF-8')
            : strtolower($value);
        // Remove acentos/pontuacao para aumentar o hit rate do cache.
        // Normalizer (intl) resolve acentos pre-compostos; o fallback cobre
        // ambientes sem a extensao intl instalada.
        if (class_exists('Normalizer')) {
            $decomposed = \Normalizer::normalize($value, \Normalizer::FORM_D);
            if (is_string($decomposed)) {
                $value = $decomposed;
            }
        } else {
            $value = strtr($value, [
                'á' => 'a', 'à' => 'a', 'ã' => 'a', 'â' => 'a', 'ä' => 'a',
                'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
                'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i',
                'ó' => 'o', 'ò' => 'o', 'õ' => 'o', 'ô' => 'o', 'ö' => 'o',
                'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
                'ç' => 'c', 'ñ' => 'n', 'ý' => 'y', 'ÿ' => 'y',
                'Á' => 'a', 'À' => 'a', 'Ã' => 'a', 'Â' => 'a', 'Ä' => 'a',
                'É' => 'e', 'È' => 'e', 'Ê' => 'e', 'Ë' => 'e',
                'Í' => 'i', 'Ì' => 'i', 'Î' => 'i', 'Ï' => 'i',
                'Ó' => 'o', 'Ò' => 'o', 'Õ' => 'o', 'Ô' => 'o', 'Ö' => 'o',
                'Ú' => 'u', 'Ù' => 'u', 'Û' => 'u', 'Ü' => 'u',
                'Ç' => 'c', 'Ñ' => 'n', 'Ý' => 'y',
            ]);
        }
        $value = preg_replace('/[\p{M}]+/u', '', $value) ?? $value;
        $value = preg_replace('/[^a-z0-9]+/u', ' ', $value) ?? $value;
        return trim((string)preg_replace('/\s+/', ' ', $value));
    }

    function geocodeCurlHandle(string $url)
    {
        $ch = curl_init($url);
        if ($ch === false) {
            return false;
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => GEOCODE_HTTP_TIMEOUT,
            CURLOPT_CONNECTTIMEOUT => GEOCODE_CONNECT_TIMEOUT,
            CURLOPT_HTTPHEADER => ['Accept: application/json'],
            CURLOPT_USERAGENT => defined('EXTERNAL_HTTP_USER_AGENT') ? EXTERNAL_HTTP_USER_AGENT : 'sigmon/1.0',
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);
        return $ch;
    }

    function geocodeHttpGet(string $url): array
    {
        if (function_exists('curl_init')) {
            $ch = geocodeCurlHandle($url);
            if ($ch === false) {
                return ['ok' => false, 'error' => 'Falha ao iniciar cURL'];
            }
            $raw = curl_exec($ch);
            $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $curlError = curl_error($ch);
            curl_close($ch);

            if ($raw === false || $httpCode >= 400) {
                return ['ok' => false, 'error' => $curlError !== '' ? $curlError : ('HTTP ' . $httpCode)];
            }

            return ['ok' => true, 'raw' => $raw];
        }

        $context = stream_context_create([
            'http' => [
                'method' => 'GET',
                'timeout' => GEOCODE_HTTP_TIMEOUT,
                'header' => "Accept: application/json\r\nUser-Agent: " . (defined('EXTERNAL_HTTP_USER_AGENT') ? EXTERNAL_HTTP_USER_AGENT : 'sigmon/1.0') . "\r\n"
            ]
        ]);
        $raw = file_get_contents($url, false, $context);
        if ($raw === false) {
            return ['ok' => false, 'error' => 'file_get_contents falhou'];
        }

        return ['ok' => true, 'raw' => $raw];
    }

    /**
     * Consulta os provedores em paralelo: o tempo total passa a ser o do
     * provedor mais lento, e nao a soma deles (antes: ate 24s de espera).
     */
    function geocodeHttpGetParallel(array $urls): array
    {
        $results = [];

        if (!function_exists('curl_multi_init')) {
            foreach ($urls as $url) {
                $results[$url] = geocodeHttpGet($url);
            }
            return $results;
        }

        $multi = curl_multi_init();
        $handles = [];
        foreach ($urls as $url) {
            $ch = geocodeCurlHandle($url);
            if ($ch === false) {
                $results[$url] = ['ok' => false, 'error' => 'Falha ao iniciar cURL'];
                continue;
            }
            curl_multi_add_handle($multi, $ch);
            $handles[$url] = $ch;
        }

        do {
            $status = curl_multi_exec($multi, $active);
            if ($active && $status === CURLM_OK && curl_multi_select($multi, 0.2) === -1) {
                usleep(100000);
            }
        } while ($active && $status === CURLM_OK);

        foreach ($handles as $url => $ch) {
            $raw = curl_multi_getcontent($ch);
            $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $curlError = curl_error($ch);
            if (!is_string($raw) || $raw === '' || $httpCode >= 400) {
                $results[$url] = ['ok' => false, 'error' => $curlError !== '' ? $curlError : ('HTTP ' . $httpCode)];
            } else {
                $results[$url] = ['ok' => true, 'raw' => $raw];
            }
            curl_multi_remove_handle($multi, $ch);
            curl_close($ch);
        }
        curl_multi_close($multi);

        return $results;
    }

    function parseGeocodeResponse($parsed): ?array
    {
        if (!is_array($parsed) || count($parsed) === 0) {
            return null;
        }

        $first = $parsed[0];
        $lat = isset($first['lat']) ? (float)$first['lat'] : null;
        $lon = isset($first['lon']) ? (float)$first['lon'] : null;
        if (!is_numeric($lat) || !is_numeric($lon)) {
            return null;
        }

        return [
            'lat' => $lat,
            'lon' => $lon,
            'display_name' => $first['display_name'] ?? null,
        ];
    }

    function parsePhotonResponse($parsed): ?array
    {
        if (!is_array($parsed) || empty($parsed['features']) || !is_array($parsed['features'])) {
            return null;
        }

        $first = $parsed['features'][0] ?? null;
        $coords = $first['geometry']['coordinates'] ?? null;
        if (!is_array($coords) || count($coords) < 2) {
            return null;
        }

        $lon = is_numeric($coords[0]) ? (float)$coords[0] : null;
        $lat = is_numeric($coords[1]) ? (float)$coords[1] : null;
        if (!is_numeric($lat) || !is_numeric($lon)) {
            return null;
        }

        return [
            'lat' => $lat,
            'lon' => $lon,
            'display_name' => $first['properties']['name'] ?? null,
        ];
    }

    function geocodeApcuKey(string $hash): string
    {
        return 'geocode:v1:' . $hash;
    }

    function geocodeCacheIsValid(array $cached): bool
    {
        if (!empty($cached['not_found'])) {
            return (int)($cached['cached_until'] ?? 0) > time();
        }
        return isset($cached['lat']) && $cached['lat'] !== '';
    }

    function geocodeCacheRead(string $hash): ?array
    {
        if (function_exists('apcu_fetch')) {
            $cached = apcu_fetch(geocodeApcuKey($hash), $found);
            if ($found && is_array($cached)) {
                return $cached;
            }
        }
        return null;
    }

    function geocodeCachePersist($db, string $cacheHash, string $query, array $payload): void
    {
        $ttl = !empty($payload['not_found']) ? GEOCODE_NEGATIVE_TTL : GEOCODE_CACHE_TTL;
        try {
            $db->query(
                "INSERT INTO geocode_cache (query_hash, query, response, created_at) VALUES (?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE response = VALUES(response), created_at = NOW()",
                [$cacheHash, $query, json_encode($payload)]
            );

            if (function_exists('apcu_store')) {
                apcu_store(geocodeApcuKey($cacheHash), $payload, $ttl);
                $purgeKey = 'geocode_purge_done';
                if (apcu_fetch($purgeKey) === false) {
                    $db->query("DELETE FROM geocode_cache WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY) LIMIT 500");
                    apcu_store($purgeKey, true, 3600);
                }
            } else {
                $db->query("DELETE FROM geocode_cache WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY) LIMIT 500");
            }
        } catch (Throwable $cacheErr) {
            error_log('[api_geocode] Cache write failed: ' . $cacheErr->getMessage());
        }
    }

    $db = db();
    $cacheHash = hash('sha256', geocodeNormalize($query));

    // APCu primeiro: evita até a consulta ao banco nos enderecos repetidos.
    $cached = geocodeCacheRead($cacheHash);
    if ($cached !== null && geocodeCacheIsValid($cached)) {
        if (!empty($cached['not_found'])) {
            ApiResponse::error('NOT_FOUND', 'Endereço não encontrado para geolocalização.');
        }
        ApiResponse::success($cached);
    }

    // Cache em banco (TTL 30 dias; negativos expiram em 1 hora).
    $cacheResult = $db->query(
        "SELECT response, created_at FROM geocode_cache WHERE query_hash = ? AND created_at > DATE_SUB(NOW(), INTERVAL 30 DAY) LIMIT 1",
        [$cacheHash]
    );
    if ($cacheResult['status'] === 'success' && !empty($cacheResult['data'])) {
        $cachedDb = json_decode($cacheResult['data'][0]->response, true);
        if (is_array($cachedDb) && geocodeCacheIsValid($cachedDb)) {
            if (function_exists('apcu_store')) {
                $ttl = !empty($cachedDb['not_found'])
                    ? max(1, (int)$cachedDb['cached_until'] - time())
                    : GEOCODE_CACHE_TTL;
                apcu_store(geocodeApcuKey($cacheHash), $cachedDb, $ttl);
            }
            if (!empty($cachedDb['not_found'])) {
                ApiResponse::error('NOT_FOUND', 'Endereço não encontrado para geolocalização.');
            }
            ApiResponse::success($cachedDb);
        }
    }

    $params = [
        'q' => $query,
        'format' => 'jsonv2',
        'countrycodes' => 'br',
        'addressdetails' => '1',
        'limit' => '1'
    ];

    $providers = [
        'https://nominatim.openstreetmap.org/search?' . http_build_query($params),
        'https://photon.komoot.io/api/?' . http_build_query(['q' => $query, 'limit' => 1]),
    ];

    $responses = geocodeHttpGetParallel($providers);
    $lastError = 'Falha ao geocodificar endereço';
    $sawValidResponse = false;

    foreach ($providers as $url) {
        $result = $responses[$url] ?? ['ok' => false];
        if (!$result['ok']) {
            $lastError = $result['error'] ?? $lastError;
            continue;
        }

        $decoded = json_decode($result['raw'], true);
        if (!is_array($decoded)) {
            $lastError = 'Resposta inválida do geocodificador';
            continue;
        }
        // So cacheia "nao encontrado" quando o provedor respondeu de fato;
        // falhas de rede/retry nao devem ficar presas por 1 hora.
        $sawValidResponse = true;

        $parsed = strpos($url, 'photon.komoot.io') !== false
            ? parsePhotonResponse($decoded)
            : parseGeocodeResponse($decoded);

        if ($parsed !== null) {
            geocodeCachePersist($db, $cacheHash, $query, $parsed);
            ApiResponse::success($parsed);
        }

        $lastError = 'Endereço não encontrado';
    }

    if ($sawValidResponse) {
        geocodeCachePersist($db, $cacheHash, $query, [
            'not_found' => true,
            'cached_until' => time() + GEOCODE_NEGATIVE_TTL,
        ]);
    }

    ApiResponse::error('NOT_FOUND', $lastError);
} catch (Throwable $e) {
    error_log('[api_geocode] ' . $e->getMessage());
    ApiResponse::internalError('Falha ao geocodificar endereço.');
}
