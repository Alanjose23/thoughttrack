// Builds the static demo: one self-contained demo/dist/index.html (spec 2.4). Run with: npm run build:demo
// The page is public/index.html with its four stylesheets inlined (fonts as data: URIs) and main.js bundled
// as one script. The mock API goes first in the bundle, so its fetch shim is in place before the app boots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let esbuild;
try {
  esbuild = await import('esbuild');
} catch {
  console.error('The demo build needs esbuild. Install it with: npm install --no-save esbuild');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

// D7 order: styles, home, thought, numbers. Reading them from index.html keeps the two in step.
const html = read('public', 'index.html');
const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)" \/>/g)].map((match) => match[1]);
const css = sheets
  .map((href) => read('public', href))
  .join('\n')
  .replace(/url\(\.\.\/fonts\/([^)]+)\)/g, (_, file) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public', 'fonts', file)).toString('base64')})`);

const bundle = await esbuild.build({
  stdin: { contents: "import './demo/shim.js';\nimport './public/js/main.js';", resolveDir: root },
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  legalComments: 'none',
  charset: 'utf8',
});
// A literal "</script" in the bundle would end the inline script early.
const js = bundle.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1');

const page = html
  .replace(/\s*<link rel="stylesheet" href="[^"]+" \/>/g, '')
  .replace('</head>', () => `    <style>\n${css}\n    </style>\n  </head>`)
  .replace(/<script type="module" src="[^"]+"><\/script>/, () => `<script>\n${js}</script>`);

const out = path.join(root, 'demo', 'dist', 'index.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, page);
console.log(`Wrote demo/dist/index.html (${(Buffer.byteLength(page) / 1024).toFixed(0)} KB)`);
