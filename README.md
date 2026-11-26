# UTEQGram

Aplicación web progresiva para compartir momentos del campus, con o sin conexión.

Publicada en: https://uteq-gram-758a9.web.app

## Estructura
- `public/index.html`: app shell y vistas (Inicio, Feed, Pendientes, Ayuda)
- `public/sw.js`: service worker (precaché, estrategias de caché, Background Sync)
- `public/src/js/`: `config.js`, `app.js` (router), `feed.js` (datos), `utility.js` (IndexedDB y cola)
- `tests/test_pwa.py`: pruebas de extremo a extremo

## Ejecutar
    npm install
    npx http-server public -c-1

## Probar
    pip install playwright
    playwright install chromium
    python tests/test_pwa.py

## Publicar
    npx firebase-tools login
    npx firebase-tools deploy --only hosting

Al cambiar archivos del app shell, sube la versión de caché en `public/sw.js`.
