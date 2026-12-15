FROM node:22-alpine

WORKDIR /app

# Build frontend
COPY client/package*.json ./client/
RUN cd client && npm ci
COPY client/ ./client/
RUN cd client && npm run build

# Install backend dependencies
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev
COPY server/ ./server/

EXPOSE 5000
CMD ["node", "server/src/server.js"]
