<?php

/**
 * Gerador do script SQL de importação do inventário de câmeras.
 *
 * Lê o CSV (config/DB/private/cameras.csv), normaliza os dados, resolve os
 * catálogos contra o banco atual (grafia canônica) e escreve um arquivo .sql
 * pronto para execução direta no servidor:
 *
 *     mysql -u USUARIO -p cftv_gml < config/DB/private/cameras-import.sql
 *
 * O SQL gerado:
 *   - cria apenas os catálogos ausentes (INSERT IGNORE,	idempotente);
 *   - insere os locais uma única vez por descrição (guarda NOT EXISTS);
 *   - insere equipamentos + tabelas filhas (câmera/LPR/DVR);
 *   - é idempotente: reexecutar não duplica nada (guardas por ip + nº de série
 *     + status + local, e INSERT IGNORE nas tabelas filhas);
 *   - registra auditoria (@app_user_id / @app_origem) como nas demais importações.
 *
 * Uso:
 *   php scripts/gerar_import_cameras_sql.php [--file=CSV] [--out=SQL]
 */

declare(strict_types=1);

// Deprecations do PHP 8.5 (ex.: constantes PDO_*) iriam para o stdout e
// poluiriam o SQL quando --out=- é usado; error log segue em storage/.
error_reporting(E_ALL & ~E_DEPRECATED);
ini_set('display_errors', 'stderr');

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';

const COL = [
    'regiao' => 0,
    'tipo_local' => 1,
    'descricao' => 2,
    'tipo' => 3,
    'status' => 4,
    'ip' => 5,
    'mosaico' => 6,
    'conta_alarme' => 7,
    'coordenadas' => 8,
    'marca' => 9,
    'modelo' => 10,
    'serie' => 11,
    'patrimonio' => 12,
    'responsavel' => 13,
    'transmissao' => 14,
    'origem_link' => 15,
    'ng' => 16,
    'algar' => 17,
    'copel' => 18,
    'data_instalacao' => 19,
    'data_atualizacao' => 20,
    'obs' => 21,
];

/** TIPO do CSV -> tipo de equipamento + sub-tipo de câmera + tabela filha. */
const TIPO_MAP = [
    'FIXA'   => ['equipamento' => 'CAMERA', 'camera' => 'FIXA',       'filha' => 'camera'],
    'SPEED'  => ['equipamento' => 'CAMERA', 'camera' => 'SPEED DOME', 'filha' => 'camera'],
    'LPR'    => ['equipamento' => 'LPR',    'camera' => 'LPR',        'filha' => 'lpr'],
    'DVR'    => ['equipamento' => 'DVR',    'camera' => null,         'filha' => 'dvr'],
    'NVR'    => ['equipamento' => 'NVR',    'camera' => null,         'filha' => 'dvr'],
    'RADIO'  => ['equipamento' => 'RADIO',  'camera' => null,         'filha' => null],
    'ESTACAO' => ['equipamento' => 'ESTACAO', 'camera' => null,       'filha' => null],
    'WIFI'   => ['equipamento' => 'WIFI',   'camera' => null,         'filha' => null],
];

/** Grafias do CSV que correspondem a valores já existentes em origem_link. */
const ORIGEM_ALIAS = [
    'NG' => 'NG TELECOM',
    'LOCAL' => 'LINK LOCAL',
];

/**
 * Remove acentos e normaliza espaços, mantendo um texto "catálogo"
 * (maiúsculo, sem pontuação) — usado para valores novos dos catálogos.
 */
function semAcento(string $valor): string
{
    $valor = trim($valor);
    if (class_exists('Normalizer')) {
        $norm = Normalizer::normalize($valor, Normalizer::FORM_D);
        if ($norm !== false) {
            $valor = $norm;
        }
        $valor = (string) preg_replace('/\p{Mn}+/u', '', $valor);
    } else {
        $valor = strtr($valor, [
            'Á' => 'A', 'À' => 'A', 'Â' => 'A', 'Ã' => 'A', 'Ä' => 'A',
            'É' => 'E', 'È' => 'E', 'Ê' => 'E', 'Ë' => 'E',
            'Í' => 'I', 'Ì' => 'I', 'Î' => 'I', 'Ï' => 'I',
            'Ó' => 'O', 'Ò' => 'O', 'Ô' => 'O', 'Õ' => 'O', 'Ö' => 'O',
            'Ú' => 'U', 'Ù' => 'U', 'Û' => 'U', 'Ü' => 'U',
            'Ç' => 'C', 'Ñ' => 'N',
        ]);
    }

    return trim((string) preg_replace('/\s+/', ' ', $valor));
}

