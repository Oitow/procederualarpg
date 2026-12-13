// Builds the game as ONE self-contained HTML page: dist-artifact/gloomvale.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'vite';

await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: 'dist-artifact',
    emptyOutDir: true,
    minify: true,
    lib: { entry: 'src/main.ts', formats: ['es'], fileName: () => 'game.js' },
  },
});

const js = readFileSync('dist-artifact/game.js', 'utf8').replace(/<\/script/gi, '<\\/script');
const css = readFileSync('src/style.css', 'utf8');
const html = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>Gloomvale</title>
<meta name="claude:search" content="Gloomvale is an idle action RPG in the style of Diablo: a hooded wanderer walks a moonlit road at night and fights rats, bats, skeletons and ghouls automatically. Watch the 2D battle, follow life, experience, gold and danger level in the panel, and change the game speed. A procedural auto-battler.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Alegreya+Sans:wght@400;700&family=Cinzel:wght@600&display=swap" rel="stylesheet">
<style>${css}</style>
</head>
<body>
<canvas id="scene" aria-label="Kampfszene"></canvas>
<main id="panel"></main>
<script type="module">${js}</script>
</body>
</html>
`;
mkdirSync('dist-artifact', { recursive: true });
writeFileSync('dist-artifact/gloomvale.html', html);
console.log(`dist-artifact/gloomvale.html (${(html.length / 1024).toFixed(0)} KB)`);
