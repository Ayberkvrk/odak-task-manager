# Resmi Node.js imajını temel alıyoruz (Alpine sürümü daha hafiftir)
FROM node:22-alpine

# Konteyner içindeki çalışma dizinini belirliyoruz
WORKDIR /app

# Sadece package.json ve package-lock.json dosyalarını kopyalıyoruz (cache mekanizmasını kullanmak için)
COPY package*.json ./

# Bağımlılıkları kuruyoruz
RUN npm ci --omit=dev

# Kalan tüm uygulama dosyalarını kopyalıyoruz
COPY . .

# Uygulamanın çalışacağı portu dışarıya bildiriyoruz
EXPOSE 4000

# Konteyner başlatıldığında çalıştırılacak komut
CMD ["npm", "start"]
