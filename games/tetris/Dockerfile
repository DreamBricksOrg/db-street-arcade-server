# Tetris bridge server — plain Node, zero npm dependencies.
# Build context is the REPO ROOT (see docker-compose.yml): the bridge imports
# games/shared/static.js and serves the brand marks from public/assets.

FROM node:22-alpine

WORKDIR /app

COPY games/shared ./games/shared
COPY games/tetris/server.js ./games/tetris/
COPY games/tetris/public ./games/tetris/public
COPY public/assets/brand ./public/assets/brand
COPY public/embed-assets ./public/embed-assets

WORKDIR /app/games/tetris
ENV NODE_ENV=production
EXPOSE 9200
EXPOSE 9201/udp

CMD ["node", "server.js"]
