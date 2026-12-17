const { expect } = require("chai");
const sinon = require("sinon");
const logger = require("../../server/src/logger/logger");
const annulationGamesys = require("../../server/src/services/annulationGamesysService");
const { addJob } = require("../../server/src/controllers/jobsController");

// Dossier annulé dans Gamesys : alerte (409) que l'opérateur peut lever en confirmant.
describe("jobsController.addJob() — dossier annulé dans Gamesys", () => {
  let res;

  // Crédence 255x60 + 300x60 sur une plaque trop petite : refusée en 400 après le contrôle
  // d'annulation, sans rien écrire sur le disque.
  const credenceTropLongue = {
    client: "CASTO",
    numCmd: "168251",
    sousDossier: "00",
    numCmd2: "168252",
    sousDossier2: "",
    ex: 1,
    visuel: "server/public/CASTO/1_255x60/CRED 255x60cm MOSAIQUE CARRELEE 3664714617953 MAT.pdf",
    format: "server/public/CASTO/1_255x60/",
    visuel2: "server/public/CASTO/2_300x60/CRED 300x60cm MARBRE BLANC 3664714023259 MAT.pdf",
    format2: "server/public/CASTO/2_300x60/",
    formatTauro: "Deco_Std_126x260",
  };

  beforeEach(() => {
    sinon.stub(logger, "warn");
    res = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.body = data;
        return this;
      },
    };
  });

  afterEach(() => sinon.restore());

  it("alerte en 409 DOSSIER_ANNULE avec les dossiers annulés", async () => {
    const check = sinon.stub(annulationGamesys, "dossiersAnnules").resolves(["168251/00"]);

    await addJob({ body: credenceTropLongue }, res);

    expect(res.statusCode).to.equal(409);
    expect(res.body.code).to.equal("DOSSIER_ANNULE");
    expect(res.body.annules).to.deep.equal(["168251/00"]);
    expect(res.body.error).to.include("N°168251/00");
    expect(check.firstCall.args[0]).to.deep.equal([
      { numCmd: "168251", sousDossier: "00" },
      { numCmd: "168252", sousDossier: "" },
    ]);
  });

  it("poursuit l'ajout quand aucun dossier n'est annulé", async () => {
    sinon.stub(annulationGamesys, "dossiersAnnules").resolves([]);

    await addJob({ body: credenceTropLongue }, res);

    expect(res.statusCode).to.equal(400);
    expect(res.body.error).to.include("126x260");
  });

  it("ne contrôle pas et poursuit l'ajout quand l'opérateur a confirmé", async () => {
    const check = sinon.stub(annulationGamesys, "dossiersAnnules").resolves(["168251/00"]);

    await addJob({ body: { ...credenceTropLongue, confirmAnnule: true } }, res);

    expect(check.called).to.be.false;
    expect(res.statusCode).to.equal(400);
    expect(res.body.error).to.include("126x260");
  });
});
