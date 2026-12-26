FROM node:24-bookworm-slim AS base
WORKDIR /portal
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS migration
COPY prisma.config.ts ./
COPY apps/api/prisma ./apps/api/prisma
USER node
ENTRYPOINT ["node", "node_modules/prisma/build/index.js"]
CMD ["migrate", "deploy"]

FROM dependencies AS build
COPY prisma.config.ts tsconfig.json ./
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/src ./apps/api/src
COPY apps/web ./apps/web
RUN npm run build

FROM build AS runtime-dependencies
RUN npm prune --omit=dev

FROM base AS runtime
ARG COMMIT_SHA=unknown
ENV NODE_ENV=production HOST=0.0.0.0 COMMIT_SHA=${COMMIT_SHA}
RUN install -d -m 0700 -o node -g node /portal/uploads
COPY --from=build /portal/package.json ./
COPY --from=runtime-dependencies /portal/node_modules ./node_modules
COPY --from=build /portal/dist ./dist
COPY --from=build /portal/apps/web/dist ./apps/web/dist
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
