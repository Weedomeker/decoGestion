/*
  En-tête d'une image PEC v2 (raster Tauro, comme les envoie Asanti) : 4096 octets.
    0x00 « PEC IMAGE » (ou « Pec Image »), 0x0C version, 0x10 identifiant (16 octets : Asanti y écrit
    l'ImgID en ASCII, les mires Agfa un GUID binaire), 0x20 taille de l'en-tête, 0x24 nb de canaux,
    0x28 bits par pixel, 0x30 dpi X, 0x34 dpi Y, 0x3C pixels X, 0x40 pixels Y, 0x50 tuiles 512×512,
    0x58 noms des canaux (0x28 octets chacun, « Cyan_2 » = 2e rangée de têtes Cyan).
  Données en tuiles de 512×512 pixels à 1 bit : taille = en-tête + ⌈X/512⌉ × ⌈Y/512⌉ × canaux × 32 768.
*/
"use strict";
const fs = require("fs");

const OFFSET_ID = 16;
const TAILLE_ID = 16;

function lireEnTetePec(fichier) {
  const fd = fs.openSync(fichier, "r");
  const h = Buffer.alloc(4096);
  try {
    fs.readSync(fd, h, 0, h.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  const magie = h.subarray(0, 9).toString("latin1");
  if (magie.toUpperCase() !== "PEC IMAGE") throw new Error(`${fichier} : en-tête .pec inattendu (« ${magie} »)`);
  const canaux = h.readUInt32LE(36);
  const noms = [];
  for (let i = 0; i < canaux; i++) {
    const o = 0x58 + 0x28 * i;
    noms.push(
      h
        .subarray(o, o + 0x20)
        .toString("latin1")
        .replace(/\0.*$/s, ""),
    );
  }
  return {
    magie,
    version: h.readUInt32LE(12),
    tailleEnTete: h.readUInt32LE(32),
    canaux,
    bits: h.readUInt32LE(40),
    dpiX: h.readUInt32LE(48),
    dpiY: h.readUInt32LE(52),
    pxX: h.readUInt32LE(60),
    pxY: h.readUInt32LE(64),
    noms,
    taille: fs.statSync(fichier).size,
  };
}

module.exports = { lireEnTetePec, OFFSET_ID, TAILLE_ID };
