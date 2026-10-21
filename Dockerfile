FROM node:24-alpine AS webbuild

WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY public ./public
COPY --from=webbuild /web/dist ./web/dist

# stamped by the workflow so Settings can say which build is running
ARG GIT_SHA=dev
ARG BUILD_DATE=
ENV NESTX_BUILD=$GIT_SHA
ENV NESTX_BUILD_DATE=$BUILD_DATE

ENV NODE_ENV=production
ENV PORT=6910

EXPOSE 6910
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:6910/api/health || exit 1

CMD ["node", "server.js"]
