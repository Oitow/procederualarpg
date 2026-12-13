// Builds self-contained HTML pages into dist-artifact/:
//   gloomvale.html – the game (no dependencies)
//   probe.html     – isometric 3D pixel-art style probe (three.js from jsDelivr via import map)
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
  search: 'Gloomvale is an idle action RPG in the style of Diablo: a hooded wanderer walks a moonlit road at night and fights rats, bats, skeletons and ghouls automatically. Watch the 2D battle, follow life, experience, gold and danger level in the panel, and change the game speed. A procedural auto-battler.',
  fonts: 'family=Alegreya+Sans:wght@400;700&family=Cinzel:wght@600',
  css: readFileSync('src/style.css', 'utf8'),
  body: bodyOf('index.html'),
  js: await bundle('src/main.ts', 'game.js'),
}));

write('probe.html', page({
  title: 'Gloomvale – Stilprobe',
  search: 'A style test for the idle action RPG Gloomvale: an isometric forest clearing at night rendered as 3D pixel art, with outlines, dithering and torch light. A hooded hero fights rats, bats, skeletons and ghouls that shatter into pixel cubes and drop gold. Buttons switch the pixel size or turn the effect off for comparison.',
  fonts: 'family=Pixelify+Sans:wght@400;700',
  css: readFileSync('src/probe/probe.css', 'utf8'),
  body: bodyOf('probe.html'),
  js: await bundle('src/probe/main.ts', 'probe.js', [/^three/]),
  importMap: { imports: { three: `${THREE}/build/three.module.js`, 'three/examples/jsm/': `${THREE}/examples/jsm/` } },
}));
