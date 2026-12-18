<?php
/**
 * Helper para carregar assets compilados pelo Vite.
 * Lê o manifest.json gerado na build e retorna os caminhos com hash.
 */

function vite_manifest(): array
{
    static $manifest = null;
    if ($manifest !== null) {
        return $manifest;
    }

    $manifestPath = __DIR__ . '/../dist/.vite/manifest.json';
    if (!file_exists($manifestPath)) {
        throw new RuntimeException(
            'Manifest do Vite nao encontrado em dist/.vite/manifest.json. '
            . 'Execute "npm run build" antes de acessar o sistema.'
        );
    }

    // Cache APCu validado pelo mtime: o manifest muda a cada build, e o
    // mtime (1 stat) e barato frente a ler+decodificar o JSON por request.
    $mtime = filemtime($manifestPath);
    if (function_exists('apcu_fetch')) {
        $cached = apcu_fetch('vite_manifest');
        if (
            is_array($cached)
            && ($cached['mtime'] ?? null) === $mtime
            && is_array($cached['data'] ?? null)
        ) {
            $manifest = $cached['data'];
            return $manifest;
        }
    }

    $content = file_get_contents($manifestPath);
    if ($content === false) {
        throw new RuntimeException('Falha ao ler dist/.vite/manifest.json.');
    }

    $manifest = json_decode($content, true);
    if (!is_array($manifest)) {
        throw new RuntimeException('Manifest do Vite invalido em dist/.vite/manifest.json.');
    }
    if (function_exists('apcu_store') && $mtime !== false) {
        apcu_store('vite_manifest', ['mtime' => $mtime, 'data' => $manifest], 600);
    }
    return $manifest;
}

function vite_asset(string $entryName): ?string
{
    $manifest = vite_manifest();

    foreach ($manifest as $entry) {
        if (!empty($entry['isEntry']) && ($entry['name'] ?? '') === $entryName) {
            return $entry['file'];
        }
    }

    return null;
}

function vite_css(): ?string
{
    $manifest = vite_manifest();
    foreach ($manifest as $key => $entry) {
        if ($key === 'index.html' && !empty($entry['css'])) {
            return $entry['css'][0];
        }
    }
    return null;
}

function vite_page_css(string $entryName): void
{
    $manifest = vite_manifest();
    $entryKey = null;
    foreach ($manifest as $key => $entry) {
        if (!empty($entry['isEntry']) && ($entry['name'] ?? '') === $entryName) {
            $entryKey = $key;
            break;
        }
    }
    if ($entryKey === null) {
        return;
    }

    // Inclui tambem o CSS dos chunks importados (ex.: relatorios_print.css,
    // extraido pelo Vite para um chunk compartilhado e nao listado no css
    // da entrada). Sem isso, paginas como as de relatorios perdiam o CSS
    // de impressao e o logo aparecia em tamanho natural.
    $cssFiles = [];
    $seenCss = [];
    $visited = [];
    $collect = function ($key) use (&$collect, &$cssFiles, &$seenCss, &$visited, $manifest): void {
        if (isset($visited[$key]) || !isset($manifest[$key])) {
            return;
        }
        $visited[$key] = true;
        foreach ($manifest[$key]['imports'] ?? [] as $importKey) {
            $collect($importKey);
        }
        foreach ($manifest[$key]['css'] ?? [] as $css) {
            if (!isset($seenCss[$css])) {
                $seenCss[$css] = true;
                $cssFiles[] = $css;
            }
        }
    };
    $collect($entryKey);

    foreach ($cssFiles as $css) {
        echo '<link rel="stylesheet" href="' . htmlspecialchars(BASE_URL, ENT_QUOTES, 'UTF-8') . '/' . $css . '">' . "\n";
    }
}

function vite_entry_imports(string $entryName): array
{
    $manifest = vite_manifest();

    $imports = [];
    foreach ($manifest as $entry) {
        if (!empty($entry['isEntry']) && ($entry['name'] ?? '') === $entryName) {
            if (!empty($entry['imports'])) {
                foreach ($entry['imports'] as $impKey) {
                    if (isset($manifest[$impKey])) {
                        $imports[] = $manifest[$impKey]['file'];
                    }
                }
            }
            break;
        }
    }
    return $imports;
}

function vite_page_js(string $entryName): void
{
    $vitePageJs = vite_asset($entryName);
    $viteImports = vite_entry_imports($entryName);
    if ($vitePageJs) :
        foreach ($viteImports as $imp) : ?>
<link rel="modulepreload" href="<?= htmlspecialchars(BASE_URL, ENT_QUOTES, 'UTF-8') ?>/<?= $imp ?>">
        <?php endforeach; ?>
<script type="module" src="<?= htmlspecialchars(BASE_URL, ENT_QUOTES, 'UTF-8') ?>/<?= $vitePageJs ?>"></script>
    <?php endif;
}

/**
 * Retorna o CSS de uma entrada do manifest.
 *
 * Entradas puramente CSS (ex.: bootstrap.scss, fontawesome.scss) têm o próprio
 * arquivo .css no campo `file`, sem o array `css`. Já entradas JS expõem o CSS
 * extraído em `css`. Esta função cobre os dois formatos — em versões recentes
 * do Vite o campo `css` não existe para entradas CSS-only.
 */
function vite_entry_css(string $entryName): ?string
{
    $manifest = vite_manifest();
    foreach ($manifest as $entry) {
        if (empty($entry['isEntry']) || ($entry['name'] ?? '') !== $entryName) {
            continue;
        }
        if (!empty($entry['css'][0])) {
            return (string)$entry['css'][0];
        }
        $file = (string)($entry['file'] ?? '');
        if ($file !== '' && str_ends_with(strtolower($file), '.css')) {
            return $file;
        }
        return null;
    }
    return null;
}

function vite_bootstrap_css(): ?string
{
    return vite_entry_css('bootstrap');
}

function vite_fontawesome_css(): ?string
{
    return vite_entry_css('fontawesome');
}

function vite_bootstrap_js(): ?string
{
    $manifest = vite_manifest();
    foreach ($manifest as $entry) {
        if (!empty($entry['isEntry']) && ($entry['name'] ?? '') === 'bootstrap-js') {
            return $entry['file'];
        }
    }
    return null;
}
