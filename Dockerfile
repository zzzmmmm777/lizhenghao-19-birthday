FROM node:20-alpine

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

WORKDIR /app

COPY package.json ./
COPY server.js ./
COPY public ./public
COPY data/seed.json ./data/seed.json

RUN mkdir -p /app/data
VOLUME ["/app/data"]

EXPOSE 8080
CMD ["node", "server.js"]
