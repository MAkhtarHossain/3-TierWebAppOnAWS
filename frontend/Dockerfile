# Multi-stage build for the React SPA (local testing only)
#
# In production the SPA is deployed to S3 + CloudFront via deploy-spa.sh.
# This Dockerfile is provided for local integration testing with nginx.
#
# Stage 1 (builder): installs all dependencies and runs the Vite production build
# Stage 2 (runner):  serves the compiled static assets with nginx

FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine AS runner
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
