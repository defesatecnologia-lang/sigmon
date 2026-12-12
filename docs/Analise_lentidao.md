Análise de lentidão — troca de páginas e relatórios
Método: revisão estática do código (não há instância/DB rodando neste ambiente para medir tempos reais — docker ps vazio, porta 3306 sem listener). Os números abaixo são contagens de statements/requisições no código, não milissegundos medidos. Há um relatório anterior (docs/PERFORMANCE_REPORT.md, ago/2026) que conclui "performance boa por construção" — ele não considerou boot por requisição, lock de sessão, APCu por processo nem imagens; os achados abaixo divergem dele nesses pontos.
Diagnóstico em uma frase
Não é uma query lenta isolada: é custo fixo alto em toda requisição (boot PHP + sessão + migrations + rate-limit em DB), multiplicado por uma arquitetura MPA (reload completo a cada clique) com requisições extras em background competindo pelo mesmo lock de sessão — e um cache APCu que, na prática, quase não acerta.
1. Boot por requisição (o maior custo fixo)
Toda página e toda chamada de API executam, antes do trabalho real:
Etapa	Statements SQL	Onde
SET time_zone (nova conexão PDO a cada request, ATTR_PERSISTENT=false)	1	config/database.php:56,68,126
runAutoMigrate(): CREATE TABLE IF NOT EXISTS migrations ×2, GET_LOCK, SELECT migrations, RELEASE_LOCK (+ glob() no disco)	5	inc/auto_migrate.php:38-93, database/runner.php:42-103
Sessão única: SELECT 1 FROM user_sessions + SELECT da sessão válida	2	inc/single_session.php:35-48,157
API apenas: auto-migrate roda de novo (o public/index.php:19-20 já rodou; api/bootstrap-api.php:22 repete)	+5	public/index.php, api/bootstrap-api.php
API apenas: setUserContext = 2× SET @app_... (só necessário em escrita, p/ triggers de auditoria)	2	api/bootstrap-api.php:286-289, config/database.php:160-164
API apenas: RateLimiter em DB = probe SELECT 1 FROM rate_limits + SELECT + INSERT ... ON DUPLICATE KEY	3	src/Api/RateLimiter.php:294-321,346-398
Total contado: ~9 statements de overhead antes de uma página HTML renderizar qualquer coisa útil; ~18–20 numa chamada de API (relatório incluso), sendo ~18 só de overhead mesmo com hit de cache no endpoint. O SIGMON_AUTO_MIGRATE=0 existe como válvula (inc/auto_migrate.php:44-50), mas não está setado em nenhum compose/.env — o padrão é ligado sempre.
2. Lock de sessão serializa o próprio usuário
session_start() (inc/security.php:31, handler em arquivo) trava a sessão até o session_write_close(). Em GETs ele só fecha tarde (lista writeCloseEndpoints em api/bootstrap-api.php:277-295 não cobre manutencao_*, auditoria_alarmes, session_check, renovar_sessao...). Pior: o inc/footer.php:358 chama handleUserActivity() no DOMContentLoaded → POST renovar_sessao em toda navegação (o throttle de 30s é em memória da página, zera a cada reload), disputando o lock e um worker PHP-FPM com o fetch de dados da própria página (dashboard/relatório). Some session_check a cada 30s (inc/footer.php:366-392) e, na home, polling do dashboard a cada 30s (src/assets/js/home_dashboard.ts:199-206).
3. APCu por processo = cache que quase não funciona
Em PHP-FPM/Apache prefork, o APCu é por processo filho. O Dockerfile.nginx não altera o pool default (pm dinâmico, 5 children), então um entry gravado pelo child A é invisível para B–E: hit rate ≈ 1/5, com TTLs curtos por cima (dashboard 60s, relatórios 60s, notif_count 5s, session_valid 5s). Isso afeta todos os caches "existentes": api_dashboard.php:15-20,217-219, relatórios, lookups (300s), etc. (apc.shm_size=32M também é pequeno.)
4. Troca de página (frontend)
- MPA sem SPA/prefetch: cada clique = documento HTML completo via public/index.php → boot do item 1 + navbar (que faz COUNT(*) de notificações não lidas em toda página supervisor/admin: inc/navbar.php:67-76, cache APCu de 5s por processo) + footer com SW.
- CSS render-blocking em toda página: Bootstrap 106K + FontAwesome 81K + main 22K (~210K raw; inc/header.php:15-29), mitigado por brotli e cache immutable de 1 ano após a primeira visita.
- JS global: bootstrap-js 81K + bundle main importando 8 chunks (incl. file-upload, manutencao-utils, dashboard-charts) em toda página, até login (src/assets/js/main.ts, inc/header.php:59-67). Chart.js (207K) está corretamente isolado só na home.
- Imagens do layout gigantescas (achado prático mais barato de corrigir): logo da navbar 1,5 MB / 2172px exibida a 40px de altura; logo do rodapé 1,0 MB exibida a 28px; banner da home 1,5 MB exibido a 88px. Primeira visita baixa ~2,5–4 MB só de logos (public/images/logo_sigmon.png, Logotipo.png, Logo_banner_sigmon.png).
- Service Worker: registro + update() a cada load (inc/header.php:72-78) e precache de install com 57 URLs / ~1,07 MB; navegação é sempre network-only (correto p/ frescor, não ajuda a velocidade).
5. Relatórios
- Cliente anula o cache HTTP: relatorios.ts:80-83 usa cache: 'no-store' + &_t=Date.now() — o Cache-Control: private, max-age=10 do servidor (api/bootstrap-api.php:202) nunca é aproveitado (padrão repetido em manutenção/lista).
- Query de câmeras: COUNT(*) + SELECT com 13 LEFT JOINs, ORDER BY data_instalacao DESC LIMIT 50 OFFSET (api/v2/api_relatorios_cameras.php:87-167). Índices são razoáveis (idx_equip_data_instalacao etc.), mas paginação por OFFSET degrada em páginas profundas e a busca e.ip LIKE '%termo%' (placeholder do campo é "IP do equipamento") não usa índice → full scan.
- Página do relatório busca todos os locais sem cache (LocaisService::getAllLocais, src/Services/LocaisService.php:147-151) e embute a lista inteira como JSON no HTML (resources/relatorios_cameras.php:15,28); getRegioesList() também não tem cache (LookupService.php:116-120) — só status tem.
- Relatório de alarmes usa api_alarmes.php, que faz 2 lookups (status/regiao por nome) antes de consultar o cache APCu.
- Payload traz ~40 campos/linha mesmo com colunas ocultadas pelo usuário (ocultação é só classe CSS no cliente, relatorios.ts:356-384).
6. Home/dashboard
api_dashboard.php executa 9 queries sequenciais — vários GROUP BY sobre equipamentos/central_alarmes/equipamentos_manutencoes inteiros (linhas 53–201) — a cada carga e a cada refresh de 30s, com cache APCu por processo (item 3). É provavelmente o endpoint mais pesado em tempo real. Observação de corretude: a chave dashboard:{secretaria_id} não inclui o nível de acesso, mas as queries só aplicam escopo para nível user — admin com secretaria_id = X pode popular a chave que um usuário user da secretaria X lê.
7. Infra (prod)
Container app com 1 CPU / 1 GB e FPM default de 5 children (docker-compose.prod.yml), MySQL com teto próprio de 1 CPU; o log_format do nginx (docker/nginx.conf:16-18) não registra $request_time/$upstream_response_time — hoje nem dá para medir pela log. Em dev, Apache + bind mount (WSL2) + Xdebug habilitado na imagem (Dockerfile:98-100) adicionam latência própria que não existe em prod.
Ordem recomendada de correção
Quick wins (horas, sem mudar arquitetura):
1. SIGMON_AUTO_MIGRATE=0 em prod (migration no deploy) + guard de instância única por request — elimina ~10 statements das APIs.
2. Redimensionar logos p/ WebP ~240px (navbar/footer/banner) — corta MBs da primeira visita.
3. Remover &_t=/no-store dos GETs de relatório e deixar o Cache-Control do servidor valer.
4. session_write_close() cedo nos GETs read-only (listas de writeCloseEndpoints ampliada) e renovar_sessao só após atividade real, não no load.
5. setUserContext só em métodos de escrita; TTL de session_valid 5s→120s.
Médio prazo:
6. Redis/Memcached compartilhado substituindo APCu (dashboard, relatórios, lookups, rate-limit, session_valid) — sem isso, todo cache atual é loteria entre processes. RateLimiter sair do MySQL.
7. Dashboard: consolidar 9 queries → 2–3 ou cache compartilhado com TTL maior; corrigir a chave sem nível.
8. Relatório: autocomplete de locais sob demanda (não embutir todos no HTML), cache em getRegioesList/getAllLocais, projeção de colunas no servidor, busca de IP exata/prefixo, keyset pagination se o OFFSET pesar.
Estrutural: navegação parcial tipo SPA/Turbo com prefetch das páginas do menu — é o que realmente elimina o custo do item 1+4 a cada clique.
Para confirmar com medição (antes/depois de cada item): curl -w '%{time_total} %{size_download}' na página HTML vs api_relatorios_cameras, waterfall do DevTools (esperar ver renovar_sessao serializando com o fetch de dados), EXPLAIN no SELECT do relatório com LIKE '%...%', e ligar $upstream_response_time no nginx + slow log do MySQL.
Se quiser, implemento os quick wins (1–5) — são mudanças localizadas em api/bootstrap-api.php, public/index.php, inc/footer.php e nas imagens, com ganho mensurável imediato.

