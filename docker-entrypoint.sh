#!/bin/sh
# Starts as root only long enough to line up file ownership, then runs NestX
# as PUID:PGID (default 1000:1000) via su-exec.
set -eu

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
DATA_DIR="${DATA_DIR:-/app/data}"
DOCKER_SOCK="${DOCKER_SOCK:-/var/run/docker.sock}"

# already started as a non-root user (docker run --user): nothing to set up
if [ "$(id -u)" != "0" ]; then
  exec "$@"
fi

case "$PUID$PGID" in
  *[!0-9]*) echo "nestx: PUID and PGID must be numbers" >&2; exit 1 ;;
esac

if [ "$PUID" = "0" ]; then
  echo "nestx: PUID=0, running as root" >&2
  exec "$@"
fi

# the group for PGID: reuse one that already has that gid, else create it
GROUP="$(getent group "$PGID" | cut -d: -f1 || true)"
if [ -z "$GROUP" ]; then
  addgroup -g "$PGID" nestx
  GROUP=nestx
fi

# the user for PUID, with PGID as its primary group; an image account that
# holds the uid with another group (node is 1000:1000) is replaced
USER_NAME="$(getent passwd "$PUID" | cut -d: -f1 || true)"
if [ -n "$USER_NAME" ] && [ "$(id -g "$USER_NAME")" != "$PGID" ]; then
  deluser "$USER_NAME" 2>/dev/null || true
  USER_NAME=""
  # deluser can take a same-named group with it
  GROUP="$(getent group "$PGID" | cut -d: -f1 || true)"
  if [ -z "$GROUP" ]; then
    addgroup -g "$PGID" nestx
    GROUP=nestx
  fi
fi
if [ -z "$USER_NAME" ]; then
  adduser -D -H -h /app -s /sbin/nologin -u "$PUID" -G "$GROUP" nestx
  USER_NAME=nestx
fi

# data folders created by older root-run images keep working
mkdir -p "$DATA_DIR"
chown -R "$PUID:$PGID" "$DATA_DIR" || echo "nestx: could not chown $DATA_DIR to $PUID:$PGID, saving settings may fail" >&2

# the Docker card needs the socket; join whatever group owns it on the host
if [ -S "$DOCKER_SOCK" ]; then
  SOCK_GID="$(stat -c %g "$DOCKER_SOCK")"
  SOCK_GROUP="$(getent group "$SOCK_GID" | cut -d: -f1 || true)"
  if [ -z "$SOCK_GROUP" ]; then
    addgroup -g "$SOCK_GID" docker-host
    SOCK_GROUP=docker-host
  fi
  if ! id -nG "$USER_NAME" | tr ' ' '\n' | grep -qx "$SOCK_GROUP"; then
    addgroup "$USER_NAME" "$SOCK_GROUP"
  fi
fi

# by name, not uid:gid, so su-exec also applies the supplementary groups
exec su-exec "$USER_NAME" "$@"
