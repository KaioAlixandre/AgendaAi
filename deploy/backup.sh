#!/bin/sh
# Backup diário do MySQL em ./backups (roda no container filux-backup).
# Um backup agora: docker compose exec filux-backup sh /backup.sh once
set -u
umask 077

backup() {
  file="/backups/filux-$(date +%Y-%m-%d_%H%M).sql.gz"
  tmp="/backups/.parcial"
  # O dump vai primeiro para um arquivo comum: num pipe, o erro do mysqldump se perderia.
  if MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -h filux-db -uroot \
      --single-transaction --routines --no-tablespaces "$MYSQL_DATABASE" > "$tmp" \
      && gzip -c "$tmp" > "$file.tmp" && mv "$file.tmp" "$file"; then
    rm -f "$tmp"
    echo "backup ok: $file"
    # Só apaga os antigos depois de um backup novo que deu certo.
    find /backups -name 'filux-*.sql.gz' -mtime +"${BACKUP_KEEP_DAYS:-14}" -delete
  else
    rm -f "$tmp" "$file.tmp"
    echo "ERRO: backup falhou" >&2
    return 1
  fi
}

if [ "${1:-}" = "once" ]; then
  backup
  exit $?
fi

trap 'exit 0' TERM INT
while true; do
  # Se falhar, tenta de novo em 10 minutos em vez de esperar um dia.
  if backup; then wait_s=86400; else wait_s=600; fi
  sleep "$wait_s" &
  wait $!
done