function normalizar(string $valor): string
{
    $valor = trim($valor, "\xEF\xBB\xBF \t\n\r\0\x0B");
    if ($valor === '') {
        return '';
    }
    if (class_exists('Normalizer')) {
        $norm = Normalizer::normalize($valor, Normalizer::FORM_D);
        if ($norm !== false) {
            $valor = $norm;
        }
        $valor = (string) preg_replace('/\p{Mn}+/u', '', $valor);
    } else {
        $valor = strtr($valor, [
            'Á' => 'A', 'À' => 'A', 'Â' => 'A', 'Ã' => 'A', 'Ä' => 'A',
            'É' => 'E', 'È' => 'E', 'Ê' => 'E', 'Ë' => 'E',
            'Í' => 'I', 'Ì' => 'I', 'Î' => 'I', 'Ï' => 'I',
            'Ó' => 'O', 'Ò' => 'O', 'Ô' => 'O', 'Õ' => 'O', 'Ö' => 'O',
            'Ú' => 'U', 'Ù' => 'U', 'Û' => 'U', 'Ü' => 'U',
            'Ç' => 'C', 'Ñ' => 'N',
        ]);
    }
    $valor = mb_strtoupper($valor, 'UTF-8');
    $valor = (string) preg_replace('/[^A-Z0-9]+/', ' ', $valor);

    return trim((string) preg_replace('/\s+/', ' ', $valor));
}

function valorUtil(mixed $valor): ?string
{
    if ($valor === null) {
        return null;
    }
    $valor = trim((string) $valor, "\xEF\xBB\xBF \t\n\r\0\x0B");
    if ($valor === '' || preg_match('/^[\s\-–—_*]+$/u', $valor) === 1) {
        return null;
    }
    $valor = (string) preg_replace('/\s+/', ' ', $valor);

    return $valor === '' ? null : $valor;
}

function parseData(?string $valor): ?string
{
    $valor = valorUtil($valor);
    if ($valor === null) {
        return null;
    }
    if (preg_match('#^(\d{1,2})/(\d{1,2})/(\d{2,4})$#', $valor, $m) !== 1) {
        return null;
    }
    $dia = (int) $m[1];
    $mes = (int) $m[2];
    $ano = (int) $m[3];
    if ($ano < 100) {
        $ano += $ano < 70 ? 2000 : 1900;
    }
    if (!checkdate($mes, $dia, $ano)) {
        return null;
    }

    return sprintf('%04d-%02d-%02d', $ano, $mes, $dia);
}

function parseCoordenadas(?string $valor): ?array
{
    $valor = valorUtil($valor);
    if ($valor === null) {
        return null;
    }
    if (preg_match('#^\s*(-?\d+(?:[.,]\d+)?)\s*[,;]\s*(-?\d+(?:[.,]\d+)?)\s*$#', $valor, $m) !== 1) {
        return null;
    }
    $lat = round((float) str_replace(',', '.', $m[1]), 8);
    $lon = round((float) str_replace(',', '.', $m[2]), 8);
    if ($lat < -90 || $lat > 90 || $lon < -180 || $lon > 180) {
        return null;
    }

    return ['lat' => $lat, 'lon' => $lon];
}

function lit(?string $valor, string $tipo = 'char'): string
{
    if ($valor === null) {
        return $tipo === 'date' ? 'CAST(NULL AS DATE)' : ($tipo === 'num' ? 'CAST(NULL AS DECIMAL(11,8))' : 'CAST(NULL AS CHAR)');
    }

    return "'" . str_replace("'", "''", $valor) . "'";
}

function litNum(?float $valor): string
{
    return $valor === null ? 'CAST(NULL AS DECIMAL(11,8))' : rtrim(rtrim(sprintf('%.8F', $valor), '0'), '.');
}

/** Formata um valor decimal sem notação científica. */
function numSql(float $valor): string
{
    return rtrim(rtrim(sprintf('%.8F', $valor), '0'), '.');
}

final class GerarImportCamerasSql
{
    private PDO $pdo;

    /** @var array<string, array<string, string>> catálogo => [chave normalizada => grafia canônica] */
    private array $catalogos = [];

    /** @var array<string, array{linha:int, dados:array<string, mixed>}> registros válidos, dedup por assinatura */
    private array $registros = [];

    /** @var array<string, int> */
    private array $contadores = [];

    /** @var string[] */
    private array $avisos = [];

    /** @var array<string, array<string, int|string>> catálogo => valores a criar */
    private array $novosCatalogos = [];

    /** @var array<string, string> "tipoEq|marca|modelo (normalizados)" => grafia original do modelo */
    private array $modelosNovos = [];

    public function __construct()
    {
        $db = db();
        $this->pdo = $db->getConnection();
        $this->carregarCatalogos();
    }

