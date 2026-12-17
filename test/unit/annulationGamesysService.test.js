const { expect } = require("chai");
const sinon = require("sinon");
const logger = require("../../server/src/logger/logger");
const dossierService = require("../../server/src/gamesys/services/dossierService");
const { dossiersAnnules } = require("../../server/src/services/annulationGamesysService");

// Contrôle d'annulation Gamesys à l'ajout d'un job : alerte, jamais blocage si Gamesys ne répond pas.
describe("annulationGamesysService.dossiersAnnules()", () => {
  let connection;
  const ouvrir = () => Promise.resolve(connection);
  const connecte = () => "connected";

  beforeEach(() => {
    connection = { close: sinon.stub().resolves() };
    sinon.stub(logger, "warn");
  });
  afterEach(() => sinon.restore());

  it("ne contrôle rien sans numéro de commande", async () => {
    const check = sinon.stub(dossierService, "checkAnnulations").resolves([]);

    const result = await dossiersAnnules([{ numCmd: 0, sousDossier: "" }], { ouvrir, statut: connecte });

    expect(result).to.deep.equal([]);
    expect(check.called).to.be.false;
  });

  it("ne contrôle rien quand Gamesys n'est pas connecté", async () => {
    const check = sinon.stub(dossierService, "checkAnnulations").resolves(["168251/00"]);

    const result = await dossiersAnnules([{ numCmd: 168251, sousDossier: "00" }], {
      ouvrir,
      statut: () => "disconnected",
    });

    expect(result).to.deep.equal([]);
    expect(check.called).to.be.false;
  });

  it("contrôle le sous-dossier quand il est connu", async () => {
    sinon.stub(dossierService, "checkAnnulations").resolves(["168251/00"]);
    const parCommande = sinon.stub(dossierService, "checkAnnulationsParCommande").resolves([]);

    const result = await dossiersAnnules(
      [
        { numCmd: "168251", sousDossier: "00" },
        { numCmd: "168251", sousDossier: "01" },
      ],
      { ouvrir, statut: connecte },
    );

    expect(result).to.deep.equal(["168251/00"]);
    expect(dossierService.checkAnnulations.firstCall.args[1]).to.deep.equal(["168251/00", "168251/01"]);
    expect(parCommande.called).to.be.false;
    expect(connection.close.calledOnce).to.be.true;
  });

  it("contrôle la commande entière quand le sous-dossier est inconnu (saisie manuelle)", async () => {
    sinon.stub(dossierService, "checkAnnulations").resolves([]);
    sinon.stub(dossierService, "checkAnnulationsParCommande").resolves([168300]);

    const result = await dossiersAnnules([{ numCmd: "168300", sousDossier: "" }], { ouvrir, statut: connecte });

    expect(result).to.deep.equal(["168300"]);
    expect(dossierService.checkAnnulationsParCommande.firstCall.args[1]).to.deep.equal([168300]);
  });

  it("ne bloque pas l'ajout si Gamesys échoue : renvoie [] et journalise", async () => {
    sinon.stub(dossierService, "checkAnnulations").rejects(new Error("timeout"));

    const result = await dossiersAnnules([{ numCmd: 168251, sousDossier: "00" }], { ouvrir, statut: connecte });

    expect(result).to.deep.equal([]);
    expect(logger.warn.calledOnce).to.be.true;
    expect(connection.close.calledOnce).to.be.true;
  });
});
