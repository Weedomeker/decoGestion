/*
  Configuration des mires techniques (clé `miresTauro` de config.json, lue sans symlink) :
    {
      "fendmgr": "192.168.1.160:8891",          FEndMgr de la Tauro (adresse vue d'Asanti)
      "retour": "",                              decoGestion vu de la Tauro (aperçu des mires) ; vide :
                                                 adresse du poste sur le réseau de la Tauro + PORT du .env
      "MaxInk": "\\\\Tauroh3300\\d\\Data\\Jobs\\Diagnostics\\MaxInk",
      "NozzleCheckWhite": "\\\\Tauroh3300\\d\\Data\\Jobs\\Diagnostics\\NozzleCheckWhite_RtR",
      "support": "Papier", "epaisseur": 150,      support des mires (µm), papier 150 µm par défaut
      "throwDistanceOffset": 900,                facultatif : sinon celui de la mire Agfa
      "envoyerEnDev": false                      en dev, rien ne part vers la Tauro sauf si vrai
    }
  Incomplète ou absente : pas de mires (sessions inchangées).
*/
"use strict";
const os = require("os");
const { MIRE_BLANC, MIRE_SANS_BLANC } = require("../regles-tauro");

const texte = (v) => (typeof v === "string" ? v.trim() : "");

/**
 * Adresse de decoGestion vue de la Tauro : l'IPv4 du poste sur le même réseau /24 que le FEndMgr
 * (« localhost » désignerait la Tauro elle-même), sinon la première IPv4 externe ; null si aucune.
 */
function adresseRetour(fendmgr, { interfaces = os.networkInterfaces(), port = process.env.PORT || 8000 } = {}) {
  const ipv4 = Object.values(interfaces)
    .flat()
    .filter((i) => i && (i.family === "IPv4" || i.family === 4) && !i.internal && !i.address.startsWith("169.254."))
    .map((i) => i.address);
  const reseau = (ip) => ip.split(".").slice(0, 3).join(".");
  const hote = fendmgr.split(":")[0];
  const ip = ipv4.find((a) => reseau(a) === reseau(hote)) || ipv4[0];
  return ip ? `http://${ip}:${port}` : null;
}

function configMires(state, reseau = {}) {
  const c = state?.miresTauro;
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  const fendmgr = texte(c.fendmgr);
  const retour = texte(c.retour).replace(/\/+$/, "") || (fendmgr ? adresseRetour(fendmgr, reseau) : "");
  const dossiers = { [MIRE_SANS_BLANC]: texte(c[MIRE_SANS_BLANC]), [MIRE_BLANC]: texte(c[MIRE_BLANC]) };
  if (!fendmgr || !retour || !dossiers[MIRE_SANS_BLANC] || !dossiers[MIRE_BLANC]) return null;
  const nombre = (v) => (Number.isFinite(+v) && v !== "" && v !== null ? +v : undefined);
  return {
    fendmgr,
    retour,
    dossiers,
    support: texte(c.support) || "Papier",
    epaisseur: nombre(c.epaisseur) ?? 150,
    throwDistanceOffset: nombre(c.throwDistanceOffset),
    envoyerEnDev: c.envoyerEnDev === true,
  };
}

module.exports = { configMires, adresseRetour };