    private function carregarCatalogos(): void
    {
        $origens = [
            'regioes' => 'SELECT nome AS v FROM regioes',
            'tipos_locais' => 'SELECT nome AS v FROM tipos_locais',
            'tipos_equipamento' => 'SELECT nome AS v FROM tipos_equipamento',
            'tipo_cameras' => 'SELECT nome AS v FROM tipo_cameras',
            'status' => 'SELECT nome AS v FROM status',
            'marcas' => 'SELECT nome AS v FROM marcas',
            'transmissoes' => 'SELECT tipo AS v FROM transmissoes',
            'origem_link' => 'SELECT nome AS v FROM origem_link',
            'secretarias' => 'SELECT sigla AS v FROM secretarias',
        ];
        foreach ($origens as $chave => $sql) {
            $this->catalogos[$chave] = [];
            foreach ($this->pdo->query($sql) as $row) {
                $this->catalogos[$chave][normalizar((string) $row->v)] = (string) $row->v;
            }
        }
        // Modelos: (tipo_equipamento, marca, nome normalizado) => grafia canônica.
        $this->catalogos['catalogo_modelos'] = [];
        $sql = 'SELECT te.nome AS tipo_eq, m.nome AS marca, cm.nome AS modelo
                  FROM catalogo_modelos cm
                  JOIN tipos_equipamento te ON te.id = cm.tipo_equipamento_id
                  JOIN marcas m ON m.id = cm.marca_id';
        foreach ($this->pdo->query($sql) as $row) {
            $this->catalogos['catalogo_modelos'][$this->chaveModelo((string) $row->tipo_eq, (string) $row->marca, (string) $row->modelo)]
                = (string) $row->modelo;
        }
    }

    private function chaveModelo(string $tipoEquipamento, string $marca, string $modelo): string
    {
        return normalizar($tipoEquipamento) . '|' . normalizar($marca) . '|' . normalizar($modelo);
    }

    /**
     * Resolve um valor de catálogo para a grafia canônica existente no banco.
     * Quando não existe, devolve a grafia "padrão" (sem acento, maiúscula) e
     * registra a criação.
     *
     * @return array{0:string,1:bool} [valor canônico, precisa criar]
     */
    private function resolver(string $catalogo, ?string $valor, ?string $forcarEquivalente = null): ?array
    {
        $util = valorUtil($valor);
        if ($util === null) {
            return null;
        }
        $equivalente = $forcarEquivalente ?? $util;
        $chave = normalizar($equivalente);
        if (isset($this->catalogos[$catalogo][$chave])) {
            return [$this->catalogos[$catalogo][$chave], false];
        }
        $novo = mb_strtoupper(semAcento($equivalente), 'UTF-8');
        $this->novosCatalogos[$catalogo][$novo] = ($this->novosCatalogos[$catalogo][$novo] ?? 0) + 1;

        return [$novo, true];
    }

