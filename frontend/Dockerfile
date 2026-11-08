# Contexto de build: a raiz do repositório (railway.toml e docker-compose.yml),
# por isso os COPY partem de frontend/.
FROM node:22-alpine AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# API_URL e MEDIA_CDN_URL são lidas em runtime (app/runtime-config.ts, ADR 0002): defina-as no serviço, não no build.
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/vinext start --host 0.0.0.0 --port ${PORT:-3000}"]
