# Multi-stage build for the Node.js Express API
#
# Stage 1 (builder): installs production dependencies and compiles TypeScript
# Stage 2 (runner):  copies only the compiled output and node_modules — no
#                    source files or dev tooling in the final image

FROM public.ecr.aws/docker/library/node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build
RUN npm prune --omit=dev
# Copy non-TypeScript assets (SQL files) into dist
RUN find src -name "*.sql" | while read f; do mkdir -p dist/$(dirname ${f#src/}); cp $f dist/${f#src/}; done

FROM public.ecr.aws/docker/library/node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
EXPOSE 8080
CMD ["node", "dist/server.js"]
