// Builds a self-contained HTML page into dist-artifact/:
//   gloomvale.html – the game (isometric 3D pixel art; three.js from jsDelivr via import map)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'vite';

const THREE = 'https://cdn.jsdelivr.net/npm/three@0.186.1';
mkdirSync('dist-artifact', { recursive: true });

async function bundle(entry, file, external = []) {
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: 'dist-artifact/js',
      emptyOutDir: false,
      minify: true,
      lib: { entry, formats: ['es'], fileName: () => file },
      rolldownOptions: { external },
    },
  });
  return readFileSync(`dist-artifact/js/${file}`, 'utf8').replace(/<\/script/gi, '<\\/script');
}

function page({ title, search, fonts, css, body, js, importMap }) {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${title}</title>
<meta name="claude:search" content="${search}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?${fonts}&display=swap" rel="stylesheet">
<style>${css}</style>
</head>
<body>
${body}
${importMap ? `<script type="importmap">${JSON.stringify(importMap)}</script>\n` : ''}<script type="module">${js}</script>
</body>
</html>
`;
}

function write(name, html) {
  writeFileSync(`dist-artifact/${name}`, html);
  console.log(`dist-artifact/${name} (${(html.length / 1024).toFixed(0)} KB)`);
}

const bodyOf = (file) => readFileSync(file, 'utf8').match(/<body>([\s\S]*?)<script type="module"/)[1].trim();

write('gloomvale.html', page({
  title: 'Gloomvale',
  search: 'Gloomvale is an idle action RPG in the spirit of Diablo, rendered as isometric 3D pixel art: a wanderer walks an endless road through pine forests, graveyards, ruins and swamps and fights rats, bats, wolves, skeletons and ghouls that come from all sides. He casts meteors that dig craters and frost novas, finds loot with German names in rarity colours and wears it visibly. Zoom with pinch or wheel, change the game speed and inspect the equipment.',
  fonts: 'family=Pixelify+Sans:wght@400;700',
  css: readFileSync('src/game/style.css', 'utf8'),
  body: bodyOf('index.html'),
  js: await bundle('src/game/main.ts', 'game.js', [/^three/]),
  importMap: { imports: { three: `${THREE}/build/three.module.js`, 'three/examples/jsm/': `${THREE}/examples/jsm/` } },
}));
