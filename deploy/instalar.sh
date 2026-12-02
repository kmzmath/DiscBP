#!/usr/bin/env bash
# Instala ou atualiza o Telão numa VM Ubuntu (Oracle Always Free). Pode rodar de novo a cada atualização.
# Uso, dentro da pasta do repositório na VM:  bash deploy/instalar.sh seu-nome.duckdns.org
set -euo pipefail

DOMINIO="${1:?Uso: bash deploy/instalar.sh seu-nome.duckdns.org}"
PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"

if [ ! -f .env ]; then
  echo "Falta o .env em $PASTA. Copie o do PC (docs/hospedagem-vm.md, passo 7)."
  exit 1
fi
if ! tr -d '\r' < .env | grep -qx "PUBLIC_URL=https://$DOMINIO"; then
  echo "O .env precisa da linha PUBLIC_URL=https://$DOMINIO (sem isso o servidor recusa os WebSockets)."
  exit 1
fi

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
command -v caddy >/dev/null || sudo apt-get install -y caddy

# As imagens Ubuntu da Oracle bloqueiam tudo além do SSH no iptables da própria VM.
for porta in 80 443; do
  if ! sudo iptables -C INPUT -p tcp --dport "$porta" -m state --state NEW -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT 6 -p tcp --dport "$porta" -m state --state NEW -j ACCEPT
  fi
done
command -v netfilter-persistent >/dev/null && sudo netfilter-persistent save

npm ci
npm run build

sed -e "s|__PASTA__|$PASTA|g" -e "s|__USUARIO__|$(id -un)|g" -e "s|__NODE__|$(command -v node)|g" \
  deploy/telao.service | sudo tee /etc/systemd/system/telao.service >/dev/null
sed "s|__DOMINIO__|$DOMINIO|g" deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null

sudo systemctl daemon-reload
sudo systemctl enable telao caddy
sudo systemctl restart telao
sudo systemctl reload-or-restart caddy

for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8787/healthz >/dev/null 2>&1; then
    echo "Telão no ar. Confira https://$DOMINIO/healthz no navegador (o certificado pode levar 1 minuto)."
    exit 0
  fi
  sleep 1
done
echo "O servidor não respondeu em 30 s. Veja os logs com: journalctl -u telao -n 50"
exit 1
