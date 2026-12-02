FROM node:22-alpine
RUN apk add --no-cache lua5.1 curl unzip
WORKDIR /app
COPY . .
RUN npm install --omit=dev
EXPOSE 3000
CMD ["node", "index.js"]
