FROM node:24-alpine
WORKDIR /app
COPY package.json server.js index.html styles.css app.js brand-mark.svg ./
EXPOSE 3000
ENV NODE_ENV=production
CMD ["node", "server.js"]
