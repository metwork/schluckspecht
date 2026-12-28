FROM node:24-bookworm-slim
WORKDIR /app
COPY . ./
USER node
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
