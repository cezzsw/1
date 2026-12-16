// Генерація цільових форм поза головним потоком — переходи не смикаються.
import { generateTarget } from './shapes.js';

self.onmessage = (e) => {
  const { id, key, N, box, opt } = e.data;
  const data = generateTarget(key, N, box, opt);
  self.postMessage({ id, key, data }, [data.buffer]);
};
