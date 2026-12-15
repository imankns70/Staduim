FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json ./
COPY src ./src
RUN npm run build:host

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json ./
COPY --from=build /app/dist ./dist
COPY server ./server
COPY tgcloud ./tgcloud
USER node
EXPOSE 3000
CMD ["node", "server/start.js"]
