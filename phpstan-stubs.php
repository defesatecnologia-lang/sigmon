<?php
declare(strict_types=1);

// Stubs for constants defined at runtime in config/app.php
define('BASE_URL', '');
define('APP_ROOT', '');

// Stub mínimo da extensão redis (usado em App\Cache\SharedCache);
// presente apenas quando a extensão não está carregada no ambiente
// de análise (o bootstrap deste arquivo roda no phpstan).
if (!class_exists('Redis')) {
    class Redis
    {
        public function connect($host, $port = 6379, $timeout = 0.0, $persistentId = '', $retryInterval = 0, $readTimeout = 0.0)
        {
            return true;
        }
        public function auth($password)
        {
            return true;
        }
        public function select($db)
        {
            return true;
        }
        public function get($key)
        {
            return false;
        }
        public function set($key, $value)
        {
            return true;
        }
        public function setex($key, $ttl, $value)
        {
            return true;
        }
        public function del(...$keys)
        {
            return 0;
        }
        public function scan(int &$iterator, ?string $pattern = null, int $count = 0)
        {
            return [];
        }
    }
}
