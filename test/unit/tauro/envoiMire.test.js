/*
  Envoi d'une mire technique au FEndMgr de la Tauro, comme Asanti (server/src/tauro/mires/) :
  image .pec en TCP (<Img/>, <Img-Part Length/> + octets, <Img-End/>), puis JMF SubmitQueueEntry + JDF
  en multipart/related. Le faux FEndMgr lit les envois comme FEndMgr.exe (capture du 30/11/2026).
*/
"use strict";
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");

const { lireEnTetePec } = require("../../../server/src/tauro/mires/pec");
const { lireMire } = require("../../../server/src/tauro/mires/fiche");
const { construireJdf, reponseJmf } = require("../../../server/src/tauro/mires/jdf");
const { envoyerMire } = require("../../../server/src/tauro/mires/envoiMire");

const FIXTURES = path.join(__dirname, "../../fixtures/mires");

/** En-tête PEC v2 (4096 o) comme ceux des mires Agfa, puis `octets` de données */
function fauxPec(
  fichier,
  {
    canaux = ["Cyan", "Magenta", "Yellow", "Black"],
    dpiX = 1016,
    dpiY = 600,
    pxX = 40000,
    pxY = 30144,
    octets = 70000,
  } = {},
) {
  const h = Buffer.alloc(4096);
  h.write("Pec Image", 0, "latin1");
  h.writeUInt32LE(2, 12);
  for (let i = 0; i < 16; i++) h[16 + i] = 0xa0 + i; // GUID binaire, comme les mires Agfa
  [4096, canaux.length, 1, 0, dpiX, dpiY, 0, pxX, pxY, 0, 0, 512, 512, 1].forEach((v, i) =>
    h.writeUInt32LE(v, 32 + 4 * i),
  );
  canaux.forEach((c, i) => h.write(c, 0x58 + 0x28 * i, "latin1"));
  const donnees = Buffer.alloc(octets);
  for (let i = 0; i < octets; i++) donnees[i] = i % 251;
  fs.writeFileSync(fichier, Buffer.concat([h, donnees]));
}

/** Dossier de mire de test : fiche Agfa réelle (fixtures) + .pec synthétique au nom attendu */
function dossierMire(nom, opts) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "mire-"));
  for (const f of fs.readdirSync(path.join(FIXTURES, nom)))
    fs.copyFileSync(path.join(FIXTURES, nom, f), path.join(d, f));
  const pj = fs.readFileSync(path.join(d, "PrintJob.xml"), "utf8");
  const pec = path.basename(/Resource="([^"]+\.pec)"/.exec(pj)[1].replace(/\\/g, "/"));
  fauxPec(path.join(d, pec), opts);
  fs.writeFileSync(
    path.join(d, path.basename(/Thumbnail="([^"]+)"/.exec(pj)[1].replace(/\\/g, "/"))),
    Buffer.from("PNGFAUX"),
  );
  return d;
}

/** Faux FEndMgr : lit les connexions comme FEndMgr.exe et enregistre ce qu'il reçoit */
function fauxFEndMgr({ returnCode = 0 } = {}) {
  const recu = { images: [], posts: [] };
  const srv = net.createServer((s) => {
    let b = Buffer.alloc(0),
      fait = false;
    s.on("data", (d) => {
      b = Buffer.concat([b, d]);
      const t = b.toString("latin1");
      const sep = t.indexOf("\r\n\r\n");
      const lg = +(/Content-Length: (\d+)/.exec(t) || [])[1];
      if (!fait && t.startsWith("POST ") && sep > 0 && b.length - sep - 4 >= lg) {
        fait = true;
        recu.posts.push(b.toString("utf8"));
        s.end(
          `HTTP/1.1 200 OK\r\nServer: X2-FEndMgr\r\nContent-Type: application/vnd.cip4-jmf+xml\r\n\r\n<JMF><Response Type="SubmitQueueEntry" ReturnCode="${returnCode}"/></JMF>`,
        );
      }
    });
    s.on("end", () => {
      if (fait) return;
      const parts = [];
      let o = 0,
        entete = "",
        fin = false;
      while (o < b.length) {
        const f = b.indexOf(0x3e, o);
        const h = b.subarray(o, f + 1).toString("latin1");
        o = f + 1;
        if (h.startsWith("<Img-Part")) {
          const n = +/Length="(\d+)"/.exec(h)[1];
          parts.push(b.subarray(o, o + n));
          o += n;
        } else if (h.startsWith("<Img-End")) {
          fin = true;
          break;
        } else entete = h;
      }
      recu.images.push({ entete, donnees: Buffer.concat(parts), blocs: parts.length, fin });
      s.end();
    });
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ srv, port: srv.address().port, recu })));
}

