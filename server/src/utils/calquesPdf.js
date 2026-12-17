// Copie d'une page d'un PDF à l'autre en gardant ses calques (contenu optionnel) affichés ou masqués.
// Un calque masqué par la créa (170435 : « infos », trait magenta sur le bord) doit le rester. Un nouveau
// document sans la liste des calques (/OCProperties du catalogue) affiche tout, et le RIP l'imprime :
// c'est ce que faisaient embedPdf / embedPage seuls.
// La page et la liste passent par le même copieur, qui garde la correspondance de chaque objet copié :
// la liste désigne ainsi les calques de la page copiée, et seulement ceux qu'elle utilise.
// Plusieurs pages (crédences amalgamées) ajoutent leurs calques à la même liste, chacune avec son état.
const { PDFArray, PDFDict, PDFName, PDFObjectCopier, PDFPage, PDFRef } = require("pdf-lib");

const N = (nom) => PDFName.of(nom);
const LISTES_D = ["Order", "RBGroups", "Locked", "AS"];

const estCalque = (o) =>
  o instanceof PDFDict && ["OCG", "OCMD"].includes(o.lookupMaybe(N("Type"), PDFName)?.decodeText());

// Recopie `objet` de la source : un calque devient sa copie (ou disparaît s'il n'a pas été copié avec la
// page), tout autre objet indirect est recopié en direct, comme les listes d'ordre d'Illustrator.
function filtreur(source, doc, copieur) {
  const copies = copieur.traversedObjects;
  if (!(copies instanceof Map)) throw new Error("pdf-lib : correspondance des objets copiés introuvable (calques)");
  const filtrer = (o) => {
    if (o instanceof PDFRef) {
      const cible = source.context.lookup(o);
      if (estCalque(cible)) return copies.get(o);
      return cible === undefined ? undefined : filtrer(cible);
    }
    if (o instanceof PDFArray) return doc.context.obj(o.asArray().map(filtrer).filter((v) => v !== undefined));
    if (o instanceof PDFDict) {
      const d = doc.context.obj({});
      for (const [cle, v] of o.entries()) {
        const f = filtrer(v);
        if (f !== undefined) d.set(cle, f);
      }
      return d;
    }
    return copieur.copy(o);
  };
  return filtrer;
}

const tableau = (dict, cle) => dict?.lookupMaybe(N(cle), PDFArray)?.asArray() || [];

function ajouterCalques(source, doc, copieur) {
  const calques = source.catalog.lookupMaybe(N("OCProperties"), PDFDict);
  if (!calques) return;
  const filtrer = filtreur(source, doc, copieur);
  const ocgs = tableau(filtrer(calques), "OCGs");
  if (!ocgs.length) return;
  const d = filtrer(calques.lookupMaybe(N("D"), PDFDict) || doc.context.obj({}));
  // État explicite de chaque calque : un « BaseState OFF » ne vaudrait pas pour les calques d'une autre page.
  const baseOff = d.lookupMaybe(N("BaseState"), PDFName)?.decodeText() === "OFF";
  const on = tableau(d, "ON");
  const off = baseOff ? ocgs.filter((r) => !on.includes(r)) : tableau(d, "OFF");

  let liste = doc.catalog.lookupMaybe(N("OCProperties"), PDFDict);
  if (!liste) {
    liste = doc.context.obj({ OCGs: [], D: {} });
    doc.catalog.set(N("OCProperties"), liste);
  }
  const ajouter = (dict, cle, valeurs) => {
    if (!valeurs.length) return;
    let t = dict.lookupMaybe(N(cle), PDFArray);
    if (!t) dict.set(N(cle), (t = doc.context.obj([])));
    valeurs.forEach((v) => t.push(v));
  };
  const dCible = liste.lookup(N("D"), PDFDict);
  ajouter(liste, "OCGs", ocgs);
  ajouter(dCible, "ON", ocgs.filter((r) => !off.includes(r)));
  ajouter(dCible, "OFF", off);
  for (const cle of LISTES_D) ajouter(dCible, cle, tableau(d, cle));
}

// Page de `source` prête pour `doc.embedPages`, ses calques ajoutés à la liste de `doc`.
function copierPageAvecCalques(source, page, doc) {
  const copieur = PDFObjectCopier.for(source.context, doc.context);
  const noeud = copieur.copy(page.node);
  ajouterCalques(source, doc, copieur);
  return PDFPage.of(noeud, doc.context.nextRef(), doc);
}

// Remplace `doc.embedPage(page)` pour une page d'un autre PDF.
async function embarquerPage(doc, source, page) {
  const [embarquee] = await doc.embedPages([copierPageAvecCalques(source, page, doc)]);
  return embarquee;
}

module.exports = { copierPageAvecCalques, embarquerPage };
