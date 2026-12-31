FROM node:22-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package*.json ./
RUN npm install

FROM deps AS builder
COPY . .
ARG NEXT_PUBLIC_ENABLE_DEV_AUTH=false
ENV NEXT_PUBLIC_ENABLE_DEV_AUTH=${NEXT_PUBLIC_ENABLE_DEV_AUTH}
RUN DATABASE_URL=postgresql://user:pass@localhost:5432/db npm run build

# Tools stage is shared by the database bootstrap and the grammY long-polling bot.
FROM deps AS ops
COPY . .
ENV NODE_ENV=production
CMD ["npx", "tsx", "src/bot.ts"]

FROM base AS runner
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
EXPOSE 3000
CMD ["sh", "-c", "npx prisma db push && npm start"]
