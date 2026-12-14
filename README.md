# Gloomvale – Idle ARPG

Ein Idle-/Auto-Battler-ARPG im Geist von Diablo 2 / Path of Exile, dargestellt als isometrische 3D-Pixel-Art
(three.js, alles prozedural – keine Bild- oder Modelldateien). Der Held wandert automatisch eine endlose Straße
entlang durch Kiefernforst, Totenhain, Alte Ruinen und Nebelmoor. Gegner kommen von allen Seiten, er kämpft,
wirkt Meteor und Frostnova (Einschläge reißen Krater in den Boden), findet Beute und trägt sie sichtbar.

```bash
npm install
npm run dev             # http://localhost:5173
npm test                # Simulation, Beute, Balance-Checks
npm run build:artifact  # eine einzelne HTML-Seite: dist-artifact/gloomvale.html
```

- `src/sim/` – reine Spiellogik (deterministisch, Tick-basiert, 2D-Ebene, ohne DOM). Balancing in `src/sim/data.ts`,
  Gegenstände (Seltenheit, Basistypen, Materialstufen, Affixe, Unikate, deutsche Namen) in `src/sim/items.ts`.
- `src/game/` – Renderer und Oberfläche: Pixel-Pipeline, gestreamtes Gelände mit Hügeln, Senken und Kratern,
  Figuren aus Quadern mit prozeduraler Animation und sichtbarer Ausrüstung, Effekte, HUD.

Bedienung: Zoomen mit zwei Fingern, Mausrad oder +/−; Tempo 1×/2×/4×. Beute landet in der **Tasche** (36 Plätze);
ausgerüstet wird von Hand im Menü „Ausrüstung“:

- **Held** – Puppe mit 13 Plätzen: Kopf, Hals, Ohrringe, Ring 1, Ring 2, Oberkörper, Umhang, Handschuhe, Hose,
  Schuhe, Waffe, Nebenhand (von Zweihändern blockiert) und Aura. Antippen zeigt den Gegenstand, „Ablegen“.
- **Tasche** – Filter nach Platz, Sortierung (Neueste, Seltenheit, Platz, Stufe), ▲ markiert Verbesserungen.
  Die Karte vergleicht mit dem angelegten Gegenstand (grün/rot: Leben, Schaden, DPS, Rüstung, Kritisch,
  Angriffe/s, Regeneration, Zauberkraft, Bewegung). „Ausrüsten“, „Zerlegen“, „Schlechteres zerlegen“.
  Ist die Tasche voll, wird der schwächste Gegenstand automatisch zerlegt.
- **Werte** – alle Werte inkl. Aura, letzte Beute, neues Spiel.

Ausrüstung ist am Helden sichtbar (spitzer Zauberhut, Goldkette, Umhang, Hose, Stiefel, Aura-Ring …) und sieht
so aus, wie sie heißt: Ein **löchriger** Hut hat Löcher, ein **zerlumpter** Umhang einen ausgefransten Saum,
**rostige** und **verbeulte** Rüstung hat Rostflecken und Dellen, dazu **geflickt**, **verkohlt**, **vergoldet**,
**stachelig**, **runenbesetzt**, **juwelenbesetzt**, **knochenbesetzt**, **frostig** und **flammend**. Das Aussehen
wird aus dem Gegenstand selbst erzeugt (gleicher Gegenstand → gleiches Aussehen) und steht auf der Karte unter
„Aussehen“. Einzigartige Gegenstände haben ein festes Erkennungszeichen.
Der Spielstand wird im Browser gespeichert (falls erlaubt).
