FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
# Only runtime modules explicitly permitted by .dockerignore match this pattern.
COPY *.js ./
COPY miniprogram-qr-encoder-LICENSE.txt ./
COPY public/ ./public/
USER node
CMD ["node", "server.js"]
