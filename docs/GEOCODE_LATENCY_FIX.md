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
| `php -l api/v2/api_geocode.php` | OK |
| `npx tsc --noEmit` | OK |
| `npm test` | 16 arquivos, 104 testes aprovados |
| `npm run build` | OK |
| `git diff --check` | OK |
| Teste isolado de cache (hit positivo, negativo ativo, negativo expirado) | OK |
| Teste real de geocodificação com cache vazio | Sucesso em **6,46s** |

Observação: PHPUnit não foi executado nesta máquina porque a configuração `/etc/sigmon/.env` não está disponível localmente.

## Impacto esperado

- Cache miss: pior caso de ~24s para ~10s (medição real: 6,46s).
- Cache hit: resposta praticamente imediata (APCu) ou com uma consulta indexada ao banco.
- Endereço não encontrado: resposta imediata por até 1 hora.
- Cadastro de câmeras: formulário permanece utilizável durante a busca.

## Pendências (não incluídas nesta correção)

1. Rate limit de geocode por IP (`5 req/min`) em redes NAT — avaliar chave por usuário.
2. `blur` do CEP dispara requisição simultânea ao clicar em **Geo** — avaliar debounce.
3. User-Agent `sigmon/1.0` — a política do Nominatim recomenda identificador com contato; considerar variável de configuração.

## Arquivos alterados

- `api/v2/api_geocode.php`
- `src/assets/js/cadastro_cameras.ts`
- `src/assets/js/utils/locais-utils.ts`
- `docs/PERFORMANCE_REPORT.md`
- `docs/GEOCODE_LATENCY_FIX.md` (este documento)
