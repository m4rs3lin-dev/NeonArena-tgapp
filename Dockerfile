FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
# автоматически находит schema.prisma где бы он ни был
RUN SCHEMA=$(find . -name "schema.prisma" -print -quit) && echo "SCHEMA=$SCHEMA" && ls -la prisma 2>&1 || true && npx prisma generate --schema=$SCHEMA
RUN DATABASE_URL=postgresql://user:pass@localhost:5432/db npm run build
EXPOSE 3000
CMD ["sh", "-c", "SCHEMA=$(find . -name \"schema.prisma\" -print -quit) && echo \"Using $SCHEMA\" && npx prisma db push --schema=$SCHEMA --accept-data-loss --skip-generate && npx next start -p $PORT -H 0.0.0.0"]
