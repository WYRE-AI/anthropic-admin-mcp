# node:22-alpine, pinned by manifest-list digest. Bump deliberately.
FROM node:22-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202 AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci --ignore-scripts

COPY tsconfig.json tsup.config.ts ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202 AS production

RUN apk -U upgrade --no-cache \
  && addgroup -g 1001 -S anthropic \
  && adduser -S anthropic -u 1001 -G anthropic

WORKDIR /app

COPY --from=builder --chown=anthropic:anthropic /app/package.json ./
COPY --from=builder --chown=anthropic:anthropic /app/dist ./dist
COPY --from=builder --chown=anthropic:anthropic /app/node_modules ./node_modules

RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

USER anthropic

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:8080/health || exit 1

ARG CONDUIT_S2S_SECRET=unknown

ENV NODE_ENV=production \
    LOG_LEVEL=info \
    MCP_TRANSPORT=http \
    MCP_HTTP_PORT=8080 \
    MCP_HTTP_HOST=0.0.0.0 \
    AUTH_MODE=gateway \
    ANTHROPIC_ADMIN_TOOL_TIERS=read \
    CONDUIT_S2S_SECRET=${CONDUIT_S2S_SECRET}

CMD ["node", "dist/http.js"]

ARG VERSION="unknown"
ARG COMMIT_SHA="unknown"
ARG BUILD_DATE="unknown"

LABEL io.modelcontextprotocol.server.name="io.github.asachs01/anthropic-admin-mcp"
LABEL maintainer="engineering@wyre.ai"
LABEL version="${VERSION}"
LABEL description="Anthropic Admin MCP Server - read-only Model Context Protocol server for the Anthropic Admin API"
LABEL org.opencontainers.image.title="anthropic-admin-mcp"
LABEL org.opencontainers.image.description="Read-only Model Context Protocol server for the Anthropic Admin API"
LABEL org.opencontainers.image.version="${VERSION}"
LABEL org.opencontainers.image.created="${BUILD_DATE}"
LABEL org.opencontainers.image.revision="${COMMIT_SHA}"
LABEL org.opencontainers.image.source="https://github.com/asachs01/anthropic-admin-mcp"
LABEL org.opencontainers.image.documentation="https://github.com/asachs01/anthropic-admin-mcp/blob/main/README.md"
LABEL org.opencontainers.image.url="https://github.com/asachs01/anthropic-admin-mcp/pkgs/container/anthropic-admin-mcp"
LABEL org.opencontainers.image.vendor="Aaron Sachs"
LABEL org.opencontainers.image.licenses="MIT"
