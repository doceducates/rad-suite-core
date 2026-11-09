# Multi-Stage Production Dockerfile for Rad Suite Core (<80 lines)
FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat sqlite-libs python3 make g++
WORKDIR /app

# Dependencies stage
FROM base AS deps
COPY package*.json ./
RUN npm ci --legacy-peer-deps

# Builder stage
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
RUN npm run build

# Runner stage
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4125
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/scripts ./scripts

# Create mount points for persistent database and radatlas cache
RUN mkdir -p /app/radatlas /app/db_backups && \
    chown -R nextjs:nodejs /app

USER nextjs

EXPOSE 4125

CMD ["node", "./node_modules/next/dist/bin/next", "start", "-p", "4125"]
