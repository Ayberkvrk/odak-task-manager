# Frontend dosyalarını sunmak için hafif ve hızlı olan Nginx kullanıyoruz
FROM nginx:alpine

# Nginx'in varsayılan statik dosya sunum dizinini temizliyoruz
RUN rm -rf /usr/share/nginx/html/*

# Frontend klasörümüzdeki tüm dosyaları Nginx'in sunum dizinine kopyalıyoruz
COPY . /usr/share/nginx/html/

# Eğer özel bir nginx.conf eklemek istersen (ileride) buraya COPY edebilirsin.
# Şimdilik varsayılan ayarlar statik dosyalar (HTML, CSS, JS) için yeterlidir.

# Nginx 80 portunda çalışır
EXPOSE 80

# Nginx'i arka planda (daemon olarak değil) çalıştırıyoruz
CMD ["nginx", "-g", "daemon off;"]
