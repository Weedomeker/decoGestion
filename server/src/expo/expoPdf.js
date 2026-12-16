const fs = require("fs").promises;
const { moisRecherches, dansDossier } = require("../surMesure/sessionPdf");
const { extractRefFromFilename } = require("../services/referencesCheckService");

// Expo : panneau dont la créa a refait le visuel avec un logo en plus. Les PDF sont rangés dans le
// dossier du mois (clé `EXPO` de config.json, le plus souvent « SESSIONS PRINTSA ») :
//   « 170163 LM ROQUES SUR GARONNE EXPO\MASSA 150x210 94922908 BRILLANT.pdf » (dossier EXPO)
//   « 163049 LM BREST KaolinSauge H210cm(2)Expo +BLANC BRILL.pdf »            (fichier EXPO)
// Le mot EXPO, dans le dossier ou dans le fichier, fait foi : un PDF sur-mesure de la même commande
// sans ce mot n'est pas un expo.

const BAT_RE = /[\s_-]BAT\d*\.pdf$/i;
const EXPO_RE = /expo/i;
const PDF_RE = /\.pdf$/i;

// Numéro en tête du nom. Tolère un chiffre tapé deux fois (« 1700137 » pour 170137), vu chez les créa :
// le mot EXPO, exigé en plus, évite de prendre la commande d'un autre.
function commenceParNumero(nom, numero) {
  const tete = String(nom).match(/^\d+/)?.[0];
  if (!tete) return false;
  if (tete === numero) return true;
  if (tete.length !== numero.length + 1) return false;
  for (let i = 1; i < tete.length; i++) {
    if (tete[i] === tete[i - 1] && tete.slice(0, i) + tete.slice(i + 1) === numero) return true;
  }
  return false;
}

// Exemplaires écrits par la créa dans le nom : « …MAT_2ex.pdf », « (2) », sinon null.
function exemplairesDuNom(nom) {
  const m = String(nom).match(/[_\s-](\d+)\s*ex\b/i);
  return m ? Number(m[1]) : null;
}

async function lister(dossier) {
  try {
    return await fs.readdir(dossier, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function decrire(dossier, nom) {
  const chemin = dansDossier(dossier, nom);
  const { mtimeMs } = await fs.stat(chemin);
  return { nom, chemin, dossier: dossier.split("/").pop(), mtimeMs, ref: extractRefFromFilename(nom, "LM"), ex: exemplairesDuNom(nom) };
}

// PDF expo d'une commande, le plus récent d'abord : fichiers « <n°> … EXPO … .pdf » et tous les PDF
// des dossiers « <n°> … EXPO », dans la racine et les dossiers du mois courant et précédent.
async function trouverPdfExpo(racine, numero, date = new Date()) {
  if (!racine || !/^\d+$/.test(String(numero))) return [];
  numero = String(numero);
  const mois = moisRecherches(date);
  const entreesRacine = await lister(racine);
  const dossiers = [
    racine,
    ...entreesRacine
      .filter((e) => e.isDirectory() && mois.some((m) => e.name.startsWith(m)))
      .map((e) => dansDossier(racine, e.name)),
  ];

  const trouves = [];
  for (const dossier of dossiers) {
    const entrees = dossier === racine ? entreesRacine : await lister(dossier);
    for (const e of entrees) {
      if (!commenceParNumero(e.name, numero) || !EXPO_RE.test(e.name)) continue;
      if (e.isFile() && PDF_RE.test(e.name) && !BAT_RE.test(e.name)) {
        trouves.push(decrire(dossier, e.name));
      } else if (e.isDirectory()) {
        const sous = dansDossier(dossier, e.name);
        for (const f of await lister(sous)) {
          if (f.isFile() && PDF_RE.test(f.name) && !BAT_RE.test(f.name) && !f.name.startsWith(".")) {
            trouves.push(decrire(sous, f.name));
          }
        }
      }
    }
  }
  const pdfs = await Promise.all(trouves);
  return pdfs.sort((a, b) => b.mtimeMs - a.mtimeMs).map(({ nom, chemin, dossier, ref, ex }) => ({ nom, chemin, dossier, ref, ex }));
}

module.exports = { trouverPdfExpo, commenceParNumero, exemplairesDuNom };
