FROM node:20-alpine AS builder

WORKDIR /ctx
RUN corepack enable && corepack prepare pnpm@latest --activate
COPY . .

WORKDIR /app
RUN if [ -d /ctx/demo-sites/bad-dom ]; then cp -R /ctx/demo-sites/bad-dom/. /app/; else cp -R /ctx/. /app/; fi \
  && rm -rf /ctx /app/node_modules /app/dist \
  && pnpm install --ignore-workspace --frozen-lockfile \
  && pnpm build

FROM nginx:1.27-alpine

COPY --from=builder /app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
