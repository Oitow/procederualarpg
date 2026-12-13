# Gloomvale – Idle ARPG

Ein Idle-/Auto-Battler-ARPG im Geist von Diablo 2 / Path of Exile. Alles ist eine einfache Simulation
(Held, Welt, Gegner, Items als Zahlen) mit einer prozeduralen 2D-Ansicht. Der Held kämpft automatisch.

```bash
npm install
npm run dev             # http://localhost:5173
npm test                # Simulation + Balance-Checks
npm run build:artifact  # eine einzelne HTML-Seite in dist-artifact/
```

- `src/sim/` – reine Spiellogik (deterministisch, Tick-basiert, ohne DOM). Balancing in `src/sim/data.ts`.
- `src/view/` – Canvas-Szene und HUD, lesen nur den Zustand.