    /**
     * Lê o CSV e monta os registros normalizados (dedup semântico).
     */
    public function lerCsv(string $arquivo): void
    {
        $handle = fopen($arquivo, 'r');
        if ($handle === false) {
            throw new RuntimeException("Não foi possível abrir: {$arquivo}");
        }
        // Cabeçalho ocupa as 2 primeiras linhas físicas (quebra em "CONTA ALARME").
        fgetcsv($handle, 0, ';', '"', '\\');
        fgetcsv($handle, 0, ';', '"', '\\');

        $vistos = [];
        /** @var array<string, string> coordenadas => nome do local (herança) */
        $localPorCoordenada = [];
        $numLinha = 2;
        while (($row = fgetcsv($handle, 0, ';', '"', '\\')) !== false) {
            $numLinha++;
            if ($row === [null]) {
                continue;
            }
            if (count(array_filter($row, fn($v) => trim((string) $v) !== '')) === 0) {
                continue;
            }

            $descricao = valorUtil($row[COL['descricao']] ?? null);
            $tipo = valorUtil($row[COL['tipo']] ?? null);
            $status = valorUtil($row[COL['status']] ?? null);
            $coordenadas = parseCoordenadas($row[COL['coordenadas']] ?? null);
            if ($descricao === null && $coordenadas !== null) {
                // Célula vazia na planilha: herda o local da linha com as
                // mesmas coordenadas (mesmo ponto de instalação).
                $chaveCoord = $coordenadas['lat'] . ',' . $coordenadas['lon'];
                if (isset($localPorCoordenada[$chaveCoord])) {
                    $descricao = $localPorCoordenada[$chaveCoord];
                }
            }
            if ($descricao === null || $tipo === null || $status === null) {
                $this->avisos[] = "linha {$numLinha}: ignorada (sem descrição/tipo/status)";
                continue;
            }
            if ($coordenadas !== null) {
                $localPorCoordenada[$coordenadas['lat'] . ',' . $coordenadas['lon']] = $descricao;
            }

            $map = TIPO_MAP[normalizar($tipo)] ?? null;
            if ($map === null) {
                $map = ['equipamento' => strtoupper(normalizar($tipo)), 'camera' => null, 'filha' => null];
            }

            $regiao = $this->resolver('regioes', $row[COL['regiao']] ?? null);
            $tipoLocal = $this->resolver('tipos_locais', $row[COL['tipo_local']] ?? null);
            $marca = $this->resolver('marcas', $row[COL['marca']] ?? null);
            $transmissao = $this->resolver('transmissoes', $row[COL['transmissao']] ?? null);
            $statusResolvido = $this->resolver('status', $status);

            $origemLinkValor = $row[COL['origem_link']] ?? null;
            $alias = ORIGEM_ALIAS[normalizar((string) valorUtil($origemLinkValor))] ?? null;
            $origemLink = $this->resolver('origem_link', $origemLinkValor, $alias);

            $tipoEquipamento = $this->resolver('tipos_equipamento', $map['equipamento']);
            $tipoCamera = $map['camera'] !== null ? $this->resolver('tipo_cameras', $map['camera']) : null;
            $secretaria = $this->resolver('secretarias', $row[COL['responsavel']] ?? null);

            $modelo = valorUtil($row[COL['modelo']] ?? null);
            $modeloCanonico = null;
            if ($modelo !== null && $marca !== null) {
                $chave = $this->chaveModelo((string) $tipoEquipamento[0], (string) $marca[0], $modelo);
                if (isset($this->catalogos['catalogo_modelos'][$chave])) {
                    $modeloCanonico = $this->catalogos['catalogo_modelos'][$chave];
                } else {
                    $modeloCanonico = $modelo;
                    if (!isset($this->modelosNovos[$chave])) {
                        $this->modelosNovos[$chave] = $modelo;
                    }
                }
            }

            $inscricao = null;
            foreach (['ng', 'algar', 'copel'] as $campo) {
                $valor = valorUtil($row[COL[$campo]] ?? null);
                if ($valor !== null && preg_match('/^\d[\d\s\-.]+$/', $valor) === 1) {
                    $inscricao = mb_substr(trim($valor), 0, 20);
                    break;
                }
            }

            $registro = [
                'linha' => $numLinha,
                'regiao' => $regiao[0] ?? null,
                'tipo_local' => $tipoLocal[0] ?? null,
                'local_nome' => mb_strtoupper($descricao, 'UTF-8'),
                'tipo' => (string) $tipo,
                'tipo_equipamento' => (string) $tipoEquipamento[0],
                'tipo_camera' => $tipoCamera[0] ?? null,
                'filha' => $map['filha'],
                'status' => (string) $statusResolvido[0],
                'ip' => valorUtil($row[COL['ip']] ?? null),
                'mosaico' => valorUtil($row[COL['mosaico']] ?? null),
                'coordenadas' => parseCoordenadas($row[COL['coordenadas']] ?? null),
                'coordenadas_raw' => valorUtil($row[COL['coordenadas']] ?? null),
                'marca' => $marca[0] ?? null,
                'modelo' => $modeloCanonico,
                'serie' => valorUtil($row[COL['serie']] ?? null),
                'patrimonio' => valorUtil($row[COL['patrimonio']] ?? null),
                'secretaria' => $secretaria[0] ?? null,
                'transmissao' => $transmissao[0] ?? null,
                'origem_link' => $origemLink[0] ?? null,
                'inscricao' => $inscricao,
                'data_instalacao' => parseData($row[COL['data_instalacao']] ?? null),
                'obs' => valorUtil($row[COL['obs']] ?? null),
            ];

            // Dedup semântico: mesmo conteúdo (datas normalizadas, mascaramentos
            // removidos) conta como um único registro. 'linha' não entra na assinatura.
            $conteudo = $registro;
            unset($conteudo['linha']);
            $assinatura = md5(json_encode(array_map(
                fn($v) => is_array($v) ? json_encode($v) : (is_string($v) ? normalizar($v) : $v),
                $conteudo
            )));
            if (isset($vistos[$assinatura])) {
                $this->contadores['duplicadas'] = ($this->contadores['duplicadas'] ?? 0) + 1;
                continue;
            }
            $vistos[$assinatura] = true;

            $this->registros[] = ['linha' => $numLinha, 'dados' => $registro];
        }
        fclose($handle);
    }

    /**
     * Locais únicos (um por descrição); secretaria = responsável mais frequente.
     *
     * @return array<string, array<string, mixed>>
     */
    private function montarLocais(): array
    {
        $grupos = [];
        foreach ($this->registros as $item) {
            $reg = $item['dados'];
            $chave = normalizar($reg['local_nome']);
            if (!isset($grupos[$chave])) {
                $grupos[$chave] = [
                    'nome' => $reg['local_nome'],
                    'regiao' => $reg['regiao'],
                    'tipo_local' => $reg['tipo_local'],
                    'coordenadas' => $reg['coordenadas'],
                    'secretarias' => [],
                ];
            }
            foreach (['regiao', 'tipo_local'] as $campo) {
                if ($grupos[$chave][$campo] === null && $reg[$campo] !== null) {
                    $grupos[$chave][$campo] = $reg[$campo];
                }
            }
            if ($grupos[$chave]['coordenadas'] === null && $reg['coordenadas'] !== null) {
                $grupos[$chave]['coordenadas'] = $reg['coordenadas'];
            }
            if ($reg['secretaria'] !== null) {
                $grupos[$chave]['secretarias'][$reg['secretaria']] = ($grupos[$chave]['secretarias'][$reg['secretaria']] ?? 0) + 1;
            }
        }

        $locais = [];
        foreach ($grupos as $chave => $grupo) {
            $secretaria = null;
            if ($grupo['secretarias'] !== []) {
                arsort($grupo['secretarias']);
                $max = max($grupo['secretarias']);
                $empate = array_keys($grupo['secretarias'], $max);
                sort($empate);
                $secretaria = $empate[0];
            }
            $locais[$chave] = [
                'nome' => mb_substr($grupo['nome'], 0, 150),
                'regiao' => $grupo['regiao'],
                'tipo_local' => $grupo['tipo_local'],
                'coordenadas' => $grupo['coordenadas'],
                'secretaria' => $secretaria,
            ];
        }
        ksort($locais);

        return $locais;
    }

