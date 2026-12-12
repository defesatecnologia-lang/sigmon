#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${APP_DIR}/docker-compose.prod.yml"
APP_TAG="${1:-latest}"
HEALTH_TIMEOUT="${DEPLOY_HEALTH_TIMEOUT:-600}"
PULL_ATTEMPTS="${DEPLOY_PULL_ATTEMPTS:-5}"

fail() {
    echo "ERRO: $*" >&2
    exit 1
}

if [[ "$#" -gt 1 ]]; then
    fail "uso: $0 [latest|vMAJOR.MINOR.PATCH]"
fi

if [[ "$APP_TAG" != "latest" && ! "$APP_TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
    fail "tag inválida: ${APP_TAG}. Use 'latest' ou uma versão como v1.2.3."
fi

[[ -f "$COMPOSE_FILE" ]] || fail "docker-compose.prod.yml não encontrado em ${APP_DIR}."
[[ -f "${APP_DIR}/.env" ]] || fail ".env não encontrado em ${APP_DIR}."
command -v docker >/dev/null 2>&1 || fail "docker não encontrado no PATH."
docker compose version >/dev/null 2>&1 || fail "plugin 'docker compose' não encontrado."
[[ "$HEALTH_TIMEOUT" =~ ^[0-9]+$ ]] || fail "DEPLOY_HEALTH_TIMEOUT deve ser um número de segundos."
[[ "$PULL_ATTEMPTS" =~ ^[0-9]+$ && "$PULL_ATTEMPTS" -ge 1 ]] || fail "DEPLOY_PULL_ATTEMPTS deve ser um inteiro >= 1."

export APP_TAG
cd "$APP_DIR"

# Pull com retry/backoff: timeout TLS intermitente (ex.: auth.docker.io no
# 1o pull do redis:7-alpine) nao deve abortar o deploy na 1a tentativa.
pull_with_retry() {
    local service="$1" attempt=1 delay
    while (( attempt <= PULL_ATTEMPTS )); do
        if docker compose -f "$COMPOSE_FILE" pull "$service"; then
            return 0
        fi
        if (( attempt == PULL_ATTEMPTS )); then
            return 1
        fi
        delay=$((attempt * 10))
        echo "AVISO: pull de '${service}' falhou (tentativa ${attempt}/${PULL_ATTEMPTS}); tentando de novo em ${delay}s..." >&2
        sleep "$delay"
        attempt=$((attempt + 1))
    done
}

# Dependencias (db/redis): se a imagem ja existe local, nao bater no
# registry de novo (o Docker Hub pode estar lento/bloqueado na rede).
# So baixa quando ausente -- tipico no 1o deploy apos entrar servico novo.
ensure_dependency_image() {
    local service="$1" image
    image="$(docker compose -f "$COMPOSE_FILE" config --images "$service")"
    [[ -n "$image" ]] || fail "não foi possível resolver a imagem do serviço '${service}'."
    if docker image inspect "$image" >/dev/null 2>&1; then
        echo "==> Imagem local de '${service}' já presente (${image}); pulando pull"
        return 0
    fi
    echo "==> Baixando imagem da dependência '${service}' (${image})"
    pull_with_retry "$service" || fail "não foi possível baixar '${image}' (${service}) após ${PULL_ATTEMPTS} tentativas. Verifique a rede/DNS para o registry e rode o script de novo; o container atual não foi alterado."
}

echo "==> Baixando imagem SIGMON (${APP_TAG})"
pull_with_retry app || fail "não foi possível baixar a imagem do SIGMON (${APP_TAG}) após ${PULL_ATTEMPTS} tentativas; o container atual não foi alterado."

ensure_dependency_image db
ensure_dependency_image redis

echo "==> Atualizando o container"
# --pull never: imagens ja garantidas acima; o up nao deve ir ao registry.
docker compose -f "$COMPOSE_FILE" up -d --no-build --pull never app

APP_ID="$(docker compose -f "$COMPOSE_FILE" ps -q app | tr -d '\r\n')"
[[ -n "$APP_ID" ]] || fail "container app não foi criado."

echo "==> Aguardando container healthy (máx. ${HEALTH_TIMEOUT}s)"
ELAPSED=0
STATUS="starting"
while [[ "$ELAPSED" -lt "$HEALTH_TIMEOUT" ]]; do
    STATUS="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$APP_ID" 2>/dev/null || echo starting)"
    if [[ "$STATUS" == "healthy" ]]; then
        break
    fi
    if [[ "$STATUS" == "unhealthy" || "$STATUS" == "no-healthcheck" ]]; then
        docker compose -f "$COMPOSE_FILE" logs --tail=100 app >&2
        fail "container app ficou ${STATUS}."
    fi
    sleep 5
    ELAPSED=$((ELAPSED + 5))
done

[[ "$STATUS" == "healthy" ]] || fail "app não ficou healthy em ${HEALTH_TIMEOUT}s."

echo "OK: SIGMON atualizado para ${APP_TAG} e healthy."
