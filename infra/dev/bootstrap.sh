#!/usr/bin/env bash
# One-time setup of the dev server (Ubuntu 24.04 or 26.04 LTS), run as root:
#   ssh root@<server> 'bash -s' < infra/dev/bootstrap.sh
# Safe to run again: every step checks its current state first.
set -euo pipefail

DEPLOY_USER=deploy
APP_DIR=/opt/smartbet
SWAP_SIZE=2G

export DEBIAN_FRONTEND=noninteractive
# A client may forward a locale the server lacks (e.g. macOS LC_CTYPE=UTF-8).
export LC_ALL=C.UTF-8

echo "== packages and security updates"
apt-get update -q
apt-get -y -q full-upgrade
apt-get -y -q install ca-certificates curl fail2ban ufw unattended-upgrades
# Ubuntu enables unattended security upgrades by default; make sure they stay on.
dpkg-reconfigure -f noninteractive unattended-upgrades
timedatectl set-timezone UTC

echo "== swap ($SWAP_SIZE)"
# 2 GB of RAM fits the measured stack, but a swap file keeps a load spike from OOM-killing it.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l "$SWAP_SIZE" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/90-swappiness.conf
sysctl -q --system

echo "== Docker Engine (official apt repository)"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt-get update -q
  apt-get -y -q install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Rotated container logs, so they cannot fill the 40 GB disk; containers survive a daemon restart.
cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "local",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "live-restore": true
}
EOF
systemctl enable --now docker
systemctl restart docker

echo "== deploy user ($DEPLOY_USER)"
# Runs the stack. Membership in the docker group is root-equivalent: guard this account's keys.
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG docker "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /root/.ssh/authorized_keys "/home/$DEPLOY_USER/.ssh/authorized_keys"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"

echo "== SSH: keys only"
# 10- sorts before cloud-init's 50- drop-in, and sshd keeps the first value it reads.
cat > /etc/ssh/sshd_config.d/10-smartbet.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
sshd -t
# Ubuntu 24.04+ starts sshd per connection from ssh.socket, so each new connection reads the
# config; a resident ssh.service exists only when socket activation is turned off.
if systemctl is-active --quiet ssh.service; then systemctl reload ssh.service; fi

echo "== fail2ban (sshd jail)"
cat > /etc/fail2ban/jail.d/smartbet.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

echo "== firewall: 22, 80, 443 in; everything else in is dropped"
# Docker publishes ports past ufw; only Caddy publishes any (80/443), Postgres and the apps do not.
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "== done"
. /etc/os-release && echo "$PRETTY_NAME"
docker --version
docker compose version
swapon --show
ufw status verbose | head -12
