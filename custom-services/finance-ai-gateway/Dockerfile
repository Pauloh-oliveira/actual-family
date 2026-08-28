FROM node:24-alpine

WORKDIR /app

# No dependencies, so no install step and no lockfile.
COPY package.json ./
COPY src ./src

ENV NODE_ENV=production
USER node
EXPOSE 3100

HEALTHCHECK --interval=60s --timeout=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.AI_GATEWAY_PORT||3100)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node","src/server.mjs"]
