const { expect } = require("chai");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PDFDocument, PDFName, PDFString, PDFDict, PDFArray } = require("pdf-lib");
const { modifyPdf: amalgamer } = require("../../server/src/amalgameCredences");

const CM = 72 / 2.54;
const N = (n) => PDFName.of(n);

// Crédence 60x300 cm de la créa : un fond sur « Calque 1 », un trait magenta sur « infos » (masqué ou non),
// liste d'ordre indirecte comme dans les exports Illustrator.
async function credence(infosMasque) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([60 * CM, 300 * CM]);
  const ctx = doc.context;
  const visible = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("Calque 1") }));
  const infos = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("infos") }));
  const ordre = ctx.register(ctx.obj([visible, infos]));
  doc.catalog.set(
    N("OCProperties"),
    ctx.obj({
      OCGs: [visible, infos],
      D: { ON: infosMasque ? [visible] : [visible, infos], OFF: infosMasque ? [infos] : [], Order: ordre },
    }),
  );
  page.node.normalizedEntries().Resources.set(N("Properties"), ctx.obj({ MC0: visible, MC1: infos }));
  page.node.set(
    N("Contents"),
    ctx.register(ctx.stream("/OC /MC0 BDC 0 0 10 10 re f EMC /OC /MC1 BDC 0 1 0 0 K 10 w 5 0 m 5 100 l S EMC")),
  );
  return doc.save();
}

const nom = (doc, ref) => doc.context.lookup(ref, PDFDict).lookup(N("Name"), PDFString).decodeText();

// Calque « infos » utilisé par chaque panneau de la plaque, en suivant les formulaires imbriqués.
function calquesInfos(doc) {
  const trouves = [];
  const parcourir = (res) => {
    const props = res?.lookupMaybe(N("Properties"), PDFDict);
    if (props?.get(N("MC1"))) trouves.push(props.get(N("MC1")));
    const xo = res?.lookupMaybe(N("XObject"), PDFDict);
    for (const cle of xo?.keys() || []) parcourir(xo.lookup(cle).dict.lookupMaybe(N("Resources"), PDFDict));
  };
  parcourir(doc.getPage(0).node.Resources());
  return trouves;
}

describe("calques des PDF de la créa", () => {
  let dossier;
  before(() => {
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), "calques-"));
  });
  after(() => fs.rmSync(dossier, { recursive: true, force: true }));

  it("crédences amalgamées : chaque calque garde l'état de son PDF", async () => {
    const a = path.join(dossier, "CRED 300x60cm A MAT.pdf");
    const b = path.join(dossier, "CRED 300x60cm B MAT.pdf");
    fs.writeFileSync(a, await credence(true));
    fs.writeFileSync(b, await credence(false));
    const sortie = path.join(dossier, "plaque.pdf");
    await amalgamer({ visuals: [{ file: a, name: "A" }, { file: b, name: "B" }], plaque: "150x305" }, sortie);

    const plaque = await PDFDocument.load(fs.readFileSync(sortie));
    const ocp = plaque.catalog.lookupMaybe(N("OCProperties"), PDFDict);
    expect(ocp, "OCProperties absent de la plaque").to.not.equal(undefined);
    const d = ocp.lookup(N("D"), PDFDict);
    const off = d.lookup(N("OFF"), PDFArray).asArray();
    const on = d.lookup(N("ON"), PDFArray).asArray();
    expect(off.map((r) => nom(plaque, r))).to.deep.equal(["infos"]);
    expect(on.map((r) => nom(plaque, r)).sort()).to.deep.equal(["Calque 1", "Calque 1", "infos"]);
    expect(ocp.lookup(N("OCGs"), PDFArray).size()).to.equal(4);
    // Un « infos » masqué, l'autre affiché, et ce sont bien les calques utilisés par les deux panneaux.
    const utilises = calquesInfos(plaque);
    expect(utilises).to.have.length(2);
    expect(utilises.filter((r) => off.includes(r))).to.have.length(1);
    expect(utilises.filter((r) => on.includes(r))).to.have.length(1);
  });

  it("crédences sans calques : rien n'est ajouté", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([60 * CM, 300 * CM]).drawRectangle({ x: 0, y: 0, width: 10, height: 10 });
    const a = path.join(dossier, "CRED 300x60cm SANS MAT.pdf");
    fs.writeFileSync(a, await doc.save());
    const sortie = path.join(dossier, "plaque-sans.pdf");
    await amalgamer({ visuals: [{ file: a, name: "A" }, { file: a, name: "A" }], plaque: "150x305" }, sortie);
    const plaque = await PDFDocument.load(fs.readFileSync(sortie));
    expect(plaque.catalog.get(N("OCProperties"))).to.equal(undefined);
  });
});
