import fs from 'node:fs';

// Good DOM
let goodHtml = fs.readFileSync('demo-lab/good-dom.html', 'utf8');
goodHtml = goodHtml.replace(
  '<html lang="en" dir="ltr">',
  '<html lang="en" dir="ltr" data-raawi-api-url="https://test-api.unifinitylab.com" data-raawi-entity-code="DEMO-LAB">'
);
goodHtml = goodHtml.replace(
  '</head>',
  '  <script>\n    window.RAAWI_API_URL = "https://test-api.unifinitylab.com";\n    window.RAAWI_ENTITY_CODE = "DEMO-LAB";\n  </script>\n</head>'
);
goodHtml = goodHtml.replace(
  /<a href="bad-dom\.html" class="btn-compare"[^>]*>/,
  '<a href="https://bad-demo.unifinitylab.com" class="btn-compare" data-i18n="btnCompare">'
);
goodHtml = goodHtml.replace(
  '<script src="/apps/widget/dist/widget.iife.js"></script>',
  '<script src="/widget.iife.js" async></script>'
);
fs.writeFileSync('demo-sites/good-dom/index.html', goodHtml, 'utf8');

// Bad DOM
let badHtml = fs.readFileSync('demo-lab/bad-dom.html', 'utf8');
badHtml = badHtml.replace(
  '<html lang="en">',
  '<html lang="en" data-raawi-api-url="https://test-api.unifinitylab.com" data-raawi-entity-code="DEMO-LAB">'
);
badHtml = badHtml.replace(
  '</head>',
  '  <script>\n    window.RAAWI_API_URL = "https://test-api.unifinitylab.com";\n    window.RAAWI_ENTITY_CODE = "DEMO-LAB";\n  </script>\n</head>'
);
badHtml = badHtml.replace(
  /<a href="good-dom\.html" class="btn-compare"[^>]*>/,
  '<a href="https://good-demo.unifinitylab.com" class="btn-compare" data-i18n="btnCompare">'
);
badHtml = badHtml.replace(
  '<script src="/apps/widget/dist/widget.iife.js"></script>',
  '<script src="/widget.iife.js" async></script>'
);
fs.writeFileSync('demo-sites/bad-dom/index.html', badHtml, 'utf8');

// Also synchronize latest widget.iife.js
if (fs.existsSync('apps/widget/dist/widget.iife.js')) {
  fs.copyFileSync('apps/widget/dist/widget.iife.js', 'demo-sites/good-dom/widget.iife.js');
  fs.copyFileSync('apps/widget/dist/widget.iife.js', 'demo-sites/bad-dom/widget.iife.js');
}

// Synchronize hero image asset
if (fs.existsSync('images/good_portal_hero.png')) {
  fs.copyFileSync('images/good_portal_hero.png', 'demo-sites/good-dom/hero-service.png');
  fs.copyFileSync('images/good_portal_hero.png', 'demo-sites/bad-dom/hero-service.png');
  fs.copyFileSync('images/good_portal_hero.png', 'demo-lab/hero-service.png');
}

// Synchronize offline Cairo fonts
if (fs.existsSync('apps/widget/assets/fonts/cairo/cairo-arabic-400-normal.woff2')) {
  fs.copyFileSync('apps/widget/assets/fonts/cairo/cairo-arabic-400-normal.woff2', 'demo-sites/good-dom/cairo-400.woff2');
  fs.copyFileSync('apps/widget/assets/fonts/cairo/cairo-arabic-400-normal.woff2', 'demo-sites/bad-dom/cairo-400.woff2');
  fs.copyFileSync('apps/widget/assets/fonts/cairo/cairo-arabic-400-normal.woff2', 'demo-lab/cairo-400.woff2');
}
if (fs.existsSync('apps/widget/assets/fonts/cairo/cairo-arabic-700-normal.woff2')) {
  fs.copyFileSync('apps/widget/assets/fonts/cairo/cairo-arabic-700-normal.woff2', 'demo-sites/good-dom/cairo-700.woff2');
  fs.copyFileSync('apps/widget/assets/fonts/cairo/cairo-arabic-700-normal.woff2', 'demo-sites/bad-dom/cairo-700.woff2');
  fs.copyFileSync('apps/widget/assets/fonts/cairo/cairo-arabic-700-normal.woff2', 'demo-lab/cairo-700.woff2');
}

console.log('Successfully prepared demo-sites/good-dom and demo-sites/bad-dom');
