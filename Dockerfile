# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

ARG BASE_PATH=/
ENV BASE_PATH=${BASE_PATH}

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ARG BASE_PATH=/
ENV NODE_ENV=production
ENV PORT=3000
ENV BASE_PATH=${BASE_PATH}

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/api/health || exit 1

CMD ["node", "server.ts"]