    private function armsLocais(array $locais): string
    {
        $arms = [];
        foreach ($locais as $local) {
            $coords = $local['coordenadas'];
            $nome = $local['nome'];
            $ruido = "/* {$nome} */ "; // comentário compacto por linha
            $arms[] = $ruido . 'SELECT ' . lit($nome) . ' AS nome, '
                . lit($local['tipo_local']) . ' AS tipo_local, '
                . lit($local['regiao']) . ' AS regiao, '
                . lit($local['secretaria']) . ' AS secretaria, '
                . litNum($coords['lat'] ?? null) . ' AS lat, '
                . litNum($coords['lon'] ?? null) . ' AS lon FROM DUAL';
        }

        return implode("\n    UNION ALL\n    ", $arms);
    }

    private function armsEquipamentos(): string
    {
        $arms = [];
        foreach ($this->registros as $item) {
            $r = $item['dados'];
            $descritor = sprintf(
                'linha %d: %s | %s | %s | %s%s',
                $r['linha'],
                $r['local_nome'],
                $r['tipo'],
                $r['marca'] ?? '?',
                $r['ip'] ?? 'sem IP',
                $r['serie'] !== null ? ' | ' . $r['serie'] : ''
            );
            $arms[] = '/* ' . $descritor . ' */' . "\n    SELECT "
                . lit($r['tipo_equipamento']) . ' AS tipo_eq, '
                . lit($r['tipo_camera']) . ' AS tipo_cam, '
                . lit($r['status']) . ' AS status, '
                . lit($r['regiao']) . ' AS regiao, '
                . lit($r['local_nome']) . ' AS local_nome, '
                . lit($r['secretaria']) . ' AS secretaria, '
                . lit($r['marca']) . ' AS marca, '
                . lit($r['modelo']) . ' AS modelo, '
                . lit($r['patrimonio']) . ' AS patrimonio, '
                . lit($r['serie']) . ' AS serie, '
                . lit($r['ip']) . ' AS ip, '
                . lit($r['transmissao']) . ' AS transmissao, '
                . lit($r['origem_link']) . ' AS origem_link, '
                . lit($r['inscricao']) . ' AS inscricao, '
                . lit($r['data_instalacao'], 'date') . ' AS data_instalacao, '
                . lit($r['obs']) . ' AS obs FROM DUAL';
        }

        return implode("\n    UNION ALL\n    ", $arms);
    }

    /**
     * Arms das linhas que precisam de tabela filha (tipo informado).
     *
     * @param string $filha camera|lpr|dvr
     */
    private function armsFilhas(string $filha): string
    {
        $matchEquipamento = '(SELECT e.id FROM equipamentos e
                        WHERE (e.ip <=> d.ip) AND (e.numero_serie <=> d.serie)
                          AND e.status_id = (SELECT s.id FROM status s WHERE s.nome = d.status)
                          AND e.deleted_at IS NULL
                        ORDER BY e.id DESC LIMIT 1)';
        $arms = [];
        foreach ($this->registros as $item) {
            $r = $item['dados'];
            if ($r['filha'] !== $filha) {
                continue;
            }
            if ($filha === 'camera' && $r['mosaico'] === null && $r['coordenadas'] === null) {
                continue;
            }
            $descritor = sprintf('linha %d: %s%s', $r['linha'], $r['local_nome'], $r['ip'] !== null ? ' | ' . $r['ip'] : '');
            $extra = '';
            if ($filha === 'camera') {
                $extra = ', ' . lit($r['mosaico'] !== null ? mb_substr($r['mosaico'], 0, 100) : null)
                    . ', ' . lit($r['coordenadas_raw'] ?? null)
                    . ', NULL'; // numero_ruas
            } elseif ($filha === 'dvr') {
                $extra = ', ' . lit($r['modelo'] !== null ? mb_substr($r['modelo'], 0, 80) : 'DESCONHECIDO')
                    . ', NULL, NULL'; // canais, armazenamento_tb
            }
            $arms[] = '/* ' . $descritor . ' */' . "\n    SELECT " . $matchEquipamento . $extra . ' FROM (SELECT '
                . lit($r['ip']) . ' AS ip, ' . lit($r['serie']) . ' AS serie, ' . lit($r['status']) . ' AS status'
                . ') d';
        }

