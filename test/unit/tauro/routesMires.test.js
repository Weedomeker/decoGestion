"use strict";
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");
const { routeurMires } = require("../../../server/src/tauro/mires/routesMires");

const FIXTURES = path.join(__dirname, "../../fixtures/mires");

function requete(port, { method = "GET", chemin, corps, type }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method, path: chemin, headers: type ? { "Content-Type": type } : {} },
      (res) => {
        const m = [];
        res.on("data", (d) => m.push(d));
        res.on("end", () =>
          resolve({ statut: res.statusCode, type: res.headers["content-type"], corps: Buffer.concat(m) }),
        );
      },
    );
    req.on("error", reject);
    req.end(corps);
  });
}

describe("tauro/mires : routes appelées par la Tauro", () => {
  let srv, port, state, logs;

  before(async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "mire-route-"));
    fs.copyFileSync(path.join(FIXTURES, "MaxInk", "PrintJob.xml"), path.join(d, "PrintJob.xml"));
    fs.writeFileSync(path.join(d, "NozzleCheck1p19pr4p_PB01.png"), Buffer.from("PNGFAUX"));
    state = { miresTauro: { fendmgr: "h:1", retour: "http://x:1", MaxInk: d, NozzleCheckWhite: d } };
    logs = [];
    const app = express();
    app.use(express.json());
    app.use(routeurMires({ state, logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m) } }));
    await new Promise((ok) => (srv = app.listen(0, "127.0.0.1", ok)));
    port = srv.address().port;
  });
  after(() => srv.close());

  it("POST /tauro/jmf/:job : JMF de FEndMgr acquitté (Response ReturnCode 0)", async () => {
    const r = await requete(port, {
      method: "POST",
      chemin: "/tauro/jmf/DG1",
      type: "application/vnd.cip4-jmf+xml",
      corps:
        '<JMF><Signal Type="Status" ID="S_9"><DeviceInfo><JobPhase Status="Ready" QueueEntryID="2026113011320355"/></DeviceInfo></Signal></JMF>',
    });
    assert.equal(r.statut, 200);
    assert.match(r.type, /vnd\.cip4-jmf\+xml/);
    assert.match(r.corps.toString(), /<Response [^>]*ReturnCode="0" Type="Status" refID="S_9"/);
  });

  it("POST /tauro/jmf/:job : commande (Resource) acquittée elle aussi, journalisée", async () => {
    const r = await requete(port, {
      method: "POST",
      chemin: "/tauro/jmf/DG1",
      type: "application/vnd.cip4-jmf+xml",
      corps: '<JMF><Command Type="Resource" ID="C_1"/></JMF>',
    });
    assert.equal(r.statut, 200);
    assert.match(r.corps.toString(), /<Response [^>]*ReturnCode="0" Type="Resource" refID="C_1"/);
    assert.ok(logs.some((l) => /Resource/.test(l)));
  });

  it("GET /tauro/mires/apercu/:type.png : aperçu PNG de la mire Agfa ; type inconnu → 404", async () => {
    const r = await requete(port, { chemin: "/tauro/mires/apercu/MaxInk.png" });
    assert.equal(r.statut, 200);
    assert.equal(r.corps.toString(), "PNGFAUX");
    assert.equal((await requete(port, { chemin: "/tauro/mires/apercu/Autre.png" })).statut, 404);
  });

  it("mires non configurées : aperçu 404, JMF toujours acquitté", async () => {
    const sauve = state.miresTauro;
    state.miresTauro = null;
    try {
      assert.equal((await requete(port, { chemin: "/tauro/mires/apercu/MaxInk.png" })).statut, 404);
      const r = await requete(port, {
        method: "POST",
        chemin: "/tauro/jmf/DG1",
        type: "text/xml",
        corps: '<JMF><Signal Type="Status" ID="S_1"/></JMF>',
      });
      assert.equal(r.statut, 200);
    } finally {
      state.miresTauro = sauve;
    }
  });
});