---

## Correções aplicadas (2026-12-12)

Quick wins 1–5 aplicados, mais itens de baixo risco do médio prazo:

1. **Auto-migrate:** guard por request em `runAutoMigrate()` (`inc/auto_migrate.php`) — a API não paga mais o boot duplicado de `public/index.php` + `api/bootstrap-api.php`. Em prod, `SIGMON_AUTO_MIGRATE=0` (`docker-compose.prod.yml`) e as migrations rodam 1× no startup do container (`docker/nginx-entrypoint.sh` → `php database/migrate.php`, não-fatal com log). Dev continua com auto-migrate ligado.
2. **Imagens:** logos otimizados para WebP com cache-busting no nome — `logo_sigmon-384.webp` (1,5 MB → 28 KB), `Logotipo-256.webp` (1,0 MB → 11 KB), `Logo_banner_sigmon-768.webp` (1,5 MB → 81 KB), `tela_fundo-640.webp` (950 KB → 66 KB). Referências em `inc/navbar.php`, `inc/footer.php`, `resources/home.php`, `auth/login.php` (com width/height p/ evitar CLS). Os PNGs originais foram mantidos apenas para a referência no README.
3. **Relatório de câmeras:** removidos `&_t=Date.now()` e `cache: 'no-store'` (`src/assets/js/relatorios.ts`) — vale o `Cache-Control: private, max-age=10` do servidor.
4. **Sessão:** `manutencao_cameras`, `manutencao_alarmes` e `auditoria_alarmes` entraram em `writeCloseEndpoints` (`api/bootstrap-api.php`); `inc/footer.php` não dispara mais `renovar_sessao` no load (o carregamento da página já atualiza `ultimo_acesso`; renovação só na 1ª atividade real).
5. **setUserContext** só em métodos de escrita (GETs de leitura não pagam os 2 `SET`s); TTL do cache `session_valid` 5s → 60s, com a invalidação corrigida para varrer o prefixo `session_valid:{id}:` (o delete anterior sem o sufixo do hash nunca casava com as chaves reais).
6. **Caches adicionados:** `getRegioesList()` (APCu 300s, `LookupService`), `getAllLocais()` (APCu 300s + invalidação em create/update/softDelete, `LocaisService`), `notif_count` 5s → 60s (`NotificacaoService`), manifest do Vite no APCu validado por mtime (`inc/assets.php`).
7. **Dashboard:** chave de cache por escopo real (`dashboard:global` × `dashboard:sec:{id}`) — corrige o vazamento de payload global p/ usuário restrito da mesma secretaria.
8. **api_alarmes:** hit de cache APCu antes dos lookups de status/região por nome (a chave deriva dos inputs brutos + escopo).

