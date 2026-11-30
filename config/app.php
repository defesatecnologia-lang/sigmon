<?php

function appEnv(string $key, ?string $default = null): ?string
{
    $value = getenv($key);
    if ($value !== false && $value !== '') {
        return $value;
    }

    // Compat: SIGMON_X aceita fallback para o legado CAMERAS_X.
    if (str_starts_with($key, 'SIGMON_')) {
        $legacyValue = getenv('CAMERAS_' . substr($key, 7));
        if ($legacyValue !== false && $legacyValue !== '') {
            return $legacyValue;
        }
    }

    return $default;
}

if (!defined('SESSION_TIMEOUT')) {
    define('SESSION_TIMEOUT', (int) appEnv('SIGMON_SESSION_TIMEOUT', '3600'));
}
if (!defined('SESSION_ABSOLUTE_TIMEOUT')) {
    define('SESSION_ABSOLUTE_TIMEOUT', (int) appEnv('SIGMON_SESSION_ABSOLUTE_TIMEOUT', '28800'));
}
if (!defined('ENVIRONMENT')) {
    define('ENVIRONMENT', appEnv('SIGMON_ENV', 'development'));
}

// Identificador enviado as APIs externas (Nominatim/Photon/ViaCEP).
// A politica do Nominatim exige um User-Agent que identifique a aplicacao e
// forme de contato. O valor pode ser sobrescrito por SIGMON_GEOCODE_USER_AGENT
// ou apenas complementado com SIGMON_GEOCODE_CONTACT.
if (!defined('EXTERNAL_HTTP_USER_AGENT')) {
    $userAgent = appEnv('SIGMON_GEOCODE_USER_AGENT');
    if ($userAgent === null || $userAgent === '') {
        $contact = appEnv('SIGMON_GEOCODE_CONTACT', 'https://github.com/defesatecnologia-lang/sigmon');
        $userAgent = 'sigmon/1.0 (' . $contact . ')';
    }
    define('EXTERNAL_HTTP_USER_AGENT', str_replace(["\r", "\n"], ' ', $userAgent));
}

function isHttpsRequest(): bool
{
    $force = appEnv('SIGMON_FORCE_HTTPS_SESSION');
    if ($force !== null) {
        return (bool)(int)$force;
    }

    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        return true;
    }
    if (!empty($_SERVER['SERVER_PORT']) && (int) $_SERVER['SERVER_PORT'] === 443) {
        return true;
    }
    if (!empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string) $_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https') {
        if (defined('PROXY_TRUSTED_IPS') && PROXY_TRUSTED_IPS !== '') {
            $trustedProxies = array_map('trim', explode(',', PROXY_TRUSTED_IPS));
            if (in_array($_SERVER['REMOTE_ADDR'] ?? '', $trustedProxies, true)) {
                return true;
            }
        }
    }
    return false;
}

function configureSessionSecurity(): void
{
    if (session_status() !== PHP_SESSION_NONE) {
        logWarning('configureSessionSecurity ignorada: sessão já iniciada antes das configurações de segurança.');
        return;
    }

    ini_set('session.use_cookies', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.use_strict_mode', '1');
    ini_set('session.cookie_httponly', '1');
    ini_set('session.cookie_samesite', 'Strict');

    $secureCookie = isHttpsRequest();
    ini_set('session.cookie_secure', $secureCookie ? '1' : '0');

    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $secureCookie,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
}

