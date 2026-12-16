const { expect } = require("chai");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { trouverPdfExpo, commenceParNumero, exemplairesDuNom } = require("../../server/src/expo/expoPdf");
const { mentionExpo, commentaireExpo } = require("../../server/src/expo/mention");
const { decouperNom } = require("../../server/src/surMesure/imposition");
const { vernisDuNom } = require("../../server/src/surMesure/apparierPanneaux");
const { donneesEtiquette } = require("../../server/src/stickers/donneesEtiquette");
const createJob = require("../../server/src/jobsList");

// Arborescence reprise de « SESSIONS PRINTSA » (décembre 2026).
describe("expo/expoPdf", () => {
  let racine;
  const ecrire = (...parties) => {
    const chemin = path.join(racine, ...parties);
    fs.mkdirSync(path.dirname(chemin), { recursive: true });
    fs.writeFileSync(chemin, "x");
  };
  const DEC = new Date(2026, 11, 10);

  beforeEach(() => {
    racine = fs.mkdtempSync(path.join(os.tmpdir(), "expo-"));
  });
  afterEach(() => fs.rmSync(racine, { recursive: true, force: true }));

  it("170163 : prend tous les PDF du dossier « … EXPO » du mois précédent, avec leur réf LM", async () => {
    const dossier = "170163 LM ROQUES SUR GARONNE EXPO";
    ecrire("2026-11 NOVEMBRE", dossier, "MASSA 150x210 94922908 BRILLANT.pdf");
    ecrire("2026-11 NOVEMBRE", dossier, "CHAUX BEIGE 100x210+BLANC 94964439 MAT.pdf");
    ecrire("2026-11 NOVEMBRE", dossier, ".BridgeSort");
    ecrire("2026-12 DECEMBRE", "170163 - LM ROQUES 100x210 EXPO CHAUX BEIGE + MAT.pdfpla");
    const pdfs = await trouverPdfExpo(racine, "170163", DEC);
    expect(pdfs.map((p) => [p.nom, p.ref, p.dossier]).sort()).to.deep.equal([
      ["CHAUX BEIGE 100x210+BLANC 94964439 MAT.pdf", "94964439", dossier],
      ["MASSA 150x210 94922908 BRILLANT.pdf", "94922908", dossier],
    ]);
    expect(pdfs[0].chemin).to.not.include("\\");
  });

  it("170302 : lit les exemplaires « _2ex »", async () => {
    ecrire("2026-12 DECEMBRE", "170302 LM PERPIGNAN2 expo", "BETON CLAIR 125X210+BLANC 94956064 MAT_2ex.pdf");
    const [pdf] = await trouverPdfExpo(racine, "170302", DEC);
    expect(pdf.ex).to.equal(2);
    expect(pdf.ref).to.equal("94956064");
  });

  it("163049 : prend un fichier EXPO posé dans le dossier du mois, sans réf (voie sur-mesure)", async () => {
    ecrire("2026-12 DECEMBRE", "170001 LM BREST KaolinSauge H210cm(2)Expo +BLANC BRILL.pdf");
    ecrire("2026-12 DECEMBRE", "170001 LM BREST KaolinSauge H210cm(2)Expo BAT.pdf");
    const pdfs = await trouverPdfExpo(racine, "170001", DEC);
    expect(pdfs.map((p) => [p.nom, p.ref])).to.deep.equal([["170001 LM BREST KaolinSauge H210cm(2)Expo +BLANC BRILL.pdf", null]]);
  });

  it("ignore un PDF de la commande sans le mot EXPO (sur-mesure ordinaire)", async () => {
    ecrire("2026-12 DECEMBRE", "170418 LM LE MANS Onyx H210cm(3)MAT.pdf");
    expect(await trouverPdfExpo(racine, "170418", DEC)).to.deep.equal([]);
  });

  it("170137 : tolère un chiffre tapé deux fois dans « 1700137 LM CHERBOURG EXPO »", async () => {
    ecrire("2026-11 NOVEMBRE", "1700137 LM CHERBOURG EXPO", "ARCHE TOURTERELLE 100x255+BLANC EXPO droit MAT.pdf");
    const pdfs = await trouverPdfExpo(racine, "170137", DEC);
    expect(pdfs).to.have.length(1);
    expect(await trouverPdfExpo(racine, "170013", DEC)).to.deep.equal([]);
  });

  it("ne cherche pas au-delà du mois précédent ; racine absente = aucun PDF", async () => {
    ecrire("2026-09 SEPTEMBRE", "167947 LM BASTIA-BoisVarié 100x210+BLANC MAT Expo.pdf");
    expect(await trouverPdfExpo(racine, "167947", DEC)).to.deep.equal([]);
    expect(await trouverPdfExpo(path.join(racine, "absent"), "167947", DEC)).to.deep.equal([]);
    expect(await trouverPdfExpo("", "167947", DEC)).to.deep.equal([]);
  });

  it("commenceParNumero refuse les autres commandes", () => {
    expect(commenceParNumero("170163 LM", "170163")).to.equal(true);
    expect(commenceParNumero("1701634 LM", "170163")).to.equal(false);
    expect(commenceParNumero("170164 LM", "170163")).to.equal(false);
    expect(commenceParNumero("LM 170163", "170163")).to.equal(false);
  });

  it("exemplairesDuNom", () => {
    expect(exemplairesDuNom("X MAT_2ex.pdf")).to.equal(2);
    expect(exemplairesDuNom("X MAT_1ex.pdf")).to.equal(1);
    expect(exemplairesDuNom("X MAT.pdf")).to.equal(null);
  });
});

