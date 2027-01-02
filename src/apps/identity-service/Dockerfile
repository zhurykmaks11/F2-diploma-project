# syntax=docker/dockerfile:1
# Збірка з кореня репозиторію: docker build -f src/apps/identity-service/Dockerfile .
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY src/libs ./src/libs
COPY src/apps/identity-service ./src/apps/identity-service
RUN pnpm install --frozen-lockfile --filter "@f2/identity-service..."
RUN pnpm --filter "@f2/identity-service..." run build
# Лише production-залежності сервісу та зібрані бібліотеки @f2/*
RUN pnpm --filter @f2/identity-service deploy --prod --legacy /out

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# Процес працює від непривілейованого користувача (Розділ 2.4, Trivy misconfig)
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/health/ready || exit 1
CMD ["node", "dist/main.js"]
