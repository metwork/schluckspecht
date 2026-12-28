FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY . ./
USER node
ENV HOST=0.0.0.0 PORT=3000 DATA_DIR=/data TZ=Europe/Berlin
EXPOSE 3000
CMD ["node", "server.js"]
