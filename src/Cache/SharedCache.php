<?php

declare(strict_types=1);

namespace App\Cache;

/**
 * Cache compartilhado entre workers (Apache/FPM) via Redis.
 *
 * O APCu é por processo: cada child do Apache/FPM tem o seu, então
 * entradas gravadas por um worker eram invisíveis aos demais
 * (hit-rate ~1/N_workers). Este cache usa Redis quando configurado
 * (SIGMON_REDIS_HOST) e a extensão redis está carregada; sem Redis,
 * degrada para no-op (get = miss), preservando o comportamento
 * anterior à existência do APCu (todos os chamadores já tratam miss).
 *
 * Acesso direto não é necessário na prática: `src/Cache/apcu_polyfill.php`
 * expõe a API apcu_* sobre esta classe quando a extensão APCu não está
 * carregada, e os chamadores existentes continuam usando apcu_*.
 */
final class SharedCache
{
    private const KEY_PREFIX = 'sigmon:cache:';

    /** @var object|null Instância de \Redis (sem type nativo: ambiente sem a extensão) */
    private static $redis = null;

    private static bool $redisTried = false;
    private static bool $redisUnavailableLogged = false;

    /**
     * Conexão Redis preguiçosa, uma tentativa por request.
     * Retorna null quando não configurado/indisponível/sem extensão.
     */
    private static function redis(): ?object
    {
        if (self::$redisTried) {
            return self::$redis;
        }
        self::$redisTried = true;

        $host = (string)(getenv('SIGMON_REDIS_HOST') ?: '');
        if ($host === '' || !class_exists('Redis')) {
            return null;
        }

        try {
            $redis = new \Redis();
            $port = (int)(getenv('SIGMON_REDIS_PORT') ?: 6379);
            $redis->connect($host, $port, 1.0);
            $password = (string)(getenv('SIGMON_REDIS_PASSWORD') ?: '');
            if ($password !== '') {
                $redis->auth($password);
            }
            $db = (int)(getenv('SIGMON_REDIS_DB') ?: 0);
            if ($db > 0) {
                $redis->select($db);
            }
            self::$redis = $redis;
        } catch (\Throwable $e) {
            self::$redis = null;
            if (!self::$redisUnavailableLogged) {
                self::$redisUnavailableLogged = true;
                error_log('[SharedCache] Redis indisponível, seguindo sem cache compartilhado: ' . $e->getMessage());
            }
        }
        return self::$redis;
    }

    private static function fullKey(string $key): string
    {
        return self::KEY_PREFIX . $key;
    }

    /** Valor ou false em miss (mesma convenção do apcu_fetch). */
    public static function get(string $key): mixed
    {
        $redis = self::redis();
        if ($redis === null) {
            return false;
        }
        try {
            $raw = $redis->get(self::fullKey($key));
            if ($raw === false) {
                return false;
            }
            $value = @unserialize((string)$raw);
            return $value;
        } catch (\Throwable $e) {
            return false;
        }
    }

    public static function set(string $key, mixed $value, int $ttl = 0): bool
    {
        $redis = self::redis();
        if ($redis === null) {
            return false;
        }
        try {
            $serialized = serialize($value);
            if ($ttl > 0) {
                return (bool)$redis->setex(self::fullKey($key), $ttl, $serialized);
            }
            return (bool)$redis->set(self::fullKey($key), $serialized);
        } catch (\Throwable $e) {
            return false;
        }
    }

    /** @param string|string[] $key */
    public static function delete(string|array $key): bool
    {
        $redis = self::redis();
        if ($redis === null) {
            return false;
        }
        try {
            $keys = array_map(fn($k) => self::fullKey((string)$k), (array)$key);
            if ($keys === []) {
                return true;
            }
            return $redis->del(...$keys) >= 0;
        } catch (\Throwable $e) {
            return false;
        }
    }

    /**
     * Percorre o cursor do SCAN acumulando as chaves de usuário.
     * Recursivo por lote (200); o cursor volta como int pelo scan().
     *
     * @param string[] $keys acumulador por referência
     */
    private static function collectKeys(object $redis, int|string|null $iterator, array &$keys, int $depth = 0): void
    {
        $batch = $redis->scan($iterator, self::KEY_PREFIX . '*', 200);
        if ($batch === false) {
            return;
        }
        foreach ($batch as $fullKey) {
            $keys[] = substr((string)$fullKey, strlen(self::KEY_PREFIX));
        }
        if ($iterator !== 0 && $depth < 1000) {
            self::collectKeys($redis, $iterator, $keys, $depth + 1);
        }
    }

    /**
     * Todas as chaves de usuário (sem o prefixo interno).
     * Usado pelo polyfill de apcu_cache_info nos helpers de invalidação
     * por prefixo (inc/security.php, inc/single_session.php).
     *
     * @return string[]
     */
    public static function keys(): array
    {
        $redis = self::redis();
        if ($redis === null) {
            return [];
        }
        $keys = [];
        try {
            // Cursor inicial null: o phpredis retorna false se iniciar em 0.
            self::collectKeys($redis, null, $keys);
        } catch (\Throwable $e) {
            return [];
        }
        return $keys;
    }
}
