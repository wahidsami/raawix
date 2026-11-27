FROM nginx:1.27-alpine

# Set up Nginx configuration (handles repo-root context and directory context)
COPY demo-sites/good-dom/nginx.conf* nginx.conf* /etc/nginx/conf.d/default.conf

# Copy website assets and widget bundle
COPY demo-sites/good-dom/index.html* index.html* /usr/share/nginx/html/index.html
COPY demo-sites/good-dom/widget.iife.js* widget.iife.js* /usr/share/nginx/html/widget.iife.js
COPY demo-sites/good-dom/hero-service.png* hero-service.png* /usr/share/nginx/html/hero-service.png
COPY demo-sites/good-dom/cairo-*.woff2* cairo-*.woff2* /usr/share/nginx/html/

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
