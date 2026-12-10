# cadgit: server + web trong mot image (P9-01).
#
# Tang build: dung Node 24 day du de build core-ts -> server -> web.
# Tang chay: Node 24 alpine, chi dist + migrations + dependency production.
# Chay bang user khong phai root. Khoi dong: migrate roi moi mo cong.
FROM node:24-bookworm-slim AS build

WORKDIR /src
COPY core-ts/package.json core-ts/package-lock.json* ./core-ts/
COPY server/package.json server/package-lock.json* ./server/
COPY web/package.json web/package-lock.json* ./web/
COPY spec/openapi.yaml ./spec/openapi.yaml
RUN cd core-ts && npm ci
RUN cd server && npm ci
RUN cd web && npm ci

COPY core-ts ./core-ts
COPY server/src ./server/src
COPY server/tsconfig*.json ./server/
COPY server/migrations ./server/migrations
COPY server/scripts ./server/scripts
COPY web/src ./web/src
COPY web/index.html ./web/
COPY web/vite.config.ts web/tsconfig.json ./web/
COPY web/legalRawPlugin.ts ./web/
COPY legal ./legal
RUN cd core-ts && npm run build
RUN cd server && npm run build
# Bien dich script tao site admin thanh JS chay doc lap: tsc rieng ra /tmp/adm
# (giua layout scripts/../src), roi dat vao server/dist voi import sua tu
# '../src/' thanh './' (cung noi voi dist). Kiem chung o buoc thu image.
RUN cd server && printf '%s' '{"compilerOptions":{"outDir":"/tmp/adm","rootDir":"/src/server","module":"nodenext","target":"es2022","moduleResolution":"nodenext","esModuleInterop":true,"skipLibCheck":true,"strict":true},"include":["/src/server/scripts/create-site-admin.ts"]}' > /tmp/adm-tsconfig.json \
  && npx tsc --project /tmp/adm-tsconfig.json \
  && cp /tmp/adm/scripts/create-site-admin.js /tmp/create-site-admin.dist.js \
  && sed -i "s#from '\.\./src/#from './#g" /tmp/create-site-admin.dist.js \
  && grep -c "from '\./" /tmp/create-site-admin.dist.js
RUN cd web && npm run build

# Cai production cho server (can symlink file:../core-ts -> copy dist truoc).
# core-ts/dist import 'zod' tuong doi theo vi tri that (/app/core-ts), khong
# thay cay server du zod co o do — nen /prod/core-ts can node_modules rieng.
RUN mkdir -p /prod/core-ts && cp core-ts/package.json core-ts/package-lock.json /prod/core-ts/ \
  && mkdir -p /prod/core-ts/dist && cp -r core-ts/dist/* /prod/core-ts/dist/ \
  && cd /prod/core-ts && npm ci --omit=dev && npm cache clean --force
RUN mkdir -p /prod/server && cp server/package.json server/package-lock.json /prod/server/ \
  && cd /prod/server && npm ci --omit=dev && npm cache clean --force

FROM node:24-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S -g 1001 cadgit \
  && adduser -S -u 1001 -G cadgit -h /home/cadgit cadgit

COPY --chown=cadgit:cadgit --from=build /prod/core-ts ./core-ts
COPY --chown=cadgit:cadgit --from=build /prod/server/package.json ./server/package.json
COPY --chown=cadgit:cadgit --from=build /prod/server/node_modules ./server/node_modules
COPY --chown=cadgit:cadgit --from=build /src/server/dist ./server/dist
COPY --chown=cadgit:cadgit --from=build /tmp/create-site-admin.dist.js ./server/dist/create-site-admin.js
COPY --chown=cadgit:cadgit --from=build /src/server/migrations ./server/migrations
COPY --chown=cadgit:cadgit --from=build /src/web/dist ./web/dist
COPY --chown=cadgit:cadgit deploy/docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh

USER cadgit
EXPOSE 3400
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3400') + '/api/v1/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"
ENTRYPOINT ["./docker-entrypoint.sh"]
