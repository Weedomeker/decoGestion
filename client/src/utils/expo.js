// Expo : panneau dont la créa a refait le visuel avec un logo, PDF rangé dans le dossier expo
// (« 170163 LM ROQUES SUR GARONNE EXPO\MASSA 150x210 94922908 BRILLANT.pdf »). Le serveur
// (GET /expo/:numero) liste ces PDF ; ici chaque ligne de la commande reçoit le sien.
//   - PDF avec une réf LM : job standard, seul le visuel change (le PDF expo remplace le catalogue).
//   - PDF sans réf (« 163049 … H210cm(2)Expo +BLANC BRILL.pdf ») : voie sur-mesure, PDF découpé en panneaux.

const REGEX_BLANC = /\+\s*blanc\b/i;
const REF_LM = /(?<!\d)\d{8}(?!\d)/;

export const EXPO_SANS_PDF = "Expo : PDF avec logo introuvable";

const nomFichier = (chemin) => String(chemin || "").split(/[\\/]/).pop();

// Réf LM de la ligne : celle du visuel catalogue retenu, sinon les champs Gamesys.
function refsLigne(row) {
  const refs = [nomFichier(row.selectedFileObject?.name).match(REF_LM)?.[0]];
  for (const champ of ["reference", "codeTarif", "modele", "articleReference"]) {
    const m = String(row[champ] || "").match(REF_LM);
    if (m) refs.push(m[0]);
  }
  return refs.filter(Boolean);
}

export const estLigneVisuel = (row) => row.type !== "profils_kits" && !row.teinteMasse;

const normaliser = (texte) =>
  String(texte || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

// Format écrit dans un nom (« 125x255 », « 100X210 »), sinon null : un PDF « H210cm(2) » couvre
// plusieurs panneaux et relève de la voie sur-mesure.
const formatDuNom = (nom) => normaliser(nom).match(/(?<![\d.,])(\d{2,3})\s*x\s*(\d{2,3})(?![\d.,])/)?.slice(1, 3).join("x") || null;

// Premier mot du décor (« ARCHE TRICOLOR 125x255cm » → « arche »), suivi du second s'il existe.
function motsDecor(row) {
  const libelle = normaliser(row.deco || row.libelle).replace(/\d.*$/, "");
  return libelle.split(/[^a-z]+/).filter((m) => m.length >= 3).slice(0, 2);
}

// PDF expo d'une ligne : même réf LM d'abord ; à défaut (170137 : « ARCHE tricolor 125x255+BLANC
// EXPO gauche MAT.pdf », sans réf), même format et mêmes mots du décor. Un PDF sert une fois,
// sauf s'il est seul pour sa ligne (170302 : « _2ex » pour deux lignes).
export function pdfExpoDeLigne(row, pdfs, dejaPris = new Set()) {
  const premierLibre = (liste) => liste.find((p) => !dejaPris.has(p.chemin)) || liste[0] || null;
  const refs = refsLigne(row);
  const memeRef = pdfs.filter((p) => p.ref && refs.includes(p.ref));
  if (memeRef.length) return premierLibre(memeRef);
  const format = normaliser(row.formatVisu);
  const mots = motsDecor(row);
  if (!format || mots.length === 0) return null;
  const memeDecor = pdfs.filter(
    (p) => !p.ref && formatDuNom(p.nom) === format && mots.every((m) => normaliser(p.nom).includes(m)),
  );
  return premierLibre(memeDecor);
}

export const refExpo = (row, pdf) => pdf.ref || refsLigne(row)[0] || undefined;

export function ligneExpo(row, pdf, candidats = []) {
  return {
    ...row,
    expo: true,
    expoCandidats: candidats,
    expoPdf: pdf.nom,
    // PDF sans réf : celle de la ligne Gamesys, contrôlée par le serveur comme une réf de visuel.
    expoRef: refExpo(row, pdf),
    selectedFile: pdf.chemin,
    selectedFileObject: { name: pdf.chemin },
    prodBlanc: REGEX_BLANC.test(pdf.nom),
    candidates: [],
    checked: !!row.formatTauroValue,
    status: row.formatTauroValue ? "Prêt" : "Format Tauro requis",
  };
}

// Options de la liste des visuels d'une ligne expo : ses PDF expo d'abord, puis le catalogue.
export function optionsVisuelExpo(row) {
  return (row.expoCandidats || []).map((p) => ({
    key: `expo:${p.chemin}`,
    text: `EXPO · ${p.nom.replace(/\.[^/.]+$/, "")}`,
    value: p.chemin,
  }));
}

// Lignes visuels d'une commande expo. Retourne { rows, surMesure } : `surMesure` = lignes à passer
// par /sur-mesure/panneaux (PDF expo de plusieurs panneaux, sans réf ni format), déjà marquées expo.
export function associerExpo(rows, pdfs) {
  if (!pdfs?.length) return { rows, surMesure: [] };
  const multiPanneaux = pdfs.filter((p) => !p.ref && !formatDuNom(p.nom));
  // Proposés dans la liste des visuels de chaque ligne, pour corriger une association à la main.
  const candidats = pdfs
    .filter((p) => p.ref || formatDuNom(p.nom))
    .map(({ nom, chemin, ref }) => ({ nom, chemin, ref }));
  const pris = new Set();
  const surMesure = [];
  const nouvelles = rows.map((row) => {
    if (!estLigneVisuel(row)) return row;
    const pdf = pdfExpoDeLigne(row, pdfs, pris);
    if (pdf) {
      pris.add(pdf.chemin);
      return ligneExpo(row, pdf, candidats);
    }
    if (multiPanneaux.length) {
      const ligne = { ...row, expo: true, surMesure: true, surMesureKind: "visuel" };
      surMesure.push(ligne);
      return ligne;
    }
    // Commande expo sans PDF pour cette ligne : jamais le visuel catalogue (sans logo) en silence.
    return { ...row, expo: true, expoCandidats: candidats, checked: false, status: EXPO_SANS_PDF };
  });
  return { rows: nouvelles, surMesure };
}