Verificação: `php -l` limpo nos arquivos alterados, `sh -n`/shellcheck no entrypoint, `npm run build` OK, PHPUnit Unit 216/216 e Vitest 152/152. Testes Api/Integration exigem MySQL (indisponível neste ambiente) e não foram rodados.

### Pendente (exige decisão/infra, não aplicado)

- **Redis/Memcached compartilhado** substituindo o APCu por processo (dashboard, relatórios, lookups, rate-limit, `session_valid`) e tirar o `RateLimiter` do MySQL — maior ganho restante de backend, mas adiciona um serviço ao compose.
- Dashboard: consolidar as 9 queries agregadas / TTL maior com cache compartilhado.
- Relatório: autocomplete de locais sob demanda (hoje a lista inteira vai embutida no HTML, agora cacheada no servidor), projeção de colunas no servidor, busca de IP exata/prefixo, keyset pagination.
- Navegação parcial (SPA/Turbo) com prefetch — elimina o reload MPA a cada clique.
- Medição antes/depois em ambiente com DB (curl `-w`, `$upstream_response_time` no nginx, slow log).

---

## Rodada 2 (2026-12-12, ambiente dev dockerizado com massa de teste)

Aplicado sobre o ambiente `docker-compose.yml` com DB populado (10 mil equipamentos, 20 mil manutenções de equipamentos, 3 mil alarmes, 8 mil manutenções de alarmes, 400 locais — massa apenas no volume local, fora do repo):

