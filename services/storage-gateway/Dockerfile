FROM node:22-alpine
WORKDIR /app
COPY services/storage-gateway/server.mjs services/storage-gateway/s3.mjs ./
EXPOSE 8340
CMD ["node","server.mjs"]
