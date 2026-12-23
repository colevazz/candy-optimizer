// Packs src/ into one double-clickable file.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url), read = f => readFileSync(new URL('src/' + f, dir), 'utf8');
for (const f of ['engine.js', 'model.js', 'vision.js', 'header.js', 'review.js', 'recorder.js', 'app.js']) new Function(read(f)); // stop on a syntax error
const html = read('index.html').replace(/\/\*INLINE ([\w.]+)\*\//g, (_, f) => read(f).replace(/<\/script/gi, '<\\/script'));
for (const f of ['index.html', 'candy-optimizer.html']) writeFileSync(new URL(f, dir), html); // the web page, and the same thing as a file to keep
console.log('index.html', html.length, 'bytes');
