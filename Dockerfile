FROM node:24-alpine

WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/

RUN npm install

COPY packages ./packages
RUN npm run build

WORKDIR /app/packages/server
ENV NODE_ENV=production
ENV PORT=3005
ENV HOST=0.0.0.0
ENV DATA_DIR=/data
EXPOSE 3005
VOLUME ["/data"]

CMD ["node", "dist/index.js"]
