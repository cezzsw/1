// Пре-рендер: весь текст сайту потрапляє у статичний HTML (індексація, скрінрідери, робота без JS).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(root, 'dist', 'index.html');
const ssrEntry = pathToFileURL(path.join(root, 'dist-ssr', 'entry-server.js')).href;
const { render } = await import(ssrEntry);
const html = fs.readFileSync(indexPath, 'utf8').replace('<!--app-html-->', render());
fs.writeFileSync(indexPath, html);
fs.rmSync(path.join(root, 'dist-ssr'), { recursive: true, force: true });
console.log('prerendered dist/index.html');
