// Creature genetics on ONE shared body plan: a species is only a set of deviations from a generic
// animal, so any two creatures can be crossed and every gene blends smoothly.
// Diploid inheritance with LINKAGE: genes sit on "chromosomes" (one per body block: head, body, limbs,
// tail, skin, colour). A parent passes one chromosome per block, with crossover between neighbouring
// genes → children inherit coherent parts (a wolf head on a tiger body) instead of pure noise.
// Continuous genes: expressed = dominance-weighted mix of both alleles (dominance itself is heritable
// and drifts). Discrete traits: Mendelian dominant / recessive with hidden carriers and mutations.
import { rng } from './builder';

interface GeneDef { label: string; group: string; min: number; max: number; def: number; hidden?: boolean }
const G = (label: string, group: string, min: number, max: number, def: number, hidden = false): GeneDef => ({ label, group, min, max, def, hidden });

export const CONT: Record<string, GeneDef> = {
  size: G('Größe', 'Körper', 0.2, 2.2, 1), bodyLen: G('Rumpflänge', 'Körper', 0.3, 1.8, 1),
  chest: G('Brust', 'Körper', 0.08, 0.4, 0.2), waist: G('Taille', 'Körper', 0.06, 0.38, 0.16), hip: G('Hüfte', 'Körper', 0.08, 0.38, 0.18),
  depth: G('Rumpfhöhe', 'Körper', 0.55, 1.6, 1.1), hump: G('Buckel', 'Körper', 0, 1, 0), bellySag: G('Bauch', 'Körper', 0, 1, 0.2),
  biped: G('Zweibeinig', 'Körper', 0, 1, 0), upright: G('Aufrecht', 'Körper', 0, 1, 0.3),
  shell: G('Panzer', 'Körper', 0, 1, 0), scutes: G('Hornplatten', 'Körper', 0, 1, 0),
  neckLen: G('Halslänge', 'Kopf', 0, 1.2, 0.12), neckRaise: G('Halshaltung', 'Kopf', -0.3, 1.3, 0.3), neckGirth: G('Halsdicke', 'Kopf', 0.03, 0.35, 0.13),
  headSize: G('Kopfgröße', 'Kopf', 0.05, 0.26, 0.14), headWidth: G('Kopfbreite', 'Kopf', 0.6, 1.6, 1), melon: G('Stirnwulst', 'Kopf', 0, 1, 0),
  snoutLen: G('Schnauze', 'Kopf', 0, 0.6, 0.12), snoutTaper: G('Schnauzenspitze', 'Kopf', 0, 0.95, 0.4), snoutFlat: G('Flache Schnauze', 'Kopf', 0, 1, 0),
  beak: G('Schnabel', 'Kopf', 0, 1, 0), beakCol: G('Schnabelfarbe', 'Kopf', 0, 1, 0.5),
  trunk: G('Rüssel', 'Kopf', 0, 1, 0), tusks: G('Stoßzähne', 'Kopf', 0, 1, 0), fangs: G('Reißzähne', 'Kopf', 0, 1, 0), teeth: G('Zahnreihe', 'Kopf', 0, 1, 0),
  eyeSize: G('Augengröße', 'Kopf', 0.4, 2.4, 1), eyeFront: G('Augen vorn', 'Kopf', 0, 1, 0.1), eyeAmber: G('Bernsteinaugen', 'Kopf', 0, 1, 0.3),
  earLen: G('Ohrlänge', 'Kopf', 0, 0.45, 0.1), earWidth: G('Ohrbreite', 'Kopf', 0, 0.3, 0.06), earUp: G('Ohrstellung', 'Kopf', 0, 1, 0.7), earRound: G('Runde Ohren', 'Kopf', 0, 1, 0.3),
  hornLen: G('Hornlänge', 'Kopf', 0.05, 0.8, 0.2), hornCurl: G('Hornkrümmung', 'Kopf', -1, 1.8, 0.3), hornSpread: G('Hornspreizung', 'Kopf', 0, 1, 0.3),
  noseHorn: G('Nasenhorn', 'Kopf', 0, 1, 0), antlers: G('Geweih', 'Kopf', 0, 1, 0), ruff: G('Backenbart', 'Kopf', 0, 1, 0), faceMask: G('Gesichtsmaske', 'Kopf', 0, 1, 0.2),
  frontLeg: G('Vorderbeine', 'Glieder', 0, 1.4, 0.6), hindLeg: G('Hinterbeine', 'Glieder', 0, 1.4, 0.62), legThick: G('Beindicke', 'Glieder', 0.015, 0.2, 0.06),
  crouch: G('Sprungbeine', 'Glieder', 0, 1, 0.2), splay: G('Spreizbeine', 'Glieder', 0, 1, 0), shoulder: G('Schulterblätter', 'Glieder', 0, 1, 0.2),
  paw: G('Pfoten', 'Glieder', 0, 0.2, 0.06), hoof: G('Hufe', 'Glieder', 0, 1, 0), talons: G('Vogelfüße', 'Glieder', 0, 1, 0), fin: G('Flossenform', 'Glieder', 0, 1, 0),
  wings: G('Flügel', 'Flügel', 0, 1, 0), wingSpan: G('Spannweite', 'Flügel', 0, 1.6, 0.8), membrane: G('Flughaut', 'Flügel', 0, 1, 0), wingSpread: G('Flügelhaltung', 'Flügel', 0, 1, 0), wingTip: G('Dunkle Schwingen', 'Flügel', 0, 1, 0),
  tailLen: G('Schwanzlänge', 'Schwanz', 0, 1.6, 0.5), tailThick: G('Schwanzdicke', 'Schwanz', 0.01, 0.25, 0.04), tailCurve: G('Schwanzbogen', 'Schwanz', -0.9, 0.9, 0.4),
  tailHook: G('Schwanzhaken', 'Schwanz', 0, 1, 0), tailBush: G('Buschschwanz', 'Schwanz', 0, 1, 0), fluke: G('Fluke', 'Schwanz', 0, 0.6, 0), caudal: G('Schwanzflosse', 'Schwanz', 0, 0.6, 0),
  tailFeathers: G('Schwanzfedern', 'Schwanz', 0, 1, 0), puff: G('Puschel', 'Schwanz', 0, 0.2, 0), dorsal: G('Rückenflosse', 'Schwanz', 0, 0.4, 0),
  fur: G('Fell', 'Haut', 0, 1, 0.7), belly: G('Bauchaufhellung', 'Haut', 0, 1, 0.6), stripes: G('Streifen', 'Haut', 0, 1, 0), stripeFreq: G('Streifendichte', 'Haut', 4, 30, 12),
  spots: G('Flecken', 'Haut', 0, 1, 0), spotSize: G('Fleckengröße', 'Haut', 0.03, 0.4, 0.12),
  tailTip: G('Dunkle Schwanzspitze', 'Haut', 0, 1, 0), earTip: G('Dunkle Ohren', 'Haut', 0, 1, 0),
  fr: G('Farbe vorne R', 'Farbe', 0.03, 0.95, 0.4, true), fg: G('Farbe vorne G', 'Farbe', 0.03, 0.95, 0.35, true), fb: G('Farbe vorne B', 'Farbe', 0.03, 0.95, 0.3, true),
  rr: G('Farbe hinten R', 'Farbe', 0.03, 0.95, 0.4, true), rg: G('Farbe hinten G', 'Farbe', 0.03, 0.95, 0.35, true), rb: G('Farbe hinten B', 'Farbe', 0.03, 0.95, 0.3, true),
};

