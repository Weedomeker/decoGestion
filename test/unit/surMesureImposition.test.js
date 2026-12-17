const { expect } = require("chai");
const { PDFDocument, PDFName, PDFString, PDFDict, PDFArray, PDFStream } = require("pdf-lib");
const {
  chargerSource,
  lirePanneau,
  lirePanneaux,
  pdfImpose,
  positionLibelle,
  hauteurDansNom,
  decouperNom,
  nommer,
  texteQr,
  nomFichierCut,
  choisirPlaque,
  imposer,
  scriptCut,
} = require("../../server/src/surMesure/imposition");

const MM = 72 / 25.4;
const NOM = "169063 LM STE GENEVIEVE MarbreNerf H210cm(5)BRILLANT";

async function pdfDePages(pages, echelle = 1) {
  const doc = await PDFDocument.create();
  for (const [l, h] of pages) {
    const page = doc.addPage([((l + 10) * MM) / echelle, ((h + 10) * MM) / echelle]);
    page.setTrimBox((5 * MM) / echelle, (5 * MM) / echelle, (l * MM) / echelle, (h * MM) / echelle);
    page.drawRectangle({ x: 0, y: 0, width: 10, height: 10 });
  }
  return chargerSource(await doc.save());
}

describe("surMesure/imposition", () => {
  it("lit la hauteur dans le nom", () => {
    expect(hauteurDansNom(NOM)).to.equal(2100);
    expect(hauteurDansNom("169076 - LM AGEN 105,5x255 CARRELAGE")).to.equal(2550);
    expect(hauteurDansNom("sans dimension")).to.equal(null);
  });

  it("sépare la finition et retire le nombre de panneaux", () => {
    expect(decouperNom(NOM)).to.deep.equal({ base: "169063 LM STE GENEVIEVE MarbreNerf H210cm", finition: "BRILLANT" });
    expect(decouperNom("169011 LM VALENCIENNES Gaia L85xH195cm(2)+BLANC MAT").finition).to.equal("+BLANC MAT");
  });

  it("nettoie les noms ECOM à tirets bas", () => {
    expect(decouperNom("169694 ECOM MONROCQ_Gavure nature_70x180+80x180cm_MAT(2)")).to.deep.equal({
      base: "169694 ECOM MONROCQ_Gavure nature_70x180+80x180cm",
      finition: "MAT",
    });
    expect(decouperNom("168364 ECOM FRANCOISE _Jardin Japonais_H230cm_(3) MAT")).to.deep.equal({
      base: "168364 ECOM FRANCOISE _Jardin Japonais_H230cm",
      finition: "MAT",
    });
    expect(decouperNom("168532 ECOM ESNAULT_Travertino_H250cm_MAT (3)").finition).to.equal("MAT");
  });

  it("ne prend pas la fin d'un mot pour une finition", () => {
    expect(decouperNom("169000 LM NANTES CHROMAT").finition).to.equal("");
  });

  it("garde le numéro de panneau collé à la commande malgré un tiret dans le nom", () => {
    expect(nommer(decouperNom("169076 - LM AGEN 105,5x255 CARRELAGE"), 1, 3)).to.equal(
      "169076-2 LM AGEN 105,5x255 CARRELAGE",
    );
  });

  it("numérote les panneaux de gauche à droite", () => {
    const p = decouperNom("168917 LM BEZIERS Onyx H240cm(4)");
    const noms = [0, 1, 2, 3].map((i) => nommer(p, i, 4).toUpperCase());
    expect(noms).to.deep.equal([
      "168917-1 LM BEZIERS ONYX H240CM",
      "168917-2 LM BEZIERS ONYX H240CM",
      "168917-3 LM BEZIERS ONYX H240CM",
      "168917-4 LM BEZIERS ONYX H240CM",
    ]);
    expect(nommer(p, 0, 1)).to.equal("168917 LM BEZIERS Onyx H240cm");
    expect(new Set(noms.map(texteQr)).size).to.equal(4);
  });

  it("compose le QR : 24 caractères et T, 21 modules en majuscules, 25 sinon", () => {
    expect(texteQr("169063 LM STE GENEVIEVE MarbreNerf")).to.equal("169063 LM STE GENEVIEVE T");
    expect(imposer(882, 2100, "169063 LM STE GENEVIEVE MarbreNerf").cote).to.equal(16.8);
    expect(imposer(1488, 2400, "168917 LM BEZIERS Onyx H240cm").cote).to.equal(20);
  });

  it("retire les accents du QR et du nom du .cut, comme dans i-cut Layout (169964)", () => {
    const nom = "169964 ECOM SIMON_Béton organique clair_76x210cm MAT+BLANC 1ex";
    expect(texteQr(nom)).to.equal("169964 ECOM SIMON_Beton T");
    expect(nomFichierCut(nom)).to.equal("169964 ECOM SIMON_BETON ORGANIQUE CLAIR_76X210CM MAT+BLANC 1EX.cut");
    expect(nomFichierCut("169580-1 LM AMIENS JardinSecret H210cm MAT")).to.equal("169580-1 LM AMIENS JARDINSECRET H210CM MAT.cut");
  });

  it("choisit la plus petite plaque observée", () => {
    expect(choisirPlaque(1000, 2100)).to.deep.equal([2150, 1010]);
    expect(choisirPlaque(1250, 2100)).to.deep.equal([2600, 1260]);
    expect(choisirPlaque(1000, 2400)).to.deep.equal([2600, 1260]);
    expect(choisirPlaque(1491, 2400)).to.deep.equal([2600, 1510]);
    expect(choisirPlaque(1000, 1500)).to.deep.equal([1600, 1010]);
    expect(choisirPlaque(1000, 3000)).to.deep.equal([3050, 1500]);
    expect(() => choisirPlaque(1000, 3500)).to.throw(/choisissez une plaque/);
    expect(() => choisirPlaque(2000, 1000)).to.throw(/plus large que haut/);
  });

  it("décrit un panneau pleine largeur avec repères sur les petits côtés", () => {
    const g = imposer(1000, 2100, "169063 LM 5TE GENEVIEVE MarbreNerf");
    expect(g.reperes[0]).to.deep.equal([12, 8]);
    expect(g.offset).to.deep.equal([-17.8, -97.5]);
    expect(g.chutes).to.have.length(2);
    expect(scriptCut(g)).to.match(/MoveTo 25\.0,5\.0,Closed,Cut/);
  });

  it("applique les règles de l'historique selon les marges", () => {
    const g = imposer(1000, 2400, "168917 LM 3EZIERS ONYX H240CM CENTRE B");
    expect(g.reperes[0]).to.deep.equal([87, 133]);
    expect(g.offset[1]).to.equal(-102.5);
    // Comme « 168917 LM 3EZIERS ONYX H240CM CENTRE B 3.cut » d'i-cut Layout : plaque 260 coupée en 4.
    expect(g.chutes).to.deep.equal([
      [[2600, 630], [2510, 630]],
      [[0, 630], [90, 630]],
      [[1950, 0], [1950, 120]],
      [[1950, 1140], [1950, 1260]],
      [[1300, 1260], [1300, 1140]],
      [[1300, 120], [1300, 0]],
      [[650, 0], [650, 120]],
      [[650, 1140], [650, 1260]],
    ]);
    const h = imposer(882, 2100, "169063 LM STE GENEVIEVE MARBRENERF");
    expect(h.offset).to.deep.equal([-106.8, -7.5]);
    expect(h.chutes).to.have.length(6);
  });

  it("produit le .cut et le PDF en mémoire", async () => {
    const source = await pdfDePages([
      [882, 2100],
      [769, 2100],
    ]);
    const plaques = lirePanneaux(source, "169999 LM ESSAI Decor H210cm(2)MAT");
    expect(plaques.map((p) => [p.nom, p.largeur, p.hauteur])).to.deep.equal([
      ["169999-1 LM ESSAI Decor H210cm MAT", 882, 2100],
      ["169999-2 LM ESSAI Decor H210cm MAT", 769, 2100],
    ]);
    expect(scriptCut(plaques[0])).to.match(/^MGE i-cut script/);
    const impose = await PDFDocument.load(await pdfImpose(source, plaques[0]));
    const { width, height } = impose.getPage(0).getSize();
    expect([Math.round(width / MM), Math.round(height / MM)]).to.deep.equal([2150, 1010]);
  });

  // Comme 170435 : calque « infos » masqué (trait magenta) exporté d'Illustrator, liste d'ordre indirecte.
  async function pdfAvecCalqueMasque() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([1010 * MM, 2110 * MM]);
    page.setTrimBox(5 * MM, 5 * MM, 1000 * MM, 2100 * MM);
    const ctx = doc.context;
    const visible = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("Calque 1") }));
    const infos = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("infos") }));
    const ordre = ctx.register(ctx.obj([visible, infos]));
    doc.catalog.set(
      PDFName.of("OCProperties"),
      ctx.obj({ OCGs: [visible, infos], D: { ON: [visible], OFF: [infos], Order: ordre, RBGroups: [] } }),
    );
    const res = page.node.normalizedEntries().Resources;
    res.set(PDFName.of("Properties"), ctx.obj({ MC0: visible, MC1: infos }));
    page.node.set(
      PDFName.of("Contents"),
      ctx.register(
        ctx.stream("/OC /MC0 BDC 0 0 10 10 re f EMC /OC /MC1 BDC 0 1 0 0 K 10 w 5 0 m 5 100 l S EMC"),
      ),
    );
    return chargerSource(await doc.save());
  }

  const nomCalque = (doc, ref) => doc.context.lookup(ref, PDFDict).lookup(PDFName.of("Name"), PDFString).decodeText();

  it("garde masqué un calque désactivé dans le PDF des créa", async () => {
    const source = await pdfAvecCalqueMasque();
    const g = lirePanneau(source, "170435 LM RENNES Nord JARDIN SECRET 100x210 DROIT MAT_1ex", 0);
    const impose = await PDFDocument.load(await pdfImpose(source, g));
    const ocp = impose.catalog.lookupMaybe(PDFName.of("OCProperties"), PDFDict);
    expect(ocp, "OCProperties absent du PDF imposé").to.not.equal(undefined);
    const d = ocp.lookup(PDFName.of("D"), PDFDict);
    const off = d.lookup(PDFName.of("OFF"), PDFArray).asArray();
    const on = d.lookup(PDFName.of("ON"), PDFArray).asArray();
    expect(off.map((r) => nomCalque(impose, r))).to.deep.equal(["infos"]);
    expect(on.map((r) => nomCalque(impose, r))).to.deep.equal(["Calque 1"]);
    expect(d.lookup(PDFName.of("Order"), PDFArray).size()).to.equal(2);
    // Les calques listés sont ceux que le panneau imposé utilise réellement.
    const xo = impose.getPage(0).node.Resources().lookup(PDFName.of("XObject"), PDFDict);
    const panneau = xo.lookup(xo.keys()[0], PDFStream);
    const props = panneau.dict.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("Properties"), PDFDict);
    expect(props.get(PDFName.of("MC1"))).to.equal(off[0]);
    const ocgs = ocp.lookup(PDFName.of("OCGs"), PDFArray).asArray();
    expect(ocgs).to.have.members([props.get(PDFName.of("MC0")), props.get(PDFName.of("MC1"))]);
  });

  it("n'ajoute pas de calques à un PDF qui n'en a pas", async () => {
    const source = await pdfDePages([[1000, 2100]]);
    const g = lirePanneau(source, "169548 LM LE MANS H210cm MAT", 0);
    const impose = await PDFDocument.load(await pdfImpose(source, g));
    expect(impose.catalog.get(PDFName.of("OCProperties"))).to.equal(undefined);
  });

  const longueur = () => 400;

  it("imprime le nom sous le panneau quand il y a la place", () => {
    const g = imposer(800, 2100, "169580-1 LM AMIENS");
    expect(positionLibelle(g, longueur)).to.deep.equal({ x: 148.2, y: 5.3, corps: 50, rotation: 0 });
  });

  it("imprime le nom d'un panneau pleine largeur sur le petit côté, centré", () => {
    const g = imposer(1000, 2100, "169548-2 LM LE MANS");
    expect(positionLibelle(g, longueur)).to.deep.equal({ x: 15, y: 305, corps: 35, rotation: 90 });
  });

  it("garde ce nom à l'écart des repères et du QR", () => {
    const g = imposer(1000, 2100, "169548-2 LM LE MANS");
    const { y } = positionLibelle(g, longueur);
    const fin = y + 400;
    g.reperes.filter(([x]) => x < 25).forEach(([, ry]) => expect(ry < y - 3 || ry > fin + 3).to.equal(true));
    expect(g.posQr[1] + g.cote).to.be.below(y);
  });

  it("imprime le libellé demandé sans toucher au nom du QR et du .cut", async () => {
    const source = await pdfDePages([[1000, 2100]]);
    const g = lirePanneau(source, "169548 LM LE MANS H210cm MAT", 0);
    const libelle = "169548 - LM MULSANNE - 100x210 - ONYX CENTRE 1_EX";
    const impose = await PDFDocument.load(await pdfImpose(source, g, libelle));
    expect(impose.getPageCount()).to.equal(1);
    expect(g.nom).to.equal("169548 LM LE MANS H210cm MAT");
    expect(texteQr(g.nom)).to.equal("169548 LM LE MANS H210cmT");
  });

  it("déduit l'échelle 1/10 du nom, sinon de la hauteur Gamesys", async () => {
    const source = await pdfDePages([[1000, 2100]], 10);
    expect(lirePanneau(source, "169999 LM ESSAI H210cm MAT", 0).echelle).to.equal(10);
    const g = lirePanneau(source, "169999 LM ESSAI MAT", 0, { hauteurAttendue: 2100 });
    expect([g.echelle, g.largeur, g.hauteur]).to.deep.equal([10, 1000, 2100]);
  });

  it("prend le nom numéroté dans la commande, s'il ne diffère que par le rang (plusieurs PDF)", async () => {
    const source = await pdfDePages([[1200, 2400]]);
    const nom = "169847-2 LM VALENCIENNES BETON CLAIR 120x240 MAT";
    const g = lirePanneau(source, "169847 LM VALENCIENNES BETON CLAIR 120x240 MAT", 0, { nom });
    expect(g.nom).to.equal(nom);
    expect(texteQr(g.nom)).to.equal("169847-2 LM VALENCIENNEST");
    expect(() => lirePanneau(source, "169847 LM VALENCIENNES BOIS VARIE 150x255 MAT", 0, { nom })).to.throw(/différent/);
  });

  it("demande l'échelle plutôt que de supposer sur une page trop petite", async () => {
    const source = await pdfDePages([[1000, 2100]], 10);
    expect(() => lirePanneau(source, "169999 LM ESSAI MAT", 0)).to.throw(/échelle à préciser/);
  });

  it("force une plaque par page", async () => {
    const source = await pdfDePages([
      [800, 2100],
      [1200, 2100],
    ]);
    const [a, b] = lirePanneaux(source, "169999 LM ESSAI H210cm(2)MAT", {
      plaques: [
        [2150, 1010],
        [2600, 1260],
      ],
    });
    expect([a.plaque, b.plaque]).to.deep.equal([
      [2150, 1010],
      [2600, 1260],
    ]);
  });
});
