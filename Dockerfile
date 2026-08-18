FROM node:20-alpine AS webbuild

WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY public ./public
COPY --from=webbuild /web/dist ./web/dist

ENV NODE_ENV=production
ENV PORT=6910

EXPOSE 6910
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:6910/api/health || exit 1

CMD ["node", "server.js"]
