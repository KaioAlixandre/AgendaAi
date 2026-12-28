# Build a partir da raiz do monorepo: docker build -f apps/api/Dockerfile .
FROM node:22-bookworm-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY apps/api/prisma apps/api/prisma

FROM base AS build
RUN npm ci -w apps/api
RUN cd apps/api && npx prisma generate
COPY apps/api apps/api
RUN npm run build -w apps/api

# Só dependências de produção. A mesma imagem roda a API e as migrações (filux-migrate).
FROM base AS runtime
ENV NODE_ENV=production \
  NPM_CONFIG_UPDATE_NOTIFIER=false
RUN npm ci --omit=dev -w apps/api && npm cache clean --force
RUN cd apps/api && npx prisma generate
WORKDIR /app/apps/api
COPY --from=build /app/apps/api/dist dist
RUN mkdir -p /data/uploads && chown node:node /data/uploads

USER node
EXPOSE 3333
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3333) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/server.js"]
