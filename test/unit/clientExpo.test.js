const { expect } = require("chai");
const { associerExpo, optionsVisuelExpo, EXPO_SANS_PDF } = require("../../client/src/utils/expo.js");

const catalogue = (nom) => ({ name: `./server/public/LM/1_100x210/${nom}` });
const pdfExpo = (nom, ref) => ({ nom, chemin: `//NAS/SESSIONS/2026-11 NOVEMBRE/170248 LM CHARTRES EXPO/${nom}`, ref });

describe("client/utils/expo", () => {
  // 170248 : 6 panneaux, un PDF avec logo par réf LM.
  const pdfs = [
    pdfExpo("Gaïa 100X210+BLANC 94964427 MAT.pdf", "94964427"),
    pdfExpo("ZELLIE SAUGE 100x210+BLANC 94964000 BRILLANT.pdf", "94964000"),
  ];

  it("remplace le visuel catalogue par le PDF expo de même réf LM", () => {
    const ligne = { id: 1, formatTauroValue: "Deco_Std_125x260", selectedFileObject: catalogue("GAIA 100x210+BLANC 94964427 MAT.pdf") };
    const { rows, surMesure } = associerExpo([ligne], pdfs);
    expect(surMesure).to.deep.equal([]);
    expect(rows[0].expo).to.equal(true);
    expect(rows[0].selectedFileObject.name).to.equal(pdfs[0].chemin);
    expect(rows[0].prodBlanc).to.equal(true);
    expect(rows[0].status).to.equal("Prêt");
    expect(rows[0].checked).to.equal(true);
  });

  it("retrouve la réf dans les champs Gamesys quand le catalogue n'a rien trouvé", () => {
    const { rows } = associerExpo([{ id: 1, formatTauroValue: "x", selectedFileObject: null, articleReference: "94964000" }], pdfs);
    expect(rows[0].expoPdf).to.equal("ZELLIE SAUGE 100x210+BLANC 94964000 BRILLANT.pdf");
    expect(rows[0].prodBlanc).to.equal(true);
  });

  it("170302 : deux lignes de même réf partagent un PDF « _2ex »", () => {
    const deux = [pdfExpo("TERRAZZO Adagio 125x210 94956899 MAT_2ex.pdf", "94956899")];
    const l = (id) => ({ id, formatTauroValue: "x", selectedFileObject: catalogue("TERRAZZO ADAGIO 125x210 94956899 MAT.pdf") });
    const { rows } = associerExpo([l(1), l(2)], deux);
    expect(rows.map((r) => r.expoPdf)).to.deep.equal([deux[0].nom, deux[0].nom]);
  });

  it("ne laisse jamais une ligne d'une commande expo partir avec le visuel catalogue en silence", () => {
    const ligne = { id: 1, formatTauroValue: "x", checked: true, selectedFileObject: catalogue("MASSA 100x210 94956927 BRILLANT.pdf") };
    const { rows } = associerExpo([ligne], pdfs);
    expect(rows[0].status).to.equal(EXPO_SANS_PDF);
    expect(rows[0].checked).to.equal(false);
    expect(optionsVisuelExpo(rows[0]).map((o) => o.text)).to.deep.equal([
      "EXPO · Gaïa 100X210+BLANC 94964427 MAT",
      "EXPO · ZELLIE SAUGE 100x210+BLANC 94964000 BRILLANT",
    ]);
  });

  it("170137 : PDF sans réf relié par format et décor, réf prise sur la ligne Gamesys", () => {
    const arche = [
      { nom: "ARCHE tricolor 125x255+BLANC EXPO gauche MAT.pdf", chemin: "//NAS/t.pdf", ref: null },
      { nom: "ARCHE TOURTERELLE 100x255+BLANC EXPO droit MAT.pdf", chemin: "//NAS/o.pdf", ref: null },
    ];
    const lignes = [
      { id: 1, libelle: "ARCHE TRICOLOR 125x255cm", formatVisu: "125x255", articleReference: "94953525", formatTauroValue: "x" },
      { id: 2, libelle: "ARCHE TOURTERELLE 100x255cm (M)", formatVisu: "100x255", articleReference: "94922896", formatTauroValue: "x" },
    ];
    const { rows, surMesure } = associerExpo(lignes, arche);
    expect(surMesure).to.deep.equal([]);
    expect(rows.map((r) => [r.expoPdf, r.expoRef, r.status])).to.deep.equal([
      [arche[0].nom, "94953525", "Prêt"],
      [arche[1].nom, "94922896", "Prêt"],
    ]);
  });

  it("un PDF expo sans réf (plusieurs panneaux) envoie la ligne vers la voie sur-mesure", () => {
    const sansRef = [{ nom: "163049 LM BREST KaolinSauge H210cm(2)Expo +BLANC BRILL.pdf", chemin: "//NAS/x.pdf", ref: null }];
    const { rows, surMesure } = associerExpo([{ id: 1, selectedFileObject: null }], sansRef);
    expect(surMesure).to.have.length(1);
    expect(rows[0]).to.include({ expo: true, surMesure: true, surMesureKind: "visuel" });
  });

  it("ignore profils, kits et teinte masse ; rien ne change sans PDF expo", () => {
    const autres = [{ id: 1, type: "profils_kits" }, { id: 2, teinteMasse: true }];
    expect(associerExpo(autres, pdfs).rows).to.deep.equal(autres);
    expect(associerExpo(autres, []).rows).to.equal(autres);
  });
});