const col = (r: number, g: number, b: number, r2 = r, g2 = g, b2 = b) => ({ fr: r, fg: g, fb: b, rr: r2, rg: g2, rb: b2 });
type Def = Record<string, number>;
export const SPECIES_DEF: Record<string, { color: string; pre: string; suf: string; genes: Def; disc: Record<string, [0 | 1, 0 | 1]> }> = {
  Tiger: { color: '#e0862a', pre: 'Tig', suf: 'ger', disc: { horns: [1, 0], glow: [0, 1] }, genes: { bodyLen: 1.25, chest: 0.24, waist: 0.17, hip: 0.2, depth: 1.2, neckLen: 0.1, neckRaise: 0.1, neckGirth: 0.14, headSize: 0.185, headWidth: 1.15, snoutLen: 0.06, snoutTaper: 0.1, fangs: 0.7, eyeAmber: 1, earLen: 0.085, earWidth: 0.075, earUp: 0.9, earRound: 1, frontLeg: 0.5, hindLeg: 0.55, legThick: 0.085, crouch: 0.3, paw: 0.12, shoulder: 0.6, tailLen: 1, tailThick: 0.05, tailCurve: 0.45, tailHook: 0.75, belly: 0.9, stripes: 1, stripeFreq: 26, faceMask: 0.9, tailTip: 1, earTip: 0.9, ruff: 0.7, ...col(0.8, 0.4, 0.1) } },
  Hase: { color: '#c9b08a', pre: 'Has', suf: 'ase', disc: { horns: [1, 0] }, genes: { size: 0.45, bodyLen: 0.6, chest: 0.17, waist: 0.16, hip: 0.22, depth: 1.05, neckLen: 0.05, neckRaise: 0.45, neckGirth: 0.11, headSize: 0.13, snoutLen: 0.07, eyeSize: 1.6, eyeAmber: 0.1, earLen: 0.34, earWidth: 0.065, earUp: 0.85, earRound: 0.15, frontLeg: 0.3, hindLeg: 0.72, legThick: 0.04, crouch: 0.9, paw: 0.1, tailLen: 0.06, tailCurve: -0.6, puff: 0.09, fur: 1, belly: 0.85, faceMask: 0.3, earTip: 0.6, ...col(0.47, 0.38, 0.29) } },
  Delfin: { color: '#4f8fc8', pre: 'Del', suf: 'fin', disc: { glow: [1, 0] }, genes: { size: 1.15, bodyLen: 1.25, chest: 0.27, waist: 0.25, hip: 0.2, depth: 1, neckLen: 0.02, neckRaise: 0, neckGirth: 0.25, headSize: 0.15, melon: 0.85, snoutLen: 0.3, snoutTaper: 0.8, teeth: 0.3, eyeSize: 0.7, eyeAmber: 0, earLen: 0, earWidth: 0, frontLeg: 0.22, hindLeg: 0, legThick: 0.055, crouch: 0, paw: 0, fin: 1, tailLen: 0.8, tailThick: 0.12, tailCurve: 0, fluke: 0.38, dorsal: 0.2, fur: 0, belly: 0.9, faceMask: 0, ...col(0.33, 0.4, 0.47) } },
  Steinbock: { color: '#8f8478', pre: 'Stein', suf: 'bock', disc: { horns: [1, 1], mane: [1, 0] }, genes: { size: 0.85, bodyLen: 0.75, chest: 0.2, hip: 0.17, depth: 1.3, neckLen: 0.24, neckRaise: 0.75, neckGirth: 0.1, headSize: 0.11, headWidth: 0.85, snoutLen: 0.15, snoutTaper: 0.5, eyeAmber: 0.9, earLen: 0.1, earWidth: 0.035, earUp: 0.15, earRound: 0.1, hornLen: 0.5, hornCurl: 1.3, hornSpread: 0.2, frontLeg: 0.7, hindLeg: 0.75, legThick: 0.038, crouch: 0.15, paw: 0.035, hoof: 1, shoulder: 0.3, tailLen: 0.1, tailCurve: -0.4, puff: 0.03, fur: 0.85, belly: 0.45, faceMask: 0.35, tailTip: 0.3, ...col(0.36, 0.31, 0.26) } },
  Bulle: { color: '#5a3a28', pre: 'Bul', suf: 'ulle', disc: { horns: [1, 1] }, genes: { size: 1.3, bodyLen: 1.05, chest: 0.3, waist: 0.25, hip: 0.24, depth: 1.35, hump: 0.7, bellySag: 0.5, neckLen: 0.08, neckRaise: 0.1, neckGirth: 0.22, headSize: 0.15, headWidth: 1.2, snoutLen: 0.1, snoutTaper: 0.05, eyeSize: 0.8, eyeAmber: 0, earLen: 0.08, earWidth: 0.05, earUp: 0.2, hornLen: 0.35, hornCurl: -0.6, hornSpread: 1, frontLeg: 0.5, hindLeg: 0.55, legThick: 0.08, hoof: 1, shoulder: 0.5, tailLen: 0.6, tailThick: 0.025, tailCurve: 0.9, puff: 0.05, fur: 0.4, belly: 0.15, faceMask: 0.1, ...col(0.2, 0.13, 0.09, 0.17, 0.11, 0.08) } },
  Krokodil: { color: '#5e7a3a', pre: 'Kro', suf: 'dil', disc: { glow: [1, 0] }, genes: { size: 1.2, bodyLen: 1.3, chest: 0.2, waist: 0.2, hip: 0.19, depth: 0.62, neckLen: 0.05, neckRaise: -0.05, neckGirth: 0.17, headSize: 0.12, headWidth: 1.2, snoutLen: 0.5, snoutTaper: 0.45, snoutFlat: 0.85, teeth: 1, eyeSize: 0.8, eyeAmber: 1, earLen: 0, earWidth: 0, frontLeg: 0.28, hindLeg: 0.32, legThick: 0.05, crouch: 0.2, splay: 0.9, paw: 0.07, tailLen: 1.4, tailThick: 0.15, tailCurve: 0, scutes: 1, fur: 0, belly: 0.7, ...col(0.21, 0.27, 0.14) } },
  Storch: { color: '#e8e4dc', pre: 'Stor', suf: 'orch', disc: {}, genes: { size: 0.75, bodyLen: 0.5, chest: 0.19, waist: 0.17, hip: 0.15, biped: 1, upright: 0.25, neckLen: 0.5, neckRaise: 0.9, neckGirth: 0.055, headSize: 0.07, snoutLen: 0.42, snoutTaper: 0.95, beak: 1, beakCol: 1, eyeSize: 0.8, earLen: 0, earWidth: 0, frontLeg: 0.3, wings: 1, wingSpan: 0.8, wingSpread: 0.05, wingTip: 1, hindLeg: 1.15, legThick: 0.018, crouch: 0.1, talons: 1, paw: 0.05, tailLen: 0.1, tailThick: 0.05, tailCurve: 0.2, tailFeathers: 0.6, fur: 0.3, belly: 0, faceMask: 0, ...col(0.86, 0.85, 0.82) } },
  Wolf: { color: '#7d7f85', pre: 'Wol', suf: 'olf', disc: { horns: [1, 0] }, genes: { size: 0.85, chest: 0.2, waist: 0.14, hip: 0.17, depth: 1.25, neckLen: 0.14, neckRaise: 0.3, headSize: 0.13, snoutLen: 0.2, snoutTaper: 0.5, fangs: 0.6, eyeAmber: 1, earLen: 0.13, earWidth: 0.06, earUp: 1, earRound: 0, frontLeg: 0.62, hindLeg: 0.66, legThick: 0.045, crouch: 0.3, paw: 0.08, shoulder: 0.3, tailLen: 0.65, tailThick: 0.05, tailCurve: 0.7, tailBush: 1, fur: 1, belly: 0.7, faceMask: 0.6, ruff: 0.5, ...col(0.38, 0.37, 0.36, 0.29, 0.28, 0.27) } },
  Bär: { color: '#6a4a30', pre: 'Bä', suf: 'bär', disc: { horns: [0, 1] }, genes: { size: 1.2, bodyLen: 0.9, chest: 0.3, waist: 0.28, hip: 0.28, depth: 1.15, hump: 0.4, bellySag: 0.5, neckLen: 0.08, neckRaise: 0.25, neckGirth: 0.2, headSize: 0.16, headWidth: 1.1, snoutLen: 0.12, snoutTaper: 0.35, fangs: 0.3, eyeSize: 0.7, eyeAmber: 0, earLen: 0.06, earWidth: 0.06, earUp: 0.9, earRound: 1, frontLeg: 0.5, hindLeg: 0.48, legThick: 0.11, crouch: 0.1, paw: 0.15, tailLen: 0.06, tailThick: 0.05, fur: 1, belly: 0.2, ...col(0.25, 0.17, 0.11) } },
  Elefant: { color: '#9a9590', pre: 'Ele', suf: 'fant', disc: {}, genes: { size: 2, bodyLen: 0.95, chest: 0.3, waist: 0.3, hip: 0.28, depth: 1.2, bellySag: 0.5, neckLen: 0.03, neckRaise: 0.2, neckGirth: 0.22, headSize: 0.2, melon: 0.35, snoutLen: 0.03, snoutTaper: 0.3, trunk: 1, tusks: 0.7, eyeSize: 0.5, eyeAmber: 0, earLen: 0.26, earWidth: 0.28, earUp: 0.05, earRound: 0.9, frontLeg: 0.62, hindLeg: 0.62, legThick: 0.14, crouch: 0, paw: 0.14, hoof: 0.4, tailLen: 0.4, tailThick: 0.025, tailCurve: 0.9, puff: 0.03, fur: 0.1, belly: 0.1, ...col(0.35, 0.33, 0.32) } },
  Hai: { color: '#5b6b78', pre: 'Ha', suf: 'hai', disc: { glow: [0, 1] }, genes: { size: 1.3, bodyLen: 1.35, chest: 0.22, waist: 0.2, hip: 0.14, neckLen: 0.01, neckRaise: 0, neckGirth: 0.21, headSize: 0.14, headWidth: 1.1, snoutLen: 0.2, snoutTaper: 0.6, snoutFlat: 0.3, teeth: 1, eyeSize: 0.5, eyeAmber: 0, earLen: 0, earWidth: 0, frontLeg: 0.3, hindLeg: 0, legThick: 0.05, crouch: 0, paw: 0, fin: 1, tailLen: 1, tailThick: 0.08, tailCurve: -0.1, caudal: 0.45, dorsal: 0.3, fur: 0, belly: 0.95, faceMask: 0, ...col(0.3, 0.34, 0.38) } },
  Eule: { color: '#a07a4a', pre: 'Eu', suf: 'eule', disc: { glow: [1, 0] }, genes: { size: 0.4, bodyLen: 0.45, chest: 0.22, waist: 0.2, hip: 0.18, depth: 1.25, biped: 1, upright: 0.9, neckLen: 0.01, neckRaise: 0.5, neckGirth: 0.2, headSize: 0.19, headWidth: 1.3, snoutLen: 0.05, snoutTaper: 0.9, beak: 1, beakCol: 0.15, eyeSize: 2.3, eyeFront: 1, eyeAmber: 1, earLen: 0.08, earWidth: 0.04, earUp: 1, earRound: 0, frontLeg: 0.3, wings: 1, wingSpan: 0.8, wingSpread: 0.1, wingTip: 0.3, hindLeg: 0.28, legThick: 0.04, talons: 1, paw: 0.06, tailLen: 0.15, tailThick: 0.05, tailCurve: 0.3, tailFeathers: 0.5, fur: 0.9, belly: 0.7, faceMask: 0.8, spots: 0.4, spotSize: 0.06, ...col(0.42, 0.33, 0.22) } },
  Fledermaus: { color: '#3a302c', pre: 'Fleder', suf: 'maus', disc: { glow: [1, 1] }, genes: { size: 0.35, bodyLen: 0.5, chest: 0.18, waist: 0.15, hip: 0.14, biped: 0.7, upright: 0.6, neckLen: 0.03, neckRaise: 0.4, neckGirth: 0.12, headSize: 0.15, snoutLen: 0.07, snoutTaper: 0.5, fangs: 0.5, eyeSize: 0.8, eyeAmber: 0, earLen: 0.28, earWidth: 0.1, earUp: 0.95, earRound: 0.1, frontLeg: 0.3, wings: 1, wingSpan: 1.5, membrane: 1, wingSpread: 0.8, hindLeg: 0.2, legThick: 0.025, talons: 0.6, paw: 0.03, tailLen: 0.2, tailThick: 0.02, fur: 0.9, belly: 0.3, ...col(0.17, 0.14, 0.13) } },
  Schildkröte: { color: '#6b6a3a', pre: 'Schild', suf: 'kröte', disc: {}, genes: { size: 0.7, bodyLen: 0.8, chest: 0.28, waist: 0.3, hip: 0.27, depth: 0.7, shell: 1, neckLen: 0.2, neckRaise: 0.2, neckGirth: 0.07, headSize: 0.08, snoutLen: 0.05, snoutTaper: 0.5, beak: 0.6, beakCol: 0.1, eyeSize: 0.8, earLen: 0, earWidth: 0, frontLeg: 0.25, hindLeg: 0.25, legThick: 0.055, splay: 0.8, paw: 0.06, tailLen: 0.12, tailThick: 0.04, fur: 0, belly: 0.5, ...col(0.33, 0.33, 0.2, 0.25, 0.22, 0.13) } },
  Giraffe: { color: '#d4a24a', pre: 'Gir', suf: 'affe', disc: { horns: [1, 1], mane: [1, 0] }, genes: { size: 1.3, bodyLen: 0.85, chest: 0.2, waist: 0.16, hip: 0.17, depth: 1.3, neckLen: 1.05, neckRaise: 1.15, neckGirth: 0.07, headSize: 0.1, headWidth: 0.8, snoutLen: 0.16, snoutTaper: 0.4, eyeSize: 1.1, eyeAmber: 0, earLen: 0.08, earWidth: 0.04, earUp: 0.3, hornLen: 0.08, hornCurl: 0, hornSpread: 0.2, frontLeg: 1.15, hindLeg: 1, legThick: 0.035, hoof: 1, paw: 0.04, tailLen: 0.5, tailThick: 0.02, tailCurve: 0.9, puff: 0.04, fur: 0.4, belly: 0.6, spots: 1, spotSize: 0.13, ...col(0.78, 0.56, 0.27) } },
  Nashorn: { color: '#8a8580', pre: 'Nas', suf: 'horn', disc: { horns: [1, 0] }, genes: { size: 1.5, bodyLen: 1.05, chest: 0.29, waist: 0.27, hip: 0.26, depth: 1.15, hump: 0.3, bellySag: 0.4, neckLen: 0.06, neckRaise: 0.05, neckGirth: 0.22, headSize: 0.16, headWidth: 0.9, snoutLen: 0.25, snoutTaper: 0.2, noseHorn: 1, eyeSize: 0.5, eyeAmber: 0, earLen: 0.1, earWidth: 0.04, earUp: 0.8, frontLeg: 0.42, hindLeg: 0.45, legThick: 0.11, hoof: 0.6, paw: 0.1, tailLen: 0.25, tailThick: 0.02, tailCurve: 0.9, puff: 0.02, fur: 0.05, belly: 0.1, scutes: 0.25, ...col(0.36, 0.35, 0.33) } },
  Hirsch: { color: '#8a5530', pre: 'Hir', suf: 'irsch', disc: { horns: [1, 0] }, genes: { bodyLen: 0.85, chest: 0.2, waist: 0.15, hip: 0.17, depth: 1.3, neckLen: 0.3, neckRaise: 0.7, neckGirth: 0.1, headSize: 0.11, headWidth: 0.85, snoutLen: 0.17, snoutTaper: 0.45, eyeSize: 1.2, eyeAmber: 0, earLen: 0.14, earWidth: 0.06, earUp: 0.5, antlers: 1, frontLeg: 0.8, hindLeg: 0.85, legThick: 0.035, crouch: 0.25, hoof: 1, paw: 0.035, tailLen: 0.1, tailThick: 0.03, tailCurve: -0.3, belly: 0.6, faceMask: 0.4, ...col(0.45, 0.28, 0.15) } },
};
export const SPECIES = Object.keys(SPECIES_DEF);
export const SPECIES_COLOR: Record<string, string> = Object.fromEntries([...SPECIES.map((s) => [s, SPECIES_DEF[s].color]), ['Mutation', '#c060e0']]);

