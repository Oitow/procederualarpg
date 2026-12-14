# Gloomvale – Idle ARPG

Ein Idle-/Auto-Battler-ARPG im Geist von Diablo 2 / Path of Exile, dargestellt als isometrische 3D-Pixel-Art
(three.js, alles prozedural – keine Bild- oder Modelldateien). Der Held wandert automatisch eine endlose Straße
entlang durch Kiefernforst, Totenhain, Alte Ruinen und Nebelmoor. Gegner kommen von allen Seiten, er kämpft,
kämpft sich durch Horden, findet Beute und trägt sie sichtbar.

**Kampfsystem** (Details: [docs/kampfsystem.md](docs/kampfsystem.md)): Die **Waffe** bestimmt den Kampfstil – eine
Kombo mit echten Trefferformen (Schwert: Hiebe und weiter Rundschlag, Axt: Drehschlag, Streitkolben: Bodenschlag mit
Betäubung, Dolch: schnelle Stiche und Sprungstich, Stab: durchbohrende Geschosse). **Gegenstände gewähren
Fertigkeiten** (bis zu 4): Wirbelwind, Meteor, Frostnova, Kettenblitz, Ausweichrolle, Schildstoß, Dolchfächer,
Kriegsschrei, Blutsauger, Eisrüstung – mit Synergien (Meteor auf gefrorene Gegner → Dampfexplosion). In der
**Taktik** legt man Grundhaltung und Regeln „Wenn … dann …“ fest (z. B. „Wenn ≥ 4 Gegner in 3 m → Wirbelwind“).
Gegner kommen als Rudel, **Schwärme** von bis zu 40, **Eliten** (Schnell, Gepanzert, Explosiv, Vampirisch),
Schützengruppen, Anstürmer oder gemischt; Pfeile und Bodenfeuer sind sichtbar und ausweichbar.

Jedes Gebiet besteht aus **5 Etappen** (je 12 Kills, jede Etappe eine Gefahrenstufe höher, Fortschritt oben links:
„Etappe 3/5 · Totenhain“). Nach der letzten Etappe wartet der **Boss** des Gebiets mit eigenem Lebensbalken und
Spezialangriffen (Bodenstampfer mit Warnring und Krater, Diener rufen, Sturmangriff):
Grimmfang der Rudelvater (Kiefernforst), Morgrath der Knochenfürst (Totenhain), Vargul der Grabschänder
(Alte Ruinen) und Mutter Schlick (Nebelmoor). Bosse lassen garantiert seltene Beute fallen, oft ein Unikat.
Sieg → die Straße führt sichtbar ins nächste Gebiet („Neues Gebiet: …“), nach dem Nebelmoor beginnt Akt II.
Niederlage → zurück zur letzten Etappe, dort farmen und erneut versuchen. Der Schalter „Boss: auto / farmen“
entscheidet, ob der Held den Boss automatisch angreift oder die letzte Etappe weiter farmt.

```bash
npm install
npm run dev             # http://localhost:5173
npm test                # Simulation, Beute, Balance-Checks
npm run build:artifact  # eine einzelne HTML-Seite: dist-artifact/gloomvale.html
```

- `src/sim/` – reine Spiellogik (deterministisch, Tick-basiert, 2D-Ebene, ohne DOM). Balancing in `src/sim/data.ts`,
  Gegenstände (Seltenheit, Basistypen, Materialstufen, Affixe, Unikate, deutsche Namen) in `src/sim/items.ts`.
- `src/game/` – Renderer und Oberfläche: Pixel-Pipeline, gestreamtes Gelände mit Hügeln, Senken und Kratern,
  runde Figuren (Kugeln, Kapseln, gedrehte Profile) mit prozeduraler Animation und sichtbarer Ausrüstung, Bosse,
  Effekte, HUD.

Bedienung: Zoomen mit zwei Fingern, Mausrad oder +/−; Tempo 1×/2×/4×. Beute landet in der **Tasche** (36 Plätze);
ausgerüstet wird von Hand im Menü „Ausrüstung“:

- **Held** – Puppe mit 13 Plätzen: Kopf, Hals, Ohrringe, Ring 1, Ring 2, Oberkörper, Umhang, Handschuhe, Hose,
  Schuhe, Waffe, Nebenhand (von Zweihändern blockiert) und Aura. Antippen zeigt den Gegenstand, „Ablegen“.
- **Tasche** – Filter nach Platz, Sortierung (Neueste, Seltenheit, Platz, Stufe), ▲ markiert Verbesserungen.
  Die Karte vergleicht mit dem angelegten Gegenstand (grün/rot: Leben, Schaden, DPS, Rüstung, Kritisch,
  Angriffe/s, Regeneration, Zauberkraft, Bewegung). „Ausrüsten“, „Zerlegen“, „Schlechteres zerlegen“.
  Ist die Tasche voll, wird der schwächste Gegenstand automatisch zerlegt.
- **Taktik** – Grundhaltung (Durchbrechen / Stellung halten / Umkreisen) und Regelliste: an/aus, Bedingung, Wert,
  Aktion, ▲▼ sortieren, ✕ löschen, „Regel hinzufügen“, „Standard“. Darunter die aktiven Fertigkeiten.
- **Werte** – alle Werte inkl. Aura, letzte Beute, neues Spiel.

Unten links die Fertigkeitsleiste (4 Plätze mit Abklingzeit). Ausrüstung ist am Helden sichtbar (spitzer Zauberhut, Goldkette, Umhang, Hose, Stiefel, Aura-Ring …) und sieht
so aus, wie sie heißt: Ein **löchriger** Hut hat Löcher, ein **zerlumpter** Umhang einen ausgefransten Saum,
**rostige** und **verbeulte** Rüstung hat Rostflecken und Dellen, dazu **geflickt**, **verkohlt**, **vergoldet**,
**stachelig**, **runenbesetzt**, **juwelenbesetzt**, **knochenbesetzt**, **frostig** und **flammend**. Das Aussehen
wird aus dem Gegenstand selbst erzeugt (gleicher Gegenstand → gleiches Aussehen) und steht auf der Karte unter
„Aussehen“. Einzigartige Gegenstände haben ein festes Erkennungszeichen.
Der Spielstand wird im Browser gespeichert (falls erlaubt).
