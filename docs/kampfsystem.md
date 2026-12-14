# Kampfsystem

Ziel: Der Held soll sich durch **Horden** kämpfen, die ihn umzingeln – und dabei klug wirken. Es gibt keine
Klassen; der Stil entsteht aus der **Waffe** (Kombo), den **Fertigkeiten der Gegenstände** und der **Taktik**,
die der Spieler einstellt. Alles bleibt eine deterministische Simulation (`src/sim/`), die Darstellung liest nur
Zustand und Ereignisse.

## 1. Waffe = Kampfstil (Kombo)

Jede Waffenart hat eine Kombo aus 2–3 Schlägen mit echter Trefferform (`COMBOS` in `data.ts`):
Kegel (`cone`), Kreis (`circle`, optional vor dem Helden), Linie (`line`, Sprungstich) und Geschoss (`bolt`).
Nach `COMBO_RESET` (1,6 s) ohne Schlag beginnt die Kombo von vorn.

| Waffe | Kombo | Besonderheit |
|---|---|---|
| Fäuste | Faustkampf | ein kurzer Kegel |
| Schwert | Klingentanz | Hieb, Gegenhieb, weiter Rundschlag (Finisher) |
| Axt | Holzfäller | zwei Hacken, dann Drehschlag im Kreis |
| Streitkolben | Erdbrecher | langsam, Bodenschlag vor dem Helden: Fläche + Betäubung |
| Dolch | Schattenstich | schnelle Stiche, dann Sprungstich (Linie) mit Extra-Krit |
| Stab | Arkane Geschosse | durchbohrende Geschosse auf Distanz |

## 2. Fertigkeiten von Gegenständen

Gegenstände können „**Gewährt: X**“ tragen (Karte im Menü). Bis zu **4** Fertigkeiten sind aktiv
(`activeSkills`, Reihenfolge der Plätze, keine Doppelten). Basistypen bringen feste Fertigkeiten mit
(Glut-Aura → Meteor, Frost-Aura → Frostnova, Schatten → Blutsauger, Heilig → Eisrüstung, Schilde → Schildstoß),
andere Plätze würfeln nach Seltenheit (`SKILL_CHANCE`), Unikate haben feste. Der Startumhang gewährt die Ausweichrolle.

| Fertigkeit | Abklingzeit | Wirkung |
|---|---|---|
| Wirbelwind | 9 s | 2 s drehen, trifft alles im Umkreis, bewegt sich dabei |
| Meteor | 7 s | Einschlag in die dichteste Gruppe (Krater) |
| Frostnova | 9 s | Eisring, Schaden + 3 s Verlangsamung |
| Kettenblitz | 4,5 s | springt über 5 Gegner, schockt (mehr Krits) |
| Ausweichrolle | 5 s | rollt aus der Umzingelung, kurz unverwundbar |
| Schildstoß | 7 s | Kegel nach vorn, Rückstoß + Betäubung |
| Dolchfächer | 6 s | 9 durchbohrende Dolche im Fächer |
| Kriegsschrei | 14 s | Gegner fliehen 2,5 s |
| Blutsauger | 16 s | 6 s: Treffer heilen 30 % des Schadens |
| Eisrüstung | 18 s | Schild schluckt 30 % des Lebens, 8 s |

**Synergien:** Meteor auf verlangsamte (Frostnova-)Gegner → **Dampfexplosion** (Extra-Flächenschaden).
Geschockte Gegner (Kettenblitz) werden öfter kritisch getroffen.

## 3. Taktik (Gambits)

Im Menü-Tab **Taktik**: eine **Grundhaltung** und eine geordnete Liste von Regeln „**Wenn** Bedingung →
**dann** Aktion“. Jeder Tick werden die Regeln von oben nach unten geprüft; je Art (Fertigkeit, Bewegung, Ziel)
gilt die erste passende. „Übrige Fertigkeiten nach Gefühl“ (`auto`) nutzt alle Fertigkeiten, die keine eigene Regel haben,
mit eingebauter Vernunft (z. B. Wirbelwind erst ab mehreren Gegnern in Reichweite).

- Grundhaltungen: **Durchbrechen** (nach vorn kämpfen), **Stellung halten** (stehen bleiben, Gegner kommen lassen),
  **Umkreisen** (auf Abstand bleiben, Fernkampf-tauglich).
