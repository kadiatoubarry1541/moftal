# Serveur Moftal — image pour le serveur Oracle (processeur ARM « Ampere ») ou tout
# autre serveur Linux. La même image marche partout : le seul
# outil natif (réduction des logos) est facultatif et livré prêt pour chaque processeur.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
ENV NODE_ENV=production PORT=5002
EXPOSE 5002
# Le dossier des fichiers reçus est monté depuis le serveur (jamais perdu)
VOLUME ["/app/uploads"]
CMD ["node", "src/server.js"]
