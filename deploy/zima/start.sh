#!/bin/sh
set -eu

cd "$(dirname "$0")/../.."
image=project-manager:mac-accepted-zima1
proxy_image=caddy:2.11.9-alpine
network=project-manager-test
data_root="${PM_TRIAL_ROOT:?Set PM_TRIAL_ROOT}"

if [ "$(id -u)" -ne 0 ]; then
    echo "Uruchom przez sudo." >&2
    exit 1
fi

# Existing containers are kept intact. Re-run after inspecting the previous result.
if docker container inspect project-manager-test >/dev/null 2>&1 || docker container inspect project-manager-proxy-test >/dev/null 2>&1; then
    echo "Kontener próby już istnieje. Sprawdź docker ps -a." >&2
    exit 1
fi
install -d -m 700 -o 1000 -g 1000 "$data_root/db"
install -d -m 700 "$data_root/caddy-data" "$data_root/caddy-config"

docker build --platform linux/amd64 -t "$image" .
docker pull "$proxy_image"
docker network inspect "$network" >/dev/null 2>&1 || docker network create "$network"
docker run -d --name project-manager-test --network "$network" --network-alias project-manager \
    --restart unless-stopped \
    -e "PM_PUBLIC_ORIGIN=https://${PM_LAN_IP:?Set PM_LAN_IP}:3100" \
    -v "$data_root/db:/data" "$image"

docker run -d --name project-manager-proxy-test --network "$network" \
    --restart unless-stopped -e PM_LAN_IP -p "$PM_LAN_IP:3100:3100" \
    -v "$PWD/deploy/zima/Caddyfile:/etc/caddy/Caddyfile:ro" \
    -v "$data_root/caddy-data:/data" \
    -v "$data_root/caddy-config:/config" "$proxy_image"
docker ps --filter name=project-manager --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
