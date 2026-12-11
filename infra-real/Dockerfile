FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node infra-real/server.mjs infra-real/painel-gps.html infra-real/painel-gps.js ./infra-real/
COPY --chown=node:node styles.css acesso.css marca-interliga.webp transporte-coop.webp ./
RUN mkdir /data && chown node:node /data
USER node
ENV COOP_HOST=0.0.0.0 COOP_PORT=8741 COOP_DB=/data/coop.sqlite
CMD ["node", "infra-real/server.mjs"]
