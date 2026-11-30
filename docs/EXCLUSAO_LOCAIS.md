# Exclusão de locais com confirmação por senha

## Fluxo

1. Em `?page=listar_locais`, o botão de excluir (lixeira) leva a `?page=excluir_locais&id=<id>`.
2. A página `resources/excluir_locais.php` valida `id`, carrega o local com `LocaisService::getById()` (que ignora registros já excluídos), aplica `requererEscopoLocal()` e exibe nome/tipo/endereço.
3. O formulário exige a **senha do usuário logado**, além de `csrf_token` e `id`.
4. `resources/action_excluir_locais.php` valida CSRF, escopo, limite de tentativas, senha e então executa o soft delete em transação.

## Segurança

- Nível mínimo: `supervisor` (`inc/access_rules.php`), com `requererEscopoLocal($id)`.
- CSRF de uso único: `validateCsrfToken()` consome o token. Em caso de erro, a página de confirmação é recarregada e gera um novo token.
- Limite de 5 tentativas de senha a cada 15 minutos por sessão (`rate_limit_excluir_local`), no mesmo padrão de `accounts/action_alterar_senha.php`.
- A senha informada **nunca** é gravada em log ou auditoria; apenas o fato de a exclusão ter sido confirmada por senha, o usuário, o IP e o User-Agent.
- O `confirm()` inline da listagem foi removido (handlers inline são bloqueados pela CSP da aplicação).

## Auditoria

A exclusão gera dois registros complementares:

| Registro | Como é gravado | Finalidade |
| -------- | -------------- | ---------- |
| `UPDATE` em `locais` | trigger `trg_locais_au` sobre o soft delete, com `@app_user_id`/`@app_origem` definidos por `enableAuditTriggers($db, 'web')` | rastreia a mudança técnica de `deleted_at` |
| `DELETE` explícito | `auditEvent($db, 'locais', $id, 'DELETE', $antes, null, 'web')` | representa semanticamente a exclusão e guarda o snapshot anterior |

O snapshot `dados_antes` inclui os campos do local e um bloco `_auditoria` com `acao`, `confirmado_por`, `ip` e `user_agent`. A tabela `auditoria_eventos` não tem colunas próprias de IP/User-Agent, por isso esses dados ficam no JSON.

## Arquivos

- `resources/excluir_locais.php` (novo)
- `resources/action_excluir_locais.php`
- `resources/listar_locais.php`
- `inc/pages.php`
- `inc/access_rules.php`
- `tests/Unit/LocaisServiceTest.php`
- `tests/Unit/SecurityTest.php`

## Validação

- `php -l` nos arquivos PHP alterados: OK
- PHPUnit: 202 testes, 0 falhas (notices e skips preexistentes)
- PHPStan: 0 erros
