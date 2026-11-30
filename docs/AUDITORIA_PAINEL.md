# Auditoria do Painel de Administração

## Contexto

Câmeras e alarmes já possuíam telas de auditoria exclusivas
(`?page=auditoria_cameras` e `?page=auditoria_alarmes`). O painel de
administração, porém, só oferecia o link para a auditoria de câmeras, e as
tabelas lookup editáveis em `?page=admin_tabelas` não tinham triggers de
auditoria — com exceção de `secretarias`.

Esta entrega adiciona uma visão única para os itens do painel e fecha a lacuna
de registro das tabelas lookup.

## Cobertura

| Entidade | Origem do registro | Tela |
| -------- | ------------------ | ---- |
| `secretarias` | trigger `trg_secretarias_*` | Auditoria do Painel |
| `usuarios` | trigger `trg_usuarios_*` | Auditoria do Painel |
| `locais` | triggers `trg_locais_*` + `auditEvent` na exclusão | Auditoria do Painel |
| `regioes` | trigger criada na migration `2026_11_30_000000` | Auditoria do Painel |
| `tipos_locais` | trigger criada na migration `2026_11_30_000000` | Auditoria do Painel |
| `tipos_equipamento` | trigger criada na migration `2026_11_30_000000` | Auditoria do Painel |
| `tipos_secretaria` | trigger criada na migration `2026_11_30_000000` | Auditoria do Painel |
| `marcas` | trigger criada na migration `2026_11_30_000000` | Auditoria do Painel |
| `status` | trigger criada na migration `2026_11_30_000000` | Auditoria do Painel |
| `equipamentos` | triggers existentes | Auditoria de Câmeras |
| `central_alarmes` / `alarmes_manutencoes` | triggers existentes | Auditoria de Alarmes |

Câmeras e alarmes continuam com telas próprias porque possuem filtros e
relações específicas (equipamento, central, manutenção). A Auditoria do Painel
oferece atalhos para elas.

## Acesso

- Página: `?page=auditoria_painel` — nível mínimo `admin`.
- Endpoint: `?page=api/api_auditoria_painel` — nível mínimo `admin`.
- O card de auditoria do painel só é exibido para administradores.

## Filtros disponíveis

- Período (`data_inicial` / `data_final`, aceita `YYYY-MM-DD` e `DD/MM/YYYY`).
- Operação (`INSERT`, `UPDATE`, `DELETE`).
- Entidade (`secretarias`, `usuarios`, `locais`, `regioes`, `tipos_locais`,
  `tipos_equipamento`, `tipos_secretaria`, `marcas`, `status`).
- Usuário (`usuario_id`).
- Registro (`registro_id`).
- Busca textual por nome/login do usuário, ID do registro e conteúdo JSON dos
  snapshots.

A API valida a entidade contra uma allowlist; valores desconhecidos são
ignorados e a consulta passa a considerar todas as entidades do painel.

## Registro do usuário

`resources/action_administracao.php` agora chama `enableAuditTriggers($db,
'web')` antes das alterações. Isso define `@app_user_id` e `@app_origem` na
conexão, usados pelos triggers para preencher `changed_by` e `origem` em
`auditoria_buffer`/`auditoria_eventos`.

Sem essa chamada, os triggers de `secretarias` já existentes gravavam
`changed_by = NULL`, e as novas tabelas repetiriam o problema.

## Migration

`database/migrations/2026_11_30_000000_add_audit_triggers_painel.php` cria, para
cada tabela lookup, os triggers:

- `trg_<tabela>_ai` (`INSERT`)
- `trg_<tabela>_au` (`UPDATE`)
- `trg_<tabela>_bd` (`DELETE`)

Os triggers gravam em `auditoria_buffer`; o event scheduler existente faz o
flush para `auditoria_eventos`. O `down` remove apenas os triggers criados por
esta migration.

## Arquivos

- `src/Auditoria/AuditoriaPainel.php` (regras de rótulo e resumo)
- `api/v2/api_auditoria_painel.php`
- `resources/auditoria_painel.php`
- `src/assets/js/auditoria_painel.ts`
- `src/assets/js/entries/auditoria-painel.ts`
- `src/assets/css/pages/auditoria_painel.css`
- `database/migrations/2026_11_30_000000_add_audit_triggers_painel.php`
- `resources/action_administracao.php`
- `accounts/administracao.php`
- `inc/pages.php`
- `inc/access_rules.php`
- `inc/navbar.php`
- `api/bootstrap-api.php`
- `vite.config.ts`
- `tests/Unit/AuditoriaPainelTest.php`

## Validação

- `php -l` nos arquivos PHP alterados: OK
- PHPUnit: 211 testes, 0 falhas (38 skips e 62 notices preexistentes)
- PHPStan: 0 erros
