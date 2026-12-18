# Build stage: Vite SPA. All VITE_* values are baked into the bundle,
# so pass them as build args in CI (see .github/workflows/deploy.yml).
FROM node:22-alpine AS builder

WORKDIR /app

ARG VITE_BACKEND_URL
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_MCP_BACKEND_URL=""

ENV VITE_BACKEND_URL=$VITE_BACKEND_URL
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_MCP_BACKEND_URL=$VITE_MCP_BACKEND_URL

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build


# Production stage: Caddy serves the static files AND reverse-proxies
# the API + socket.io paths to the backend (one container, same origin).
FROM caddy:2-alpine

COPY --from=builder /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile

EXPOSE 80 443
