# 저장소 루트에서 빌드한다 (scripts/deploy-server.sh 가 처리한다): docker build -f apps/server/Dockerfile .
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
RUN npm ci --workspace @cv/server --include-workspace-root --ignore-scripts
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN npm run build -w @cv/server

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
RUN npm ci --omit=dev --workspace @cv/server --ignore-scripts && npm cache clean --force
COPY --from=build /app/apps/server/dist apps/server/dist
USER node
CMD ["node", "apps/server/dist/main.js"]
