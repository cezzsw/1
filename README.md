# [НАЗВА СТУДІЇ] — сайт-всесвіт

Сайт веб-студії: одне поле з 262 144 частинок (65 536 на телефоні), яке перетікає між 8 сценами.
React + Vite, Three.js (GPGPU-симуляція, власні GLSL-шейдери), GSAP, Tailwind. Весь текст — справжній HTML із пре-рендером.

## Запуск

```bash
npm install
npm run dev      # розробка: http://localhost:5173
npm run build    # збірка + пре-рендер у dist/
npm run preview  # перегляд зібраної версії
```

`dist/` — статичний сайт, можна викласти на будь-який хостинг (Netlify, Vercel, GitHub Pages, Cloudflare Pages).

## Публікація

Кожен пуш у `main` автоматично збирає сайт і викладає його на GitHub Pages (`.github/workflows/deploy.yml`):
https://cezzsw.github.io/1/

Одноразово: Settings → Pages → Source: **GitHub Actions**.

## Що заповнити

- `src/content.js` — усе в `[квадратних дужках]`: назва студії, ціни, терміни, стек, кейси, умови підтримки.
- `FORM_ENDPOINT` у `src/content.js` — URL обробника заявок (Formspree, Telegram-бот, власний API). Поки не задано, заявки лише пишуться в консоль браузера.
- `index.html` — домен і зображення для Open Graph.

## Структура

- `src/engine/` — рушій частинок (`Engine.js`), шейдери, генератори форм (`shapes.js`, працює у Web Worker), звук.
- `src/components/` — панель керування, сцени, права панель, шаблонний лендінг, квантовий текст.
- `prerender.mjs` — вставляє відрендерений HTML у `dist/index.html`.

## Керування

Клавіші 1–8 і стрілки, коліщатко або свайп (одна сцена за рух), крапки внизу, адреси `#services`, `#cases`… Затисніть мишу або палець — час зупиниться.