describe("expo/mention", () => {
  it("ajoute EXPO au nom sauf s'il y est déjà", () => {
    expect(mentionExpo("MASSA 150x210 94922908 BRILLANT")).to.equal(" EXPO");
    expect(mentionExpo("ARCHE TOURTERELLE 100x255+BLANC EXPO droit MAT")).to.equal("");
    expect(mentionExpo("BOX D'EXPOSITION")).to.equal(" EXPO");
  });

  it("met EXPO en tête du commentaire Deco, une seule fois", () => {
    expect(commentaireExpo("")).to.equal("EXPO");
    expect(commentaireExpo("Cote PDF : 100 × 255 cm")).to.equal("EXPO — Cote PDF : 100 × 255 cm");
    expect(commentaireExpo("EXPO — Cote PDF : 100 × 255 cm")).to.equal("EXPO — Cote PDF : 100 × 255 cm");
  });
});

describe("expo : noms des PDF de la créa (voie sur-mesure)", () => {
  it("lit « BRILL » comme BRILLANT et retire EXPO de la base", () => {
    expect(decouperNom("163049 LM BREST KaolinSauge H210cm(2)Expo +BLANC BRILL")).to.deep.equal({
      base: "163049 LM BREST KaolinSauge H210cm",
      finition: "+BLANC BRILLANT",
    });
    expect(vernisDuNom("163049 LM BREST KaolinSauge H210cm(2)Expo +BLANC BRILL")).to.equal("BRILLANT");
    expect(decouperNom("ARCHE TOURTERELLE 100x255+BLANC EXPO droit MAT").base).to.equal(
      "ARCHE TOURTERELLE 100x255+BLANC droit",
    );
  });
});

describe("expo : job et étiquette", () => {
  const job = (extra) =>
    createJob("LM", 170248, 0, "CHARTRES", "100x210", undefined, "125x260", "Gaïa 100X210+BLANC 94964427 MAT.pdf", "",
      "94964427", 0, 1, "//NAS/x.pdf", "", "/tmp", "/tmp/j", "", 0, true, true, false, false, true, "LM",
      null, null, undefined, undefined, "02", "", extra);

  it("createJob garde expo et expoBase", () => {
    const j = job({ expo: true, expoBase: "170248 - LM CHARTRES - 125x260 - Gaïa EXPO" });
    expect(j.expo).to.equal(true);
    expect(j.expoBase).to.equal("170248 - LM CHARTRES - 125x260 - Gaïa EXPO");
    expect(job({}).expo).to.equal(undefined);
  });

  it("l'étiquette d'un expo prend sa miniature dans Apercus/, jamais le catalogue, et dit EXPO", () => {
    const cmd = { ...job({ expo: true, expoBase: "BASE EXPO" }), visuelIndex: 1 };
    const d = donneesEtiquette(cmd, 170248, "01/06", {
      files: ["GAIA 100x210 94964427.jpg"],
      jpgSurMesureDir: "/jour",
    });
    expect(d.miniaturePath.replace(/\\/g, "/")).to.equal("/jour/Apercus/BASE EXPO.jpg");
    expect(d.miniatureFichier).to.equal(null);
    expect(d.expo).to.equal("EXPO");
    expect(d.infos.startsWith("EXPO CHARTRES")).to.equal(true);
  });

  it("une étiquette standard ne change pas", () => {
    const d = donneesEtiquette({ ...job({}), visuelIndex: 1 }, 170248, "01/06", { files: [] });
    expect(d.expo).to.equal("");
    expect(d.infos.startsWith("CHARTRES")).to.equal(true);
  });
});
