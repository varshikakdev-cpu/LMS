#!/usr/bin/env bash
set -euo pipefail

# Configure Nginx on VPS (hottn.com) for:
# 1. Large video uploads (up to 512 MB)
# 2. Zero-CPU direct Nginx serving + HTTP Byte-Range streaming for /api/storage/files/

NGINX_CONF="/etc/nginx/sites-enabled/hottn.com.conf"
STORAGE_DIR="/home/hottn/storage"

mkdir -p "$STORAGE_DIR"
chmod 755 "$STORAGE_DIR"

if [ ! -f "$NGINX_CONF" ]; then
  echo "Nginx config not found at $NGINX_CONF"
  exit 1
fi

cp "$NGINX_CONF" "${NGINX_CONF}.bak.$(date +%s)"

python3 - "$NGINX_CONF" <<'PY'
import sys, re

conf_path = sys.argv[1]
with open(conf_path, "r") as f:
    content = f.read()

# 1. Ensure client_max_body_size 512M is set
if "client_max_body_size" in content:
    content = re.sub(r"client_max_body_size\s+[^;]+;", "client_max_body_size 512M;", content)
else:
    content = content.replace("server_name", "client_max_body_size 512M;\n  server_name", 1)

# 2. Remove duplicate security headers that Next.js already emits
content = re.sub(
    r"^[ \t]*add_header\s+(?:Referrer-Policy|X-Frame-Options|X-Content-Type-Options)\b[^;]*;[ \t]*\n?",
    "",
    content,
    flags=re.IGNORECASE | re.MULTILINE,
)

# 3. Add direct alias block for /api/storage/files/ before location / if not already present
storage_block = """
  location ^~ /api/storage/files/ {
    alias /home/hottn/storage/;
    expires 365d;
    add_header Cache-Control "public, max-age=31536000, immutable";
    add_header Accept-Ranges bytes;
  }
"""

if "/api/storage/files/" not in content:
    content = re.sub(r"(\s+location\s+/\s*\{)", storage_block + r"\1", content, count=1)

with open(conf_path, "w") as f:
    f.write(content)
print("Updated", conf_path)
PY

nginx -t
systemctl reload nginx
echo "Nginx reloaded cleanly with 512M uploads and direct /home/hottn/storage offloading!"
