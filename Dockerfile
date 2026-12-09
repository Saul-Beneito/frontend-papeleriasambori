# Imagen de la web para Google Cloud Run: compila Angular y la sirve con su servidor (SSR),
# que además reenvía /api al backend (src/server.ts).

FROM node:24-bookworm-slim AS compilacion
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=compilacion /app/dist/papeleria-sambori ./dist/papeleria-sambori
USER node
EXPOSE 8080
CMD ["node", "dist/papeleria-sambori/server/server.mjs"]
