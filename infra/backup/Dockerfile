# Respaldos de Rutina Club (servicio `backup` de compose.prod.yaml): pg_dump de la misma versión
# que la base y rclone para subirlos a Cloudflare R2. Ver infra/backup/respaldo.sh y docs/DESPLIEGUE.md.
FROM postgres:18.6-bookworm
RUN apt-get update \
  && apt-get install -y --no-install-recommends rclone ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY respaldo.sh /usr/local/bin/respaldo
RUN chmod +x /usr/local/bin/respaldo
ENTRYPOINT ["respaldo"]