export const DISC: Record<string, { label: string; mode: 'dominant' | 'recessive'; sym: string }> = {
  horns: { label: 'Hörner', mode: 'recessive', sym: 'h' },
  mane: { label: 'Mähne / Bart', mode: 'dominant', sym: 'M' },
  glow: { label: 'Glutaugen', mode: 'recessive', sym: 'g' },
  spikes: { label: 'Stachelrücken', mode: 'dominant', sym: 'S' },
};

export interface Allele { v: number; d: number; src: string }
export interface DAllele { on: boolean; src: string }
export interface Genome {
  id: number; name: string; gen: number; seed: number;
  cont: Record<string, [Allele, Allele]>;
  disc: Record<string, [DAllele, DAllele]>;
  parents?: [string, string];
  mutations: string[];
  saved?: boolean;
}
export type Pheno = Record<string, number>;

let nextId = 1;
export function pureBred(sp: string): Genome {
  const def = SPECIES_DEF[sp];
  const cont: Genome['cont'] = {}, disc: Genome['disc'] = {};
  for (const k in CONT) { const v = def.genes[k] ?? CONT[k].def; cont[k] = [{ v, d: 0.5, src: sp }, { v, d: 0.5, src: sp }]; }
  for (const k in DISC) { const a = def.disc[k] ?? [0, 0]; disc[k] = [{ on: !!a[0], src: sp }, { on: !!a[1], src: sp }]; }
  return { id: nextId++, name: sp, gen: 0, seed: 11 + SPECIES.indexOf(sp) * 17, cont, disc, mutations: [] };
}

