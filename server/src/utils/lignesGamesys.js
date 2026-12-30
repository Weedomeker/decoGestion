// Un job peut couvrir plusieurs lignes Gamesys : deux sous-dossiers de même référence sont imprimés
// en une fois (170279/02 et /03, 10 ex chacun → un job de 20). Chaque ligne garde ici sa quantité et
// son prix, pour être enregistrée séparément : sinon une seule Deco portait les 20 ex et l'autre
// restait « A lancer », prise ensuite pour un doublon.
// `lignes` (visuel) et `lignes2` (2e panneau d'une crédence) : [{ cmd, sousDossier, ex, prix }], en
// panneaux. Posées à la première fusion seulement.
const CHAMPS = {
  1: { lignes: "lignes", cmd: "cmd", sousDossier: "sousDossier", prix: "prix" },
  2: { lignes: "lignes2", cmd: "cmd2", sousDossier: "sousDossier2", prix: "prix2" },
};

const total = (job) => parseInt(job.panneaux || job.ex) || 0;
const quantite = (job, n) => (job.panneaux ? { panneaux: n, ex: Math.ceil(n / 2) } : { ex: n });

function lignesDe(job, panneau) {
  const c = CHAMPS[panneau];
  if (job[c.lignes]?.length) return job[c.lignes].map((l) => ({ ...l }));
  return [{ cmd: job[c.cmd], sousDossier: job[c.sousDossier], ex: total(job), prix: job[c.prix] }];
}

// Une ligne sans sous-dossier (saisie manuelle) rejoint celle de la même commande.
function ajouterLigne(lignes, ligne) {
  const meme = lignes.find(
    (l) =>
      String(l.cmd) === String(ligne.cmd) &&
      (!l.sousDossier || !ligne.sousDossier || l.sousDossier === ligne.sousDossier),
  );
  if (!meme) return [...lignes, ligne];
  meme.ex += ligne.ex;
  meme.sousDossier = meme.sousDossier || ligne.sousDossier;
  meme.prix = meme.prix ?? ligne.prix;
  return lignes;
}

// Prend les panneaux de `debut` à `debut + nombre` dans les lignes, dans l'ordre.
function tranche(lignes, debut, nombre) {
  const parts = [];
  let position = 0;
  for (const l of lignes) {
    const ex = Math.min(position + l.ex, debut + nombre) - Math.max(position, debut);
    if (ex > 0) parts.push({ ...l, ex });
    position += l.ex;
  }
  return parts;
}

// Lignes à enregistrer, ajustées à la quantité réelle du job (modifiable dans la file) : le surplus va
// à la dernière, une ligne sans panneau lancé est omise et reste « A lancer ».
function lignesAEnregistrer(job, panneau = 1) {
  const lignes = lignesDe(job, panneau);
  const voulu = total(job);
  const couvert = lignes.reduce((s, l) => s + l.ex, 0);
  if (voulu >= couvert) {
    lignes[lignes.length - 1].ex += voulu - couvert;
    return lignes;
  }
  const parts = tranche(lignes, 0, voulu);
  return parts.length ? parts : [{ ...lignes[0], ex: voulu }];
}

function fusionnerJob(existant, nouveau) {
  const panneaux = existant.cmd2 !== undefined && existant.sousDossier2 !== undefined ? [1, 2] : [1];
  for (const p of panneaux) {
    const ajouts = lignesDe(nouveau, p);
    existant[CHAMPS[p].lignes] = ajouts.reduce(ajouterLigne, lignesAEnregistrer(existant, p));
  }
  // Tous les sous-dossiers fusionnés (clés du journal Tauro)
  existant.sousDossiers = [
    ...new Set([...(existant.sousDossiers || [existant.sousDossier]), nouveau.sousDossier].filter(Boolean)),
  ];
  if (nouveau.panneaux) {
    existant.panneaux = (existant.panneaux || parseInt(existant.ex) * 2) + nouveau.panneaux;
    existant.ex = Math.ceil(existant.panneaux / 2);
  } else {
    existant.ex = parseInt(existant.ex) + parseInt(nouveau.ex);
  }
  return existant;
}

// Prise en stock partielle : les premiers panneaux viennent du stock, le reste part en production.
// Chaque part ne garde que ses sous-dossiers.
function partagerJob(job, stockQty) {
  const part = (debut, nombre) => {
    const resultat = { ...job, ...quantite(job, nombre) };
    for (const p of [1, 2]) {
      const c = CHAMPS[p];
      if (!job[c.lignes]?.length) continue;
      const lignes = tranche(lignesAEnregistrer(job, p), debut, nombre);
      resultat[c.lignes] = lignes;
      resultat[c.cmd] = lignes[0].cmd;
      resultat[c.sousDossier] = lignes[0].sousDossier;
      resultat[c.prix] = lignes[0].prix;
      if (p === 1) resultat.sousDossiers = lignes.map((l) => l.sousDossier).filter(Boolean);
    }
    return resultat;
  };
  return { stock: part(0, stockQty), production: part(stockQty, total(job) - stockQty) };
}

module.exports = { fusionnerJob, partagerJob, lignesAEnregistrer };