1. **Migration `2026_12_12_120000_add_performance_indexes`**: índices `equipamentos(deleted_at, data_instalacao)` (relatório deixa de fazer filesort — confirmado via `EXPLAIN`), `equipamentos_manutencoes(data_hora)` e `alarmes_manutencoes(data_hora)` (dashboard). Aplicada automaticamente pelo auto-migrate do dev e pelo entrypoint em prod.
2. **Dashboard consolidado** (`api/v2/api_dashboard.php`): 9 queries → 6. Status/tipo/tipo_camera de equipamentos em 1 GROUP BY (agregação em PHP, shapes de saída idênticos); atrasadas+resolvidos+em_analise de alarmes em 1 varredura; subquery de "problemas" restrita aos equipamentos em MANUTENCAO (antes agrupava todas as manutenções). TTL do cache 60s → 300s.
3. **RateLimiter em GET via arquivo** (`api/bootstrap-api.php`): token bucket em `storage/ratelimit` (FS compartilhado + flock), eliminando probe+SELECT+INSERT no DB por request GET. Escrita segue no DB (sliding window).
4. **Relatório de câmeras**: busca por IP com cara de IP (só dígitos/pontos) vira prefixo `LIKE 'termo%'` usando `idx_equip_ip`; texto livre mantém substring. Autocomplete de locais sob demanda via `api_locais?q=` com debounce (250 ms) na página — removidos o `SELECT` de todos os locais e o atributo `data-locais` do HTML. `api_locais` passa a restringir por secretaria apenas o nível `user` (supervisor volta a ter acesso global, como no restante do sistema).
5. **nginx**: `log_format main` agora registra `rt=$request_time urt=$upstream_response_time`.

### Medições (dev local, máquina rápida, DB com massa acima — valores relativos)

| Chamada | Antes | Depois |
| --- | --- | --- |
| dashboard cold (miss) | ~483 ms | ~420 ms |
| dashboard warm (hit) | 50–140 ms | 20–41 ms |
| relatórios página 150 (`OFFSET 7450`) | ~211 ms | ~126 ms |
| relatórios pesquisa `10.5.` | ~72 ms | ~29 ms |

Equivalência validada: agregados do dashboard idênticos (stats/tipos/status — conferido via SQL e via API), conjunto de "problemas" idêntico nas duas direções (`EXCEPT` = 0/0; a ordem dos 5 primeiros difere só por empate de timestamp na massa seed), pesquisa `10.5.` com total e IPs idênticos (500).

Verificação: `php -l` limpo, `npm run build` OK, PHPUnit Unit 216/216, Vitest 152/152, smoke no ambiente dockerizado (login, home, relatórios, APIs, `renovar_sessao` POST).

### Ainda pendente

- ~~Redis/Memcached compartilhado~~ → aplicado na rodada 3 (abaixo).
- Projeção de colunas no servidor e keyset pagination nos relatórios.
- Navegação parcial (SPA/Turbo) com prefetch.

---

## Rodada 3 (2026-12-12) — Redis compartilhado

Objetivo: eliminar o APCu por processo (hit-rate ~1/N_workers) sem reescrever os ~107 pontos de uso de `apcu_*` em 16 arquivos.

**Desenho:**
- `App\Cache\SharedCache` (`src/Cache/SharedCache.php`): Redis quando `SIGMON_REDIS_HOST` configurado + extensão `redis`; sem Redis, degrada para no-op (miss), que é o comportamento que todos os chamadores já tratam. Valores serializados; `keys()` via `SCAN`.
- `src/Cache/apcu_polyfill.php`: se a extensão APCu **não** estiver carregada, define `apcu_fetch/store/delete/cache_info` sobre o `SharedCache`. Carregado via `files` do composer. Com APCu carregado, nada é definido (comportamento nativo antigo).
- **Dockerfiles**: `pecl install redis` no lugar de `apcu` (dev Apache e prod nginx/FPM) — o polyfill só atua sem o APCu, então ele NÃO é mais habilitado. Linhas `apc.*` do opcache.ini removidas.
- **Composes**: serviço `redis:7-alpine` (cache efêmero, `--save "" --appendonly no`); dev em `network_mode: host` com `SIGMON_REDIS_HOST=127.0.0.1`; prod só na rede `backend` (sem porta publicada), `SIGMON_REDIS_HOST=redis`, `depends_on: service_healthy`. `.env.prod.example` documenta as vars.