const BLOCKS = [...new Set(Object.values(CONT).map((g) => g.group))];
export function breed(f: Genome, m: Genome, seed: number, mutationRate = 0.04, crossover = 0.15): Genome {
  const r = rng(seed);
  const gauss = () => (r.next() + r.next() + r.next() - 1.5) * 1.15;
  const cont: Genome['cont'] = {}, disc: Genome['disc'] = {};
  const mutations: string[] = [];
  const gamete = (p: Genome) => {
    const out: Record<string, Allele> = {};
    for (const block of BLOCKS) {
      let chrom = r.next() < 0.5 ? 0 : 1;
      for (const k in CONT) {
        if (CONT[k].group !== block) continue;
        if (r.next() < crossover) chrom ^= 1;
        out[k] = p.cont[k][chrom];
      }
    }
    return out;
  };
  const gf = gamete(f), gm = gamete(m);
  for (const k in CONT) {
    const def = CONT[k], span = def.max - def.min;
    cont[k] = [gf[k], gm[k]].map((a) => {
      let v = a.v + gauss() * 0.02 * span, src = a.src;
      if (r.next() < mutationRate * 0.35) { v += gauss() * 0.3 * span; src = 'Mutation'; mutations.push(def.label); }
      return { v: Math.min(def.max, Math.max(def.min, v)), d: Math.min(1, Math.max(0.08, a.d + gauss() * 0.3)), src };
    }) as [Allele, Allele];
  }
  for (const k in DISC) {
    disc[k] = [f.disc[k][r.next() < 0.5 ? 0 : 1], m.disc[k][r.next() < 0.5 ? 0 : 1]].map((a) => {
      if (r.next() < mutationRate * 0.6) { mutations.push(DISC[k].label); return { on: !a.on, src: 'Mutation' }; }
      return { ...a };
    }) as [DAllele, DAllele];
  }
  const g: Genome = { id: nextId++, name: '', gen: Math.max(f.gen, m.gen) + 1, seed, cont, disc, parents: [f.name, m.name], mutations };
  g.name = makeName(g);
  return g;
}