- Bedingungen: immer, Geschoss/Bodenangriff droht, ≥ n Gegner in 3 m, umzingelt, Leben unter n %,
  Boss/Elite in der Nähe, Schützen in der Nähe, Schwarm ≥ n Gegner.
- Aktionen: jede Fertigkeit, „Übrige Fertigkeiten nach Gefühl“, Bewegung (Ausweichen seitwärts, Zurückweichen,
  Umkreisen, Stellung halten, Durchbrechen), Ziel (Elite/Boss zuerst, Schützen zuerst).
- Standard: droht → ausweichen · umzingelt → Rolle · Leben < 35 % → Eisrüstung · < 50 % → Blutsauger ·
  ≥ 4 in 3 m → Wirbelwind · Boss → Elite zuerst · Schützen → Schützen zuerst · < 25 % → zurückweichen ·
  immer → übrige Fertigkeiten nach Gefühl.
- Geändert wird nur über Befehle (`tactic`, `tacticAdd`, `tacticDel`, `tacticMove`, `tacticReset`, `stance`) –
  deterministisch und Teil des Spielstands (max. 12 Regeln).

## 4. Begegnungen und Gegnerrollen

Begegnungen werden gewichtet gewürfelt (`ENCOUNTERS`), mit Mindest-Gefahr:
**Rudel** (klassisch), **Schwarm/Horde** (10–40 schwache Gegner, Gefahr ≥ 3, kommen in Wellen aus einer Richtung
und umzingeln), **Elite** (Gefahr ≥ 6, Affix: Schnell, Gepanzert, Explosiv, Vampirisch – mit Gefolge),
**Schützen** (Gefahr ≥ 5), **Anstürmer** (Wölfe, Gefahr ≥ 6) und **Gemischt** (Gefahr ≥ 7).

Rollen (`ROLES`): Schwarm (Ringplätze um den Helden), Nahkampf, Brecher (schwer, viel Rückstoß nötig),
Fernkampf (zielt sichtbar, schießt ausweichbare Pfeile, hält Abstand), Zauberer (Bodenfeuer mit Warnkreis),
Anstürmer (holt aus, springt in gerader Linie). Neue Gegner: **Grabspinne** (Schwarm), **Knochenschütze**,
**Aschekultist**. Explosive Elite hinterlässt eine Explosion mit Warnkreis.

Ausweichen: Der Held sieht Geschosse, Warnkreise, Boss-Stampfer und Sprünge (`threat()`, 0,15 s
Reaktionszeit) und weicht seitlich aus, wenn die Regel „droht → ausweichen“ aktiv ist.

## 5. Darstellung

Schwärme kommen mit Staubwolken, Gegner der Schwarmarten (Ratte, Fledermaus, Spinne, Wolf, Moorwesen) werden
als **Instanzen** gezeichnet (`crowd.ts`) – 40 Gegner ≈ 200–220 Draw Calls. Kombo-Bögen je Trefferform,
Trefferstopp und Rückstoß, Fertigkeits-Effekte (Wirbelring, Blitzketten, Dampf, Eissplitter, Schrei),
zusammengefasste Schadenszahlen („6× 67“), Killserien („Massaker ×10“), Fertigkeitsleiste mit Abklingzeit.

## 6. Offene Ideen

- **Talente / Prägung:** Waffen gewinnen durch Nutzung Erfahrung und schalten einen Kombo-Zusatz frei
  (z. B. Axt-Drehschlag zieht Gegner heran), oder Fertigkeiten „prägen“ sich auf einen Gegenstand.
- Fertigkeits-Stufen (Seltenheit des gewährenden Gegenstands erhöht Schaden/Radius).
- Elemente und Widerstände (Feuer brennt, Kälte verlangsamt, Blitz schockt) als vollständiges System.
- Weitere Bedingungen: „Gegner hinter mir“, „Fertigkeit X bereit“, „Elite mit Affix Y“.
- Rufbare Begleiter (Skelett, Wolf) als Fertigkeit.
- Horden-Ereignisse: „Die Flut“ – 100 Ratten, Belohnung bei Überleben.
- Gegnerische Schilde (Frontschutz, nur von hinten/mit Schildstoß zu brechen).
