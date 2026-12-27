import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');

fs.mkdirSync(distDir, { recursive: true });

// 1. Bundle MCP Server into a standalone ESM file (zero runtime node_modules needed)
await esbuild.build({
  entryPoints: [path.join(root, 'src/server/index.ts')],
  outfile: path.join(distDir, 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  banner: {
    js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);`,
  },
});

// 2. Bundle MCP App browser script and inline it into a single self-contained HTML file
const appResult = await esbuild.build({
  entryPoints: [path.join(root, 'src/app/app.ts')],
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  minify: true,
});

const jsCode = appResult.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
const template = fs.readFileSync(path.join(root, 'src/app/template.html'), 'utf8');
const finalHtml = template.replace('/*__APP_BUNDLE__*/', () => jsCode);

fs.writeFileSync(path.join(distDir, 'app.html'), finalHtml, 'utf8');

const serverSize = (fs.statSync(path.join(distDir, 'server.mjs')).size / 1024).toFixed(1);
const htmlSize = (fs.statSync(path.join(distDir, 'app.html')).size / 1024).toFixed(1);
console.log(`Built dist/server.mjs (${serverSize} KB) and dist/app.html (${htmlSize} KB)`);