/** Freeze a morph preview into a real genome (alleles weighted by the slider position). */
export function blendGenome(f: Genome, m: Genome, t: number, seed: number): Genome {
  const pf = express(f), pm = express(m);
  const main = (g: Genome, k: string) => Object.entries(shares(g, k)).sort((a, b) => b[1] - a[1])[0][0];
  const cont: Genome['cont'] = {}, disc: Genome['disc'] = {};
  for (const k in CONT) {
    const v = pf[k] + (pm[k] - pf[k]) * t;
    cont[k] = [{ v, d: Math.max(0.05, 1 - t), src: main(f, k) }, { v, d: Math.max(0.05, t), src: main(m, k) }];
  }
  for (const k in DISC) disc[k] = (t < 0.5 ? f : m).disc[k].map((a) => ({ ...a })) as [DAllele, DAllele];
  const g: Genome = { id: nextId++, name: '', gen: Math.max(f.gen, m.gen) + 1, seed, cont, disc, parents: [f.name, m.name], mutations: [] };
  g.name = makeName(g);
  return g;
}

export function traitOn(g: Genome, k: string) {
  const [a, b] = g.disc[k];
  return DISC[k].mode === 'dominant' ? a.on || b.on : a.on && b.on;
}
export function genotype(g: Genome, k: string) {
  const up = DISC[k].sym.toUpperCase(), lo = DISC[k].sym.toLowerCase();
  const causing = DISC[k].mode === 'dominant' ? up : lo, other = causing === up ? lo : up;
  return g.disc[k].map((a) => (a.on ? causing : other)).sort((x, y) => (x === up ? -1 : y === up ? 1 : 0)).join('');
}
export function express(g: Genome): Pheno {
  const p: Pheno = {};
  for (const k in CONT) { const [a, b] = g.cont[k]; p[k] = (a.v * a.d + b.v * b.d) / (a.d + b.d); }
  for (const k in DISC) p[k] = traitOn(g, k) ? 1 : 0;
  return p;
}
export function blendPheno(a: Pheno, b: Pheno, t: number): Pheno {
  const p: Pheno = {};
  for (const k in a) p[k] = a[k] + (b[k] - a[k]) * t;
  return p;
}
export function shares(g: Genome, k: string): Record<string, number> {
  const out: Record<string, number> = {};
  const [a, b] = g.cont[k], s = a.d + b.d;
  out[a.src] = (out[a.src] ?? 0) + a.d / s;
  out[b.src] = (out[b.src] ?? 0) + b.d / s;
  return out;
}
export function ancestry(g: Genome): Record<string, number> {
  const out: Record<string, number> = {};
  const keys = Object.keys(CONT);
  for (const k of keys) for (const [s, w] of Object.entries(shares(g, k))) out[s] = (out[s] ?? 0) + w / keys.length;
  return out;
}
export function makeName(g: Genome) {
  const a = Object.entries(ancestry(g)).filter(([s]) => s !== 'Mutation').sort((x, y) => y[1] - x[1]);
  if (!a.length) return 'Unding';
  const P = (s: string) => SPECIES_DEF[s]?.pre ?? s.slice(0, 3), Q = (s: string) => SPECIES_DEF[s]?.suf ?? s.slice(-3);
  let n = a[0][1] > 0.86 || a.length < 2 ? a[0][0] + 'ling' : P(a[0][0]) + Q(a[1][0]);
  n = n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
  const tags = [traitOn(g, 'horns') && 'gehörnt', traitOn(g, 'glow') && 'glutäugig', traitOn(g, 'spikes') && 'stachlig', traitOn(g, 'mane') && 'bemähnt'].filter(Boolean);
  return tags.length ? `${n} (${tags.join(', ')})` : n;
}

// ---- persistence: plain JSON, robust against genes added later ----
export function serialize(gs: Genome[]) { return JSON.stringify(gs.map(({ id: _id, ...g }) => g)); }
export function deserialize(json: string): Genome[] {
  const arr = JSON.parse(json) as Omit<Genome, 'id'>[];
  return arr.map((g) => {
    const src = Object.values(g.cont ?? {})[0]?.[0]?.src ?? 'Mutation';
    const cont: Genome['cont'] = {}, disc: Genome['disc'] = {};
    for (const k in CONT) cont[k] = g.cont?.[k] ?? [{ v: CONT[k].def, d: 0.5, src }, { v: CONT[k].def, d: 0.5, src }];
    for (const k in DISC) disc[k] = g.disc?.[k] ?? [{ on: false, src }, { on: false, src }];
    return { ...g, cont, disc, id: nextId++, saved: true, mutations: g.mutations ?? [] };
  });
}