**Validação (ambiente dockerizado):**
- App sobe com `redis` e sem `apcu`; `apcu_store/fetch/cache_info` respondem via Redis (`sigmon:cache:*`).
- Degradação graciosa: com Redis parado, páginas seguem 200 (misses/no-op).
- Fluxo completo no Chromium (Playwright em container): login → home → relatórios (câmeras/alarmes) → controle → listar — **0 erros de console/página/rede**; Redis populado com `dashboard:global`, `rel_cameras:*`, `cameras:*`, `locais_all`, `lookup_*`, `notif_count:all`, `session_valid:*`, `vite_manifest`.
- PHPUnit Unit 216/216; PHPStan nível 5 zerado em `src/Cache` + arquivos tocados (stub mínimo de `Redis` em `phpstan-stubs.php`); `docker build --check` limpo nos dois Dockerfiles; `docker compose config` válido (dev e prod).

**Armadilha encontrada no caminho:** o cursor do `SCAN` do phpredis precisa iniciar em `null` (iniciar em `0` retorna `false`) — detalhe que o phpstan também exigiu tratar por helper tipado.

### Ainda pendente

- Projeção de colunas no servidor e keyset pagination nos relatórios.

---

## Rodada 4 (2026-12-12) — Navegação parcial (PJAX/Turbo-lite)

Implementa os critérios: histórico voltar/avançar, URLs diretas, autenticação/permissões no servidor, estados de loading, tratamento de erros e compatibilidade com formulários/downloads.

**Como funciona:**
- `public/index.php` [10]: com `X-Requested-With: PJAX`, responde **só o fragmento** da página (sem header/footer — layout persiste no cliente em `#app-main`, delimitado por `<main id="app-main">` em `inc/header.php`/`inc/footer.php`). Se a sessão caiu, envia `X-Pjax-Login: 1`.
- `src/assets/js/core/pjax.ts`: intercepta só cliques em `<a>` internos `?page=...` que sejam páginas de layout. **Não** intercepta formulários (POST continua navegação completa), `page=api/*` (downloads/anexos/exports), `action_*`/logout, `target=_blank`, modificadores de clique, âncoras da mesma página ou `[data-no-pjax]`. `pushState`/`popstate` com as mesmas URLs de sempre; falha de rede/HTTP ou resposta de login → fallback para navegação completa. Barra de progresso (CSS externo — CSP proíbe style attr) + `aria-busy`.
- **Snapshots de nós vivos**: voltar/avançar restaura o DOM real (sem reparse — reparse via `innerHTML` redispara o CSP nos atributos `style` de canvases/barras e perderia bitmaps), com scroll restaurado e `app:ready` redisparado.
- **Inicialização das páginas**: novo `utils/app-ready.ts` (`bindAppReady`) substitui o padrão `readyState/DOMContentLoaded` nas 18 folhas: roda na visita (load completo ou PJAX), uma vez por visita (guarda por `visitId`), e só na própria página (guarda `body.page-*`, pois callbacks de outras páginas também ouvem o evento). Scripts da página destino são reinseridos como clones com a **nonce do documento vivo** (a do documento buscado é outra; o próprio `DOMParser` já dispararia a violação — por isso o servidor manda fragmento e os `<style>` são extraídos antes do parse e reinseridos com a nonce atual).
- **SW**: requisições PJAX são network-only (nunca cacheia HTML autenticado); falha de rede responde 200 marcado `X-SW-Network-Error` (um 503 geraria "Failed to load resource" no console) e o cliente cai para navegação completa. Caches v14.
- **Corrida de sessão (causa-raiz)**: `renovar_sessao` não regenera mais o id a cada renovação — com PJAX/polling concorrentes, requests em voo com o cookie antigo recebiam 401 intermitente (sessão_check/API). Regeneração permanece onde importa (login, recuperação de senha); o `session_check` ganhou 1 retry após 1,2s como defesa residual. Intervalos de listagens/home ganharam guarda `body.page-*` (não poll fora da página) e limpeza de intervalo duplicado; `HomeDashboard.destroy()` agora destrói também os gráficos (`ChartManager.destroyAll`).

**Validação (Chromium em container, 2 rodadas consecutivas):** login por formulário completo → navegação PJAX sem reload (marker preservado) → init da página + autocomplete sob demanda → download CSV do relatório → voltar/avançar sem reload com init repetido → deep link direto → falha de rede simulada no fetch PJAX caindo para load completo → logout por formulário e voltar caindo no login do servidor. **0 erros inesperados de console/página/rede** nas duas rodadas. PHPUnit Unit 216/216, Vitest 152/152 (setup de `editar-cameras-busca` ajustado para a classe `page-*` no body, como no HTML real), `tsc --noEmit` limpo, builds OK.

### Ainda pendente

- Projeção de colunas no servidor e keyset pagination nos relatórios.
- Prefetch de links do menu (próximo passo natural sobre o PJAX).