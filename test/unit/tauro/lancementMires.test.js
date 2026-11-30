"use strict";
const assert = require("node:assert/strict");
const sinon = require("sinon");
const { configMires } = require("../../../server/src/tauro/mires/config");
const { envoyerMiresSession } = require("../../../server/src/tauro/mires/lancementMires");

const CONFIG = {
  fendmgr: "192.168.1.160:8891",
  retour: "http://192.168.1.50:9000",
  MaxInk: "\\\\Tauroh3300\\d\\Data\\Jobs\\Diagnostics\\MaxInk",
  NozzleCheckWhite: "\\\\Tauroh3300\\d\\Data\\Jobs\\Diagnostics\\NozzleCheckWhite_RtR",
};
const mire = (ordre, type) => ({
  type,
  nomTauro: `${String(ordre).padStart(3, "0")}_S3011A_MIRE_${type}`,
  sessionTauro: "S3011A",
  ordreTauro: ordre,
  cle: `mire:${String(ordre).padStart(3, "0")}_S3011A_MIRE_${type}`,
});
const logger = { info() {}, warn() {}, error() {} };

describe("tauro/mires : configuration et envoi au lancement", () => {
  it("config : complète → normalisée (papier 150 µm par défaut) ; incomplète ou absente → null", () => {
    const c = configMires({ miresTauro: { ...CONFIG, fendmgr: " 192.168.1.160:8891 " } });
    assert.equal(c.fendmgr, "192.168.1.160:8891");
    assert.equal(c.support, "Papier");
    assert.equal(c.epaisseur, 150);
    assert.equal(c.dossiers.NozzleCheckWhite, CONFIG.NozzleCheckWhite);
    assert.equal(configMires({ miresTauro: { ...CONFIG, MaxInk: undefined } }), null);
    assert.equal(configMires({}), null);
    assert.equal(configMires({ miresTauro: "texte" }), null);
  });

  it("retour absent : adresse du poste sur le réseau de la Tauro + PORT ; sans carte sur ce réseau, la première", () => {
    const interfaces = {
      "Ethernet 2": [{ family: "IPv4", address: "169.254.253.107", internal: false }],
      Loopback: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
      Ethernet: [
        { family: "IPv6", address: "fe80::1", internal: false },
        { family: "IPv4", address: "192.168.1.167", internal: false },
      ],
    };
    const sansRetour = { ...CONFIG, retour: "" };
    assert.equal(
      configMires({ miresTauro: sansRetour }, { interfaces, port: "9000" }).retour,
      "http://192.168.1.167:9000",
    );
    // retour explicite : gardé tel quel
    assert.equal(configMires({ miresTauro: CONFIG }, { interfaces, port: "9000" }).retour, CONFIG.retour);
    // aucune carte sur 192.168.1.x : première adresse IPv4 externe ; aucune : mires désactivées
    const autre = { Wifi: [{ family: "IPv4", address: "10.0.0.5", internal: false }] };
    assert.equal(
      configMires({ miresTauro: sansRetour }, { interfaces: autre, port: "8000" }).retour,
      "http://10.0.0.5:8000",
    );
    assert.equal(
      configMires({ miresTauro: sansRetour }, { interfaces: { Loopback: interfaces.Loopback }, port: "9000" }),
      null,
    );
  });

  it("envoie chaque mire dans l'ordre, puis l'inscrit au journal", async () => {
    const envoyerMire = sinon.stub().resolves({ urn: "u", job: "j" });
    const inscrire = sinon.stub().resolves();
    const r = await envoyerMiresSession([mire(1, "MaxInk"), mire(42, "NozzleCheckWhite")], {
      config: configMires({ miresTauro: CONFIG }),
      logger,
      env: "production",
      envoyerMire,
      inscrire,
      dejaInscrit: sinon.stub().resolves(false),
    });
    assert.deepEqual(r.envoyees, ["001_S3011A_MIRE_MaxInk", "042_S3011A_MIRE_NozzleCheckWhite"]);
    assert.deepEqual(envoyerMire.firstCall.args[0], {
      dossier: CONFIG.MaxInk,
      nom: "001_S3011A_MIRE_MaxInk",
      type: "MaxInk",
    });
    assert.equal(envoyerMire.secondCall.args[0].dossier, CONFIG.NozzleCheckWhite);
    assert.equal(envoyerMire.firstCall.args[1].fendmgr, CONFIG.fendmgr);
    const inscrit = inscrire.firstCall.args[0];
    assert.equal(inscrit.nomTauro, "001_S3011A_MIRE_MaxInk");
    assert.deepEqual(inscrit.clesTauro, ["mire:001_S3011A_MIRE_MaxInk"]);
    assert.equal(inscrit.ex, 0);
  });

  it("échec d'une mire : signalé, les suivantes partent quand même, rien d'inscrit pour elle", async () => {
    const envoyerMire = sinon.stub();
    envoyerMire.onFirstCall().rejects(new Error("FEndMgr injoignable"));
    envoyerMire.onSecondCall().resolves({});
    const inscrire = sinon.stub().resolves();
    const r = await envoyerMiresSession([mire(1, "MaxInk"), mire(5, "NozzleCheckWhite")], {
      config: configMires({ miresTauro: CONFIG }),
      logger,
      env: "production",
      envoyerMire,
      inscrire,
      dejaInscrit: sinon.stub().resolves(false),
    });
    assert.deepEqual(r.echecs, [{ nom: "001_S3011A_MIRE_MaxInk", erreur: "FEndMgr injoignable" }]);
    assert.deepEqual(r.envoyees, ["005_S3011A_MIRE_NozzleCheckWhite"]);
    assert.equal(inscrire.callCount, 1);
  });

  it("mire déjà envoyée (journal) : pas renvoyée", async () => {
    const envoyerMire = sinon.stub().resolves({});
    const r = await envoyerMiresSession([mire(1, "MaxInk")], {
      config: configMires({ miresTauro: CONFIG }),
      logger,
      env: "production",
      envoyerMire,
      inscrire: sinon.stub(),
      dejaInscrit: sinon.stub().resolves(true),
    });
    assert.equal(envoyerMire.callCount, 0);
    assert.deepEqual(r.ignorees, ["001_S3011A_MIRE_MaxInk"]);
  });

  it("en dev : rien n'est envoyé à la Tauro, sauf envoyerEnDev", async () => {
    const envoyerMire = sinon.stub().resolves({});
    const deps = {
      logger,
      envoyerMire,
      inscrire: sinon.stub().resolves(),
      dejaInscrit: sinon.stub().resolves(false),
      env: "development",
    };
    const r = await envoyerMiresSession([mire(1, "MaxInk")], { ...deps, config: configMires({ miresTauro: CONFIG }) });
    assert.equal(envoyerMire.callCount, 0);
    assert.deepEqual(r.simulees, ["001_S3011A_MIRE_MaxInk"]);
    await envoyerMiresSession([mire(1, "MaxInk")], {
      ...deps,
      config: configMires({ miresTauro: { ...CONFIG, envoyerEnDev: true } }),
    });
    assert.equal(envoyerMire.callCount, 1);
  });
});
