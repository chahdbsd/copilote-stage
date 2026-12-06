FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production API_HOST=0.0.0.0
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY public ./public
COPY db/migrations ./db/migrations
USER node
CMD ["node", "src/server.js"]
