# Production image for the Chetan vs Nk live chess server.
# One process = one instance. Rooms live in memory, so never scale this to
# multiple replicas without a shared Socket.IO adapter.
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV PORT=3000
ENV HOST=0.0.0.0
EXPOSE 3000

CMD ["npm", "start"]
