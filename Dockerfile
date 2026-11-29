FROM node:24-alpine AS webbuild

WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM node:24-alpine

# su-exec drops from root to PUID:PGID in the entrypoint. No tzdata needed:
# Node's bundled ICU carries the time zone database, so TZ=Europe/Berlin works.
RUN apk add --no-cache su-exec

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js ./
COPY public ./public
COPY --from=webbuild /web/dist ./web/dist
COPY docker-entrypoint.sh /usr/local/bin/nestx-entrypoint.sh
RUN chmod 0755 /usr/local/bin/nestx-entrypoint.sh \
  && mkdir -p /app/data && chown 1000:1000 /app/data

# stamped by the workflow so Settings can say which build is running
ARG GIT_SHA=dev
ARG BUILD_DATE=
ENV NESTX_BUILD=$GIT_SHA
ENV NESTX_BUILD_DATE=$BUILD_DATE

ENV NODE_ENV=production
ENV PORT=6910
ENV PUID=1000
ENV PGID=1000

EXPOSE 6910
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:6910/api/health || exit 1

# starts as root only to fix data ownership and the Docker socket group, then
# runs the server as PUID:PGID
ENTRYPOINT ["/usr/local/bin/nestx-entrypoint.sh"]
CMD ["node", "server.js"]
