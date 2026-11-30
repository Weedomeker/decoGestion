/*
  Fiche d'une mire Agfa : dossier `Diagnostics` de la Tauro (D:\Data\Jobs\Diagnostics\<mire>), avec
  PrintJob.xml (image, position, feuille, réglages d'impression), printingparams.xml et le .pec.
  Les chemins du PrintJob (« D:\data\Jobs\… ») sont ceux de la Tauro : le fichier est repris par son
  nom dans le dossier lu (partage \\Tauroh3300\d\…).
  Attention : la taille d'image déclarée (ImageResource) est souvent générique (99 × 63,8 cm pour
  NozzleCheckWhite_RtR, dont l'image fait 67,2 cm) ; seule l'image .pec fait foi.
*/
"use strict";
const fs = require("fs");
const path = require("path");

const attr = (xml, el, nom) => {
  const m = new RegExp(`<${el}\\b[^>]*\\s${nom}="([^"]*)"`).exec(xml);
  return m ? m[1] : undefined;
};
const dansDossier = (dossier, cheminTauro) =>
  path.join(dossier, path.basename(String(cheminTauro).replace(/\\/g, "/")));

function lireMire(dossier) {
  const pj = fs.readFileSync(path.join(dossier, "PrintJob.xml"), "utf8");
  const ppFichier = path.join(dossier, "printingparams.xml");
  const printingparams = fs.existsSync(ppFichier) ? fs.readFileSync(ppFichier, "utf8") : "";
  const seps = [...pj.matchAll(/<ImageSeparation\b[^>]*Resource="([^"]+)"/g)];
  if (seps.length !== 1) throw new Error(`${dossier} : mire à ${seps.length} images, une seule est prise en charge`);
  const tache = (/<PrintTask\b([^>]*)>/.exec(pj) || [])[1] || "";
  const t = (n) => (new RegExp(`\\s${n}="([^"]*)"`).exec(tache) || [])[1];
  const vignette = attr(pj, "Layout", "Thumbnail");
  return {
    nomAgfa: attr(pj, "PrintJob", "Name"),
    pec: dansDossier(dossier, seps[0][1]),
    vignette: vignette ? dansDossier(dossier, vignette) : null,
    position: { x: +attr(pj, "Image", "XPosition"), y: +attr(pj, "Image", "YPosition") }, // µm
    feuille: { largeur: +attr(pj, "SheetResource", "Width"), hauteur: +attr(pj, "SheetResource", "Height") }, // µm
    tache: Object.fromEntries(
      [
        "Quality",
        "NumberOfPasses",
        "FastScanResolution",
        "SlowScanResolution",
        "UniDirection",
        "LeadingLampPower",
        "TrailingLampPower",
        "SS_StepFactor",
        "Density_Color",
        "MaskingType",
        "MaskingValue",
        "ThrowDistanceOffset",
        "DefaultThrowDistance",
      ].map((n) => [n, t(n)]),
    ),
    plusieursTaches: (pj.match(/<PrintTask\b/g) || []).length > 1,
    printingparams,
  };
}

module.exports = { lireMire };
