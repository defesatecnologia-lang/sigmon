<?php

declare(strict_types=1);

/**
 * Polyfill apcu_* sobre App\Cache\SharedCache (Redis), ativo SOMENTE
 * quando a extensão APCu não está carregada.
 *
 * Por quê: o APCu é por processo (Apache prefork/FPM): cada worker tem
 * o seu cache, então hit-rate efetivo era ~1/N_workers nos caches de
 * dashboard/relatórios/lookups/sessão. Com Redis compartilhado via
 * este polyfill, todos os chamadores atuais (que já usam apcu_* com
 * guards function_exists) passam a compartilhar as entradas — sem
 * tocar em nenhum call site.
 *
 * Se a extensão APCu estiver carregada, nada aqui é definido e o
 * comportamento é o APCu nativo por processo (ambientes legados).
 * Carregado via "files" do composer (composer.json autoload.files).
 */
if (!extension_loaded('apcu')) {
    function apcu_fetch($key, &$success = null)
    {
        $value = \App\Cache\SharedCache::get((string)$key);
        $success = $value !== false;
        return $value;
    }

    function apcu_store($key, $var, $ttl = 0)
    {
        return \App\Cache\SharedCache::set((string)$key, $var, (int)$ttl);
    }

    function apcu_delete($key)
    {
        return \App\Cache\SharedCache::delete($key);
    }

    function apcu_cache_info($type = false)
    {
        $cacheList = [];
        foreach (\App\Cache\SharedCache::keys() as $key) {
            $cacheList[] = ['info' => $key, 'key' => $key];
        }
        return ['cache_list' => $cacheList];
    }
}