        return implode("\n    UNION ALL\n    ", $arms);
    }

    /**
     * Gera o arquivo .sql completo.
     */
    public function gerar(string $csvPath, string $sqlPath): void
    {
        $this->lerCsv($csvPath);
        $locais = $this->montarLocais();

        $porTipo = [];
        $porFilha = ['camera' => 0, 'lpr' => 0, 'dvr' => 0, 'nenhuma' => 0];
        foreach ($this->registros as $item) {
            $t = $item['dados']['tipo_equipamento'];
            $porTipo[$t] = ($porTipo[$t] ?? 0) + 1;
            $porFilha[$item['dados']['filha'] ?? 'nenhuma']++;
        }
        ksort($porTipo);

        $qtdLocais = count($locais);
        $qtdEquip = count($this->registros);

        $out = [];
        $out[] = '-- =====================================================================';
        $out[] = '-- IMPORTAÇÃO DO INVENTÁRIO DE CÂMERAS (cameras.csv)';
        $out[] = '-- =====================================================================';
        $out[] = '-- Origem: ' . basename($csvPath) . ' (' . $qtdEquip . ' equipamentos, ' . $qtdLocais . ' locais)';
        $out[] = '-- Gerado por scripts/gerar_import_cameras_sql.php em ' . date('d/m/Y H:i');
        $out[] = '--';
        $out[] = '-- Execução no servidor:';
        $out[] = '--   mysql -u USUARIO -p cftv_gml < cameras-import.sql';
        $out[] = '--';
        $out[] = '-- Idempotente: reexecutar não duplica equipamentos (guarda por ip + nº de';
        $out[] = '-- série + status + local) nem locais (guarda por nome + secretaria).';
        $out[] = '-- Tabelas filhas usam INSERT IGNORE (chave = equipamento_id).';
        $out[] = '--';
        $out[] = '-- Colunas do CSV não mapeadas:';
        $out[] = '--   CONTA ALARME     -> descritiva (endereço do sensor), sem contas numéricas';
        $out[] = '--   DATA ATUALIZAÇÃO -> sem campo equivalente (updated_at é automático)';
        $out[] = '--';
        $out[] = '-- Equipamentos por tipo: ' . implode(', ', array_map(
            fn($k, $v) => $k . '=' . $v,
            array_keys($porTipo),
            $porTipo
        ));
        $out[] = '-- Tabelas filhas: camera=' . $porFilha['camera'] . ', lpr=' . $porFilha['lpr'] . ', dvr=' . $porFilha['dvr'];
        $out[] = '-- =====================================================================';
        $out[] = '';
        $out[] = 'USE cftv_gml;';
        $out[] = 'SET NAMES utf8mb4;';
        $out[] = 'SET CHARACTER SET utf8mb4;';
        $out[] = '';
        $out[] = '-- Auditoria: preenche changed_by/origem nos triggers do schema.';
        $out[] = "SET @app_user_id = 1, @app_origem = 'importacao-cameras.csv';";
        $out[] = '';
        $out[] = 'START TRANSACTION;';
        $out[] = '';

        // --- 1. Catálogos novos -------------------------------------------------
        $out[] = '-- =====================================================================';
        $out[] = '-- 1. CATÁLOGOS AUSENTES';
        $out[] = '-- =====================================================================';
        $simples = [
            'tipos_equipamento' => 'tipos_equipamento (nome)',
            'regioes' => 'regioes (nome)',
            'tipos_locais' => 'tipos_locais (nome)',
            'marcas' => 'marcas (nome)',
            'transmissoes' => 'transmissoes (tipo)',
        ];
        foreach ($simples as $catalogo => $descricao) {
            if (empty($this->novosCatalogos[$catalogo])) {
                $out[] = "-- {$descricao}: nenhum valor novo necessário.";
                $out[] = '';
                continue;
            }
            $valores = array_map(fn($v) => '(' . lit($v) . ')', array_keys($this->novosCatalogos[$catalogo]));
            $coluna = $catalogo === 'transmissoes' ? 'tipo' : 'nome';
            $out[] = "INSERT IGNORE INTO {$catalogo} ({$coluna}) VALUES";
            $out[] = '    ' . implode(', ', $valores) . ';';
            $out[] = '';
        }

        if (!empty($this->novosCatalogos['secretarias'])) {
            $valores = array_map(fn($v) => '(' . lit($v) . ', ' . lit($v) . ', 1)', array_keys($this->novosCatalogos['secretarias']));
            $out[] = 'INSERT IGNORE INTO secretarias (nome, sigla, tipo_id) VALUES';
            $out[] = '    ' . implode(', ', $valores) . ';';
            $out[] = '';
        }

        if (!empty($this->novosCatalogos['origem_link'])) {
            $valores = array_map(fn($v) => '(' . lit($v) . ', ' . lit($v) . ')', array_keys($this->novosCatalogos['origem_link']));
            $out[] = 'INSERT IGNORE INTO origem_link (nome, inscricao) VALUES';
            $out[] = '    ' . implode(', ', $valores) . ';';
            $out[] = '';
        }

        if ($this->modelosNovos !== []) {
            $out[] = '-- Modelos ainda ausentes do catálogo (tipo + marca + nome).';
            $out[] = 'INSERT IGNORE INTO catalogo_modelos (tipo_equipamento_id, marca_id, nome)';
            $out[] = 'SELECT te.id, m.id, d.nome';
            $out[] = '  FROM (';
            $arms = [];
            foreach ($this->modelosNovos as $chave => $nomeOriginal) {
                [$tipoEq, $marca] = explode('|', $chave);
                $arms[] = '    SELECT ' . lit($tipoEq) . ' AS tipo_eq, ' . lit($marca) . ' AS marca, '
                    . lit($nomeOriginal) . ' AS nome FROM DUAL';
            }
            $out[] = implode("\n    UNION ALL\n", $arms);
            $out[] = '  ) d';
            $out[] = '  JOIN tipos_equipamento te ON te.nome = d.tipo_eq';
            $out[] = '  JOIN marcas m ON m.nome = d.marca;';
            $out[] = '';
        }

        // --- 2. Locais ----------------------------------------------------------
        $out[] = '-- =====================================================================';
        $out[] = '-- 2. LOCAIS (' . $qtdLocais . ' endereços de instalação)';
        $out[] = '-- =====================================================================';
        $out[] = 'INSERT INTO locais (nome, tipo_local_id, regiao_id, secretaria_id, latitude, longitude, tem_camera)';
        $out[] = 'SELECT d.nome, tl.id, rg.id, sec.id, d.lat, d.lon, 0';
        $out[] = '  FROM (';
        $out[] = '    ' . $this->armsLocais($locais);
        $out[] = '  ) d';
        $out[] = '  LEFT JOIN tipos_locais tl ON tl.nome = d.tipo_local';
        $out[] = '  LEFT JOIN regioes rg ON rg.nome = d.regiao';
        $out[] = '  LEFT JOIN secretarias sec ON sec.sigla = d.secretaria';
        $out[] = ' WHERE NOT EXISTS (';
        $out[] = '       SELECT 1 FROM locais l';
        $out[] = '        WHERE l.nome = d.nome';
        $out[] = '          AND (l.secretaria_id <=> sec.id)';
        $out[] = '          AND l.deleted_at IS NULL';
        $out[] = '  );';
        $out[] = '';

        // --- 3. Equipamentos ----------------------------------------------------
        $out[] = '-- =====================================================================';
        $out[] = '-- 3. EQUIPAMENTOS (' . $qtdEquip . ' registros)';
        $out[] = '-- =====================================================================';
        $out[] = 'INSERT INTO equipamentos (';
        $out[] = '    tipo_equipamento_id, tipo_camera_id, status_id, regiao_id, local_id, secretaria_id,';
        $out[] = '    marca_id, modelo_id, patrimonio, numero_serie, ip, transmissao_id, origem_link_id,';
        $out[] = '    inscricao, data_instalacao, observacao';
        $out[] = ')';
        $out[] = 'SELECT te.id, tc.id, st.id, rg.id, lc.id, sec.id, mc.id, cm.id,';
        $out[] = '       d.patrimonio, d.serie, d.ip, tr.id, ol.id, d.inscricao, d.data_instalacao, d.obs';
        $out[] = '  FROM (';
        $out[] = '    ' . $this->armsEquipamentos();
        $out[] = '  ) d';
        $out[] = '  JOIN tipos_equipamento te ON te.nome = d.tipo_eq';
        $out[] = '  JOIN status st ON st.nome = d.status';
        $out[] = '  LEFT JOIN tipo_cameras tc ON tc.nome = d.tipo_cam';
        $out[] = '  LEFT JOIN regioes rg ON rg.nome = d.regiao';
        $out[] = '  LEFT JOIN secretarias sec ON sec.sigla = d.secretaria';
        $out[] = '  LEFT JOIN marcas mc ON mc.nome = d.marca';
        $out[] = '  LEFT JOIN catalogo_modelos cm ON cm.tipo_equipamento_id = te.id AND cm.marca_id = mc.id AND cm.nome = d.modelo';
        $out[] = '  LEFT JOIN transmissoes tr ON tr.tipo = d.transmissao';
        $out[] = '  LEFT JOIN origem_link ol ON ol.nome = d.origem_link';
        $out[] = '  LEFT JOIN (SELECT nome, MIN(id) AS id FROM locais WHERE deleted_at IS NULL GROUP BY nome) lc';
        $out[] = '    ON lc.nome = d.local_nome';
        $out[] = ' WHERE NOT EXISTS (';
        $out[] = '       SELECT 1 FROM equipamentos e';
        $out[] = '        WHERE (e.ip <=> d.ip)';
        $out[] = '          AND (e.numero_serie <=> d.serie)';
        $out[] = '          AND e.status_id = st.id';
        $out[] = '          AND (e.local_id <=> lc.id)';
        $out[] = '          AND e.deleted_at IS NULL';
        $out[] = '  );';
        $out[] = '';

        // --- 4. Tabelas filhas --------------------------------------------------
        $out[] = '-- =====================================================================';
        $out[] = '-- 4. TABELAS FILHAS';
        $out[] = '-- =====================================================================';

        $filhas = [
            'camera' => [
                'tabela' => 'equipamentos_camera',
                'colunas' => 'equipamento_id, mosaico, coordenadas, numero_ruas',
                'extraInsert' => ', NULL',
            ],
            'lpr' => [
                'tabela' => 'equipamentos_lpr',
                'colunas' => 'equipamento_id',
                'extraInsert' => '',
            ],
            'dvr' => [
                'tabela' => 'equipamentos_dvr',
                'colunas' => 'equipamento_id, modelo, canais, armazenamento_tb',
                'extraInsert' => ', NULL, NULL',
            ],
        ];
        foreach ($filhas as $filha => $info) {
            $qtd = $porFilha[$filha];
            if ($qtd === 0) {
                $out[] = "-- {$info['tabela']}: nenhum registro.";
                $out[] = '';
                continue;
            }
            $out[] = "-- {$info['tabela']} (" . $qtd . ' registros)';
            $out[] = 'INSERT IGNORE INTO ' . $info['tabela'] . ' (' . $info['colunas'] . ')';
            $out[] = $this->armsFilhas($filha) . ';';
            $out[] = '';
        }

        // --- 5. Ajustes finais --------------------------------------------------
        $out[] = '-- =====================================================================';
        $out[] = '-- 5. AJUSTES';
        $out[] = '-- =====================================================================';
        $out[] = "-- Locais com câmera/LPR passam a constar tem_camera = 1.";
        $out[] = 'UPDATE locais l';
        $out[] = '   SET l.tem_camera = 1';
        $out[] = ' WHERE l.tem_camera = 0';
        $out[] = '   AND EXISTS (';
        $out[] = '       SELECT 1 FROM equipamentos e';
        $out[] = '         JOIN tipos_equipamento te ON te.id = e.tipo_equipamento_id';
        $out[] = '        WHERE e.local_id = l.id';
        $out[] = '          AND e.deleted_at IS NULL';
        $out[] = "          AND te.nome IN ('CAMERA', 'LPR')";
        $out[] = '   );';
        $out[] = '';
        $out[] = 'COMMIT;';
        $out[] = '';
        $out[] = '-- =====================================================================';
        $out[] = '-- FIM DA IMPORTAÇÃO';
        $out[] = '-- =====================================================================';
        $out[] = '';

        $conteudo = implode("\n", $out);
        if ($sqlPath === '-') {
            // Saída no stdout: permite redirecionar para um arquivo do host
            // quando o gerador roda dentro do container
            // (docker exec -i app php gerar.php --out=- > cameras-import.sql).
            fwrite(STDOUT, $conteudo);

            return;
        }
        if (file_put_contents($sqlPath, $conteudo) === false) {
            throw new RuntimeException("Falha ao escrever: {$sqlPath}");
        }
    }

    public function resumo(): void
    {
        $this->log("\n=== Resumo da geração ===");
        $this->log('Registros de equipamento: ' . count($this->registros));
        $this->log('Linhas duplicadas ignoradas: ' . ($this->contadores['duplicadas'] ?? 0));
        if ($this->avisos !== []) {
            $this->log('Avisos (' . count($this->avisos) . '):');
            foreach (array_slice($this->avisos, 0, 10) as $aviso) {
                $this->log('  ' . $aviso);
            }
        }
        if ($this->novosCatalogos !== []) {
            $this->log('Catálogos a criar:');
            foreach ($this->novosCatalogos as $catalogo => $valores) {
                $this->log("  {$catalogo}: " . implode(', ', array_keys($valores)));
            }
        }
        if ($this->modelosNovos !== []) {
            $this->log('  catalogo_modelos: ' . implode(', ', array_values($this->modelosNovos)));
        }
    }

    /** Escreve no stderr (mantém o stdout limpo para o SQL). */
    private function log(string $texto): void
    {
        if (defined('STDERR')) {
            fwrite(STDERR, $texto . "\n");

            return;
        }
        echo $texto . "\n";
    }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
$csvDefault = __DIR__ . '/../config/DB/private/cameras.csv';
$sqlDefault = __DIR__ . '/../config/DB/private/cameras-import.sql';
$csv = $csvDefault;
$sql = $sqlDefault;
foreach (array_slice($argv, 1) as $arg) {
    if (preg_match('/^--(file|out)=(.+)$/', $arg, $m) !== 1) {
        echo "Uso: php scripts/gerar_import_cameras_sql.php [--file=CSV] [--out=SQL]\n";
        exit(1);
    }
    if ($m[1] === 'file') {
        $csv = $m[2];
    } else {
        $sql = $m[2];
    }
}

if (!is_file($csv)) {
    fwrite(STDERR, "CSV não encontrado: {$csv}\n");
    exit(1);
}

$gerador = new GerarImportCamerasSql();
$gerador->gerar($csv, $sql);
$gerador->resumo();
if ($sql !== '-') {
    fwrite(STDERR, "\nSQL gerado: {$sql}\n");
}