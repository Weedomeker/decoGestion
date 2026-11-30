/*
  Mires techniques dans les sessions Tauro (regles-tauro.js, option { mires: true }) :
  en tête de session la mire du premier job imprimé (avec blanc → NozzleCheckWhite, sans blanc → MaxInk),
  puis une mire à chaque bascule de blanc ; chaque mire prend son propre n° d'ordre.
*/
"use strict";
const assert = require("node:assert/strict");
const regles = require("../../../server/src/tauro/regles-tauro");

let n = 0;
const ligne = (o = {}) => ({
  cmd: String(170000 + ++n),
  sousDossier: "00",
  deco: `DECOR ${n}`,
  fmtVis: "150x255",
  dibond: "151x260",
  finition: "Mat",
  ex: 5,
  prodBlanc: false,
  ...o,
});
const resume = (r) => {
  const mires = r.mires.map((m) => ({ ordre: m.ordre, nom: m.job }));
  const jobs = r.jobs.map((j) => ({ ordre: j.ordre, nom: j.job }));
  return [...mires, ...jobs]
    .sort((a, b) => a.ordre - b.ordre)
    .map((x) => x.nom.replace(/_1\d{5}_DECOR-\d+-150x255_5$/, ""));
};

describe("tauro/mires de session", () => {
  it("sans l'option : aucune mire, n° inchangés", () => {
    const r = regles.construireSession([ligne(), ligne({ prodBlanc: true })], { code: "S3011A", depart: 1 });
    assert.deepEqual(r.mires, []);
    assert.deepEqual(r.jobs.map((j) => j.ordre).sort(), [1, 2]);
    assert.equal(r.dernier, 2);
  });

  it("session qui commence sans blanc : MaxInk en tête, NozzleCheckWhite avant le premier job avec blanc", () => {
    const r = regles.construireSession([ligne(), ligne({ prodBlanc: true }), ligne()], {
      code: "S3011A",
      depart: 1,
      mires: true,
    });
    assert.deepEqual(resume(r), [
      "001_S3011A_MIRE_MaxInk",
      "002_S3011A_151x260_MAT",
      "003_S3011A_151x260_MAT",
      "004_S3011A_MIRE_NozzleCheckWhite",
      "005_S3011A_151x260_W_MAT",
    ]);
    assert.equal(r.dernier, 5);
    assert.deepEqual(
      r.mires.map((m) => [m.type, m.blanc]),
      [
        ["MaxInk", "N"],
        ["NozzleCheckWhite", "W"],
      ],
    );
  });

  it("session qui commence avec blanc : NozzleCheckWhite en tête", () => {
    const r = regles.construireSession([ligne({ prodBlanc: true }), ligne({ prodBlanc: true })], {
      code: "S3011B",
      depart: 7,
      mires: true,
    });
    assert.deepEqual(resume(r), [
      "007_S3011B_MIRE_NozzleCheckWhite",
      "008_S3011B_151x260_W_MAT",
      "009_S3011B_151x260_W_MAT",
    ]);
  });

  it("plusieurs formats : une mire à chaque bascule, aucune au changement de format sans bascule", () => {
    // 151x260 : sans puis avec blanc ; 126x260 commence avec blanc (état qui précède) puis sans
    const r = regles.construireSession(
      [
        ligne(),
        ligne({ prodBlanc: true }),
        ligne({ dibond: "126x260", prodBlanc: true }),
        ligne({ dibond: "126x260" }),
      ],
      { code: "S3011A", depart: 1, mires: true },
    );
    assert.deepEqual(
      resume(r).map((x) => x.replace(/^\d{3}_S3011A_/, "")),
      [
        "MIRE_MaxInk",
        "151x260_MAT",
        "MIRE_NozzleCheckWhite",
        "151x260_W_MAT",
        "126x260_W_MAT",
        "MIRE_MaxInk",
        "126x260_MAT",
      ],
    );
  });

  it("teinte masse (sans PDF) : ni mire de tête ni bascule ; une session de teinte masse seule n'a pas de mire", () => {
    const r = regles.construireSession(
      [ligne({ prodBlanc: true, sansPdf: true }), ligne(), ligne({ prodBlanc: true, sansPdf: true }), ligne()],
      { code: "S3011A", depart: 1, mires: true },
    );
    assert.deepEqual(
      r.mires.map((m) => m.type),
      ["MaxInk"],
    );
    const seule = regles.construireSession([ligne({ sansPdf: true })], { code: "S3011C", depart: 1, mires: true });
    assert.deepEqual(seule.mires, []);
  });

  it("découpage en sessions : chaque session a sa mire de tête, n° continus d'une session à l'autre", () => {
    const lignes = Array.from({ length: 20 }, (_, i) => ligne({ prodBlanc: i % 2 === 0 }));
    const r = regles.decouperSessions(lignes, { date: "2026-11-30", depart: 1, mires: true });
    assert.equal(r.sessions.length, 2);
    const [a, b] = r.sessions;
    assert.equal(a.mires[0].ordre, 1);
    assert.equal(b.depart, a.dernier + 1);
    assert.equal(b.mires[0].ordre, b.depart);
    assert.equal(r.suivant, b.dernier + 1);
    // toutes les mires et tous les jobs ont un n° distinct
    const nums = r.sessions.flatMap((s) => [...s.mires, ...s.jobs].map((x) => x.ordre));
    assert.equal(new Set(nums).size, nums.length);
  });

  it("préparation du lancement : option transmise ; une mire inscrite au journal fait suivre lettre et n°", () => {
    const L = require("../../../server/src/tauro/lancement-tauro");
    const p = L.preparerLancement(
      Array.from({ length: 10 }, () => ligne()),
      { date: "2026-11-30", mires: true },
    );
    assert.equal(p.sessions[0].mires[0].job, "001_S3011A_MIRE_MaxInk");
    const sans = L.preparerLancement(
      Array.from({ length: 10 }, () => ligne()),
      { date: "2026-11-30" },
    );
    assert.deepEqual(sans.sessions[0].mires, []);
    // Session précédente terminée par une mire n° 012 : la suivante part de B et 013
    const journal = [
      { date: "2026-11-30T09:00:00", job: "012_S3011A_MIRE_MaxInk", cle: "mire:012_S3011A_MIRE_MaxInk", cmd: "" },
    ];
    const suite = L.preparerLancement(
      Array.from({ length: 10 }, () => ligne()),
      { date: "2026-11-30", journal, mires: true },
    );
    assert.equal(suite.sessions[0].mires[0].job, "013_S3011B_MIRE_MaxInk");
  });
});
