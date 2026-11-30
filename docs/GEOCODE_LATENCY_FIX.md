# Correção de latência na geolocalização

Data: 2026-11-30  
Escopo: botão **Geo** (locais) e botão **Buscar** coordenadas (cadastro/edição de câmeras), API `api_geocode.php`.

## Sintoma

A busca de coordenadas demorava vários segundos e, no cadastro de câmeras, parecia "travar": um overlay global cobria a tela até a resposta chegar.

## Diagnóstico

| Causa | Evidência | Impacto |
| ----- | --------- | ------- |
| Provedores consultados sequencialmente | `api/v2/api_geocode.php` chamava Nominatim e, em caso de falha, Photon | Pior caso ≈ 24s (12s + 12s) |
| Overlay global no cadastro de câmeras | `showLoading(true)` em `cadastro_cameras.ts` | Tela inteira bloqueada durante a espera |
| Timeout do cliente muito alto | `fetchWithTimeout` padrão: 30s | Usuário esperava sem feedback por muito tempo |
| Chave de cache frágil | `strtolower(trim($query))` | Variações de acento/espaço/pontuação geravam miss |
| Sem cache negativo | Endereços não encontrados não eram gravados | Toda nova tentativa repetia a busca lenta |
| Limpeza do `geocode_cache` dependia de APCu | `DELETE` dentro do bloco APCu | Sem APCu, linhas antigas nunca eram removidas |

Medições informais no ambiente de análise: Nominatim ≈ 6s, Photon ≈ 11s por requisição.

## Correções aplicadas

### 1. UI não bloqueante

- `src/assets/js/cadastro_cameras.ts`: a geocodificação usa `setGeoLoading()`, que apenas desabilita o botão **Buscar** e mostra um spinner nele. O overlay global (`showLoading`) continua reservado para submit/finalização.
- `src/assets/js/utils/locais-utils.ts`: mantido o padrão de spinner somente no botão **Geo**; ajustado o timeout da requisição.

### 2. Menor tempo de resposta

- `api/v2/api_geocode.php`: Nominatim e Photon passaram a ser consultados **em paralelo** com `curl_multi_*`. O tempo total passa a ser o do provedor mais lento, não a soma.
- Timeouts do servidor: `CONNECTTIMEOUT = 3s`, `TIMEOUT = 10s` por provedor (antes 5s/12s).
- Timeouts do cliente: `15s` em `cadastro_cameras.ts` e `locais-utils.ts` (antes 30s).

### 3. Cache com normalização e resultado negativo

- Chave: `sha256` do endereço normalizado (minúsculas, sem acentos, sem pontuação, espaços colapsados). `RÚA BAHIA`, `rua bahia` e `rua  bahia` produzem o mesmo hash.
- Normalização usa `Normalizer::FORM_D` quando `intl` está disponível; há fallback com tabela de acentos para ambientes sem `intl`.
- Ordem de leitura: APCu → tabela `geocode_cache` → provedores externos.
- TTLs: **30 dias** para coordenadas válidas e **1 hora** para "não encontrado".
- Falhas de rede/HTTP não são gravadas como "não encontrado" — apenas respostas válidas dos provedores alimentam o cache negativo.
- A limpeza de registros com mais de 30 dias (`DELETE ... LIMIT 500`) agora roda mesmo sem APCu.

## Validação

| Verificação | Resultado |
| ----------- | --------- |
| `php -l` nos arquivos PHP alterados | OK |
| `npx tsc --noEmit` | OK |
| `npm test` | 16 arquivos, 109 testes aprovados |
| `npm run build` | OK |
| PHPUnit (com `DB_*` via variável de ambiente) | 198 testes, 0 falhas (38 skips e notices preexistentes) |
| Teste isolado de cache (hit positivo, negativo ativo, negativo expirado) | OK |
| Teste real de geocodificação com cache vazio | Sucesso em **6,46s** |
| User-Agent padrão/override via `appEnv()` | OK |

Observação: PHPUnit depende de `/etc/sigmon/.env`; para execução local foi usado `DB_HOST/DB_NAME/DB_USER/DB_PASS` via variável de ambiente.

## Impacto esperado

- Cache miss: pior caso de ~24s para ~10s (medição real: 6,46s).
- Cache hit: resposta praticamente imediata (APCu) ou com uma consulta indexada ao banco.
- Endereço não encontrado: resposta imediata por até 1 hora.
- Cadastro de câmeras: formulário permanece utilizável durante a busca.

## Pendências resolvidas (complemento)

1. **Rate limit por usuário:** `api/bootstrap-api.php` passou a usar `geocode:u:<id>` quando há usuário na sessão, com fallback para `geocode:ip:<ip>` em acessos sem login. Users atrás do mesmo NAT não dividem mais a cota de 5 req/min.
2. **Debounce do CEP:** `initBuscarCep` aguarda 400ms após a digitação de um CEP completo e só consulta enquanto o campo está selecionado. O `blur` apenas cancela a busca pendente — não dispara consulta, não mostra aviso e não rouba o foco (o que impedia copiar/colar o nome do local). O botão **Buscar CEP** continua forçando a consulta e avisando quando o CEP é inválido, sem mudar o foco. Clicar em **Geo** cancela a busca pendente/requisição em andamento, e a reconsulta só ocorre se o CEP mudou.
3. **User-Agent com contato:** `config/app.php` define `EXTERNAL_HTTP_USER_AGENT`, configurável por `SIGMON_GEOCODE_CONTACT` ou `SIGMON_GEOCODE_USER_AGENT`. O padrão é `sigmon/1.0 (https://github.com/defesatecnologia-lang/sigmon)`. O mesmo identificador é usado por `api_geocode.php` e `api_cep_lookup.php`.

Variáveis adicionadas em `.env.example`, `.env.prod.example`, `docker-compose.prod.yml` e `docs/DEPLOY.md`. Nenhuma migration é necessária.

## Arquivos alterados

- `api/bootstrap-api.php`
- `api/v2/api_geocode.php`
- `api/v2/api_cep_lookup.php`
- `config/app.php`
- `docker-compose.prod.yml`
- `.env.example`
- `.env.prod.example`
- `docs/DEPLOY.md`
- `docs/GEOCODE_LATENCY_FIX.md` (este documento)
- `src/assets/js/cadastro_cameras.ts`
- `src/assets/js/utils/locais-utils.ts`
- `tests/Js/locais-utils.test.ts`
- `tests/Unit/RateLimiterTest.php`
- `docs/PERFORMANCE_REPORT.md`