describe("tauro/mires : envoi au FEndMgr", () => {
  let dossier;
  before(
    () =>
      (dossier = dossierMire("MaxInk", {
        canaux: ["Cyan", "Magenta", "Yellow", "Black", "LightCyan", "LightBlack", "Cyan_2", "Black_2"],
      })),
  );

  it("en-tête .pec : canaux, dpi, pixels, taille", () => {
    const pec = lireMire(dossier).pec;
    const e = lireEnTetePec(pec);
    assert.equal(e.tailleEnTete, 4096);
    assert.deepEqual([e.dpiX, e.dpiY, e.pxX, e.pxY], [1016, 600, 40000, 30144]);
    assert.equal(e.noms.length, 8);
    assert.equal(e.taille, 4096 + 70000);
  });

  it("fiche Agfa : image, réglages d'impression, aperçu", () => {
    const m = lireMire(dossier);
    assert.equal(m.nomAgfa, "MaxInk");
    assert.deepEqual(m.position, { x: 15000, y: 15000 });
    assert.deepEqual(m.feuille, { largeur: 1020000, hauteur: 720000 });
    assert.equal(m.tache.NumberOfPasses, "2");
    assert.equal(m.tache.FastScanResolution, "1016");
    assert.ok(fs.existsSync(m.vignette));
  });

  it("JDF : nom, image (X de l'en-tête, Y = 2 passages de 600), support, encres sans doublon", () => {
    const m = lireMire(dossier);
    const jdf = construireJdf({
      mire: m,
      pec: lireEnTetePec(m.pec),
      nom: "005_S3011A_MIRE_MaxInk",
      urn: "urn://Pos0_0123456789abcdef",
      job: "DG1",
      retour: "http://192.168.1.50:9000",
      type: "MaxInk",
      support: "Papier",
      epaisseur: 150,
    });
    assert.match(jdf, /<JDF [^>]*DescriptiveName="005_S3011A_MIRE_MaxInk"/);
    assert.match(jdf, /<ByteMap [^>]*FrameHeight="30144" FrameWidth="40000"[^>]*Resolution="1016 1200"/);
    assert.match(jdf, /<FileSpec [^>]*URL="urn:\/\/Pos0_0123456789abcdef"/);
    assert.match(jdf, /<Media [^>]*Brand="Papier"[^>]*Thickness="150"/);
    assert.match(jdf, /URL="http:\/\/192\.168\.1\.50:9000\/tauro\/mires\/apercu\/MaxInk\.png"/);
    assert.equal((jdf.match(/ColorantName="Cyan"/g) || []).length, 1);
    assert.match(jdf, /ParamName="NumberOfPasses"><ParamValue_Integer value="2"/);
  });

  it("envoi : image identique à l'octet près (identifiant en ASCII à 0x10), puis SubmitQueueEntry", async () => {
    const f = await fauxFEndMgr();
    try {
      const r = await envoyerMire(
        { dossier, nom: "005_S3011A_MIRE_MaxInk", type: "MaxInk" },
        {
          fendmgr: `127.0.0.1:${f.port}`,
          retour: "http://127.0.0.1:9000",
          support: "Papier",
          epaisseur: 150,
          bloc: 30000,
        },
      );
      assert.equal(f.recu.images.length, 1);
      const img = f.recu.images[0];
      assert.ok(img.fin);
      assert.match(
        img.entete,
        /^<Img Type="PEC-V2\.0" Size="74096" ID="urn:\/\/Pos0_[0-9a-f]{16}" SeparationSet="COLOR"/,
      );
      const id = /Pos0_([0-9a-f]{16})/.exec(img.entete)[1];
      const source = fs.readFileSync(lireMire(dossier).pec);
      assert.equal(img.donnees.subarray(16, 32).toString("latin1"), id);
      assert.ok(img.donnees.subarray(32).equals(source.subarray(32)));
      assert.ok(img.donnees.subarray(0, 16).equals(source.subarray(0, 16)));
      assert.equal(img.blocs, 1 + Math.ceil(70000 / 30000)); // en-tête seul, puis blocs
      assert.equal(f.recu.posts.length, 1);
      const post = f.recu.posts[0];
      assert.match(post, /^POST {2}HTTP\/1\.1\r\n/);
      assert.match(post, /Type="SubmitQueueEntry"/);
      // sans adresse de rappel : FEndMgr se figerait sur un decoGestion arrêté (renvois d'Asanti)
      assert.doesNotMatch(post, /AcknowledgeURL|ReturnJMF/);
      assert.match(post, /<QueueSubmissionParams Hold="false" URL="cid:jdf"\/>/);
      assert.match(post, /URL="http:\/\/127\.0\.0\.1:9000\/tauro\/mires\/apercu\/MaxInk\.png"/);
      assert.match(post, /Content-ID: <jdf>/);
      assert.equal(r.urn, `urn://Pos0_${id}`);
    } finally {
      f.srv.close();
    }
  });

  it("refus du FEndMgr (ReturnCode ≠ 0) : erreur", async () => {
    const f = await fauxFEndMgr({ returnCode: 7 });
    try {
      await assert.rejects(
        envoyerMire(
          { dossier, nom: "X", type: "MaxInk" },
          { fendmgr: `127.0.0.1:${f.port}`, retour: "http://127.0.0.1:9000" },
        ),
        /ReturnCode 7/,
      );
    } finally {
      f.srv.close();
    }
  });

  it("FEndMgr injoignable : erreur", async () => {
    await assert.rejects(
      envoyerMire(
        { dossier, nom: "X", type: "MaxInk" },
        { fendmgr: "127.0.0.1:1", retour: "http://127.0.0.1:9000", delaiMs: 2000 },
      ),
      /ECONNREFUSED|injoignable/,
    );
  });

  it("réponse aux messages de FEndMgr : Response du même type et refID, commande comprise ; JMF vide : enveloppe", () => {
    const r = reponseJmf('<JMF><Signal Type="Status" ID="S_1" xsi:type="SignalStatus"/></JMF>');
    assert.match(r, /<Response [^>]*ReturnCode="0" Type="Status" refID="S_1"/);
    // Une commande sans Response est renvoyée par FEndMgr toutes les 30 s (constaté le 30/11/2026)
    assert.match(
      reponseJmf('<JMF><Command Type="Resource" ID="C_1"/></JMF>'),
      /<Response [^>]*ReturnCode="0" Type="Resource" refID="C_1"/,
    );
    const vide = reponseJmf('<JMF SenderID="JdfCtrlId_TAUROH3300" Version="1.4" />');
    assert.match(vide, /<JMF [^>]*SenderID="decoGestion"/);
    assert.doesNotMatch(vide, /<Response/);
  });
});
