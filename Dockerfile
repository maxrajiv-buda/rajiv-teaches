FROM node:24-alpine
WORKDIR /app
COPY package.json server.js index.html styles.css app.js brand-mark.svg ai-challenge.html ai-challenge.js ./
COPY scripts/database-backup.cjs ./scripts/database-backup.cjs
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
ENV NODE_ENV=production
CMD ["node", "server.js"]
