FROM node:24-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl poppler-utils tesseract-ocr tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# The release step uses the locked Prisma CLI in this image.
RUN npm ci --include=dev && npm cache clean --force
COPY . .
ENV NODE_ENV=production
USER node
EXPOSE 5000
CMD ["node", "index.js"]
