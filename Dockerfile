FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY package*.json ./
COPY prisma prisma
RUN npm ci --ignore-scripts && npx prisma generate
COPY . .
ARG SITE_URL
ENV SITE_URL=$SITE_URL NEXT_TELEMETRY_DISABLED=1
RUN npx next build --webpack && mkdir -p .local/clipnest && chown -R node:node .local .next
USER node
CMD ["npm","start"]
