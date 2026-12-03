/*
  Envoi d'une mire au FEndMgr de la Tauro (port 8891), dans l'ordre d'Asanti (capture du 30/11/2026) :
    1. image : connexion TCP brute, « <Img …/> », puis « <Img-Part Length="N"/> » + N octets (en-tête de
       4096 o, puis blocs de 1 310 720 o), « <Img-End/> » ; FEndMgr ne répond rien et ferme ;
    2. job : POST HTTP (chemin vide) multipart/related, JMF SubmitQueueEntry + JDF ; réponse JMF ReturnCode 0.
       Sans adresse de rappel (voir jmfSoumettre) : FEndMgr ne contacte decoGestion que pour l'aperçu du JDF.
  L'image doit précéder le job (une image inutilisée est purgée après 10 min, un job sans image la réclame).
  FEndMgr coupe une image dès qu'aucun octet n'arrive pendant 10 s (`SocketTimeout`) : envoyée depuis le
  processus des jobs, MaxInk (1,2 Go, ~4 min) l'était à chaque traitement synchrone d'un gros PDF (02 et
  03/12/2026). `envoyerMireIsole` envoie donc depuis un fil d'exécution à part (envoiMireFil.js).
  Le .pec source n'est jamais modifié : l'identifiant (ASCII à 0x10, comme Asanti) est écrit dans la copie envoyée.
*/
"use strict";
const fs = require("fs");
const net = require("net");
const crypto = require("crypto");
const path = require("path");
const { Worker } = require("worker_threads");
const { lireEnTetePec, OFFSET_ID } = require("./pec");
const { lireMire } = require("./fiche");
const { construireJdf, jmfSoumettre, multipart } = require("./jdf");

const BLOC = 1310720;

function adresse(fendmgr) {
  const [host, port] = String(fendmgr || "").split(":");
  if (!host || !(+port > 0)) throw new Error(`Adresse FEndMgr invalide : « ${fendmgr} » (attendu hôte:port)`);
  return { host, port: +port };
}

function connecter(cible, delaiMs) {
  return new Promise((resolve, reject) => {
    const s = net.connect(cible);
    const minuteur = setTimeout(() => {
      s.destroy();
      reject(new Error(`FEndMgr injoignable (${cible.host}:${cible.port})`));
    }, delaiMs);
    s.once("connect", () => {
      clearTimeout(minuteur);
      resolve(s);
    });
    s.once("error", (e) => {
      clearTimeout(minuteur);
      reject(e);
    });
  });
}

async function envoyerImage(cible, { fichier, pec, urn, hex, job, bloc, delaiMs }) {
  const s = await connecter(cible, delaiMs);
  let toutEcrit = false;
  const fermee = new Promise((resolve, reject) => {
    s.on("close", () =>
      toutEcrit ? resolve() : reject(new Error("FEndMgr a fermé la connexion pendant l'envoi de l'image")),
    );
    // FEndMgr ne répond rien : une réinitialisation après <Img-End/> n'est pas une erreur
    s.on("error", (e) => (toutEcrit && e.code === "ECONNRESET" ? undefined : reject(e)));
  });
  // Attendue seulement si toute l'image est écrite ; sinon l'erreur d'écriture est levée à sa place
  fermee.catch(() => {});
  const ecrire = (b) => new Promise((ok, ko) => s.write(b, (e) => (e ? ko(e) : ok())));
  const fd = fs.openSync(fichier, "r");
  try {
    await ecrire(
      Buffer.from(
        `<Img Type="PEC-V2.0" Size="${pec.taille}" ID="${urn}" SeparationSet="COLOR" JobID="${job}" SKU="false"/>`,
        "latin1",
      ),
    );
    const tete = Buffer.alloc(pec.tailleEnTete);
    fs.readSync(fd, tete, 0, tete.length, 0);
    Buffer.from(hex, "latin1").copy(tete, OFFSET_ID);
    await ecrire(Buffer.from(`<Img-Part Length="${tete.length}"/>`, "latin1"));
    await ecrire(tete);
    const tampon = Buffer.alloc(bloc);
    for (let pos = tete.length; pos < pec.taille; ) {
      const n = fs.readSync(fd, tampon, 0, Math.min(bloc, pec.taille - pos), pos);
      if (n <= 0) throw new Error(`${fichier} : lecture interrompue à ${pos} octets`);
      await ecrire(Buffer.from(`<Img-Part Length="${n}"/>`, "latin1"));
      await ecrire(Buffer.from(tampon.subarray(0, n)));
      pos += n;
    }
    await ecrire(Buffer.from("<Img-End/>", "latin1"));
    toutEcrit = true;
    s.end();
  } catch (e) {
    s.destroy();
    throw e;
  } finally {
    fs.closeSync(fd);
  }
  await fermee;
}

async function posterJob(cible, corps, delaiMs) {
  const s = await connecter(cible, delaiMs);
  return new Promise((resolve, reject) => {
    const morceaux = [];
    s.setTimeout(delaiMs, () => {
      s.destroy();
      reject(new Error(`FEndMgr n'a pas répondu en ${Math.round(delaiMs / 1000)} s`));
    });
    s.on("data", (d) => morceaux.push(d));
    s.on("close", () => resolve(Buffer.concat(morceaux).toString("utf8")));
    s.on("error", (e) => (e.code === "ECONNRESET" && morceaux.length ? undefined : reject(e)));
    s.write(
      `POST  HTTP/1.1\r\nConnection: close\r\nContent-Type: multipart/related\r\nHost: ${cible.host}:${cible.port}\r\nAccept: */*\r\nContent-Length: ${corps.length}\r\n\r\n`,
    );
    s.write(corps);
  });
}

/**
 * mire = { dossier (Diagnostics), nom (affiché dans la liste Tauro), type (MaxInk | NozzleCheckWhite) }
 * o = { fendmgr "hôte:port", retour (URL de decoGestion vue de la Tauro), support, epaisseur, throwDistanceOffset,
 *       bloc, delaiMs }
 * Renvoie { urn, job } ; lève une erreur si FEndMgr est injoignable ou refuse le job.
 */
async function envoyerMire(mire, o) {
  const cible = adresse(o.fendmgr);
  if (!o.retour) throw new Error("Adresse de retour de decoGestion non configurée (miresTauro.retour)");
  const delaiMs = o.delaiMs ?? 60000;
  const fiche = lireMire(mire.dossier);
  const pec = lireEnTetePec(fiche.pec);
  const hex = crypto.randomBytes(8).toString("hex");
  const urn = `urn://Pos0_${hex}`;
  const job = `DG${Date.now()}${crypto.randomBytes(2).toString("hex")}`;
  const date = new Date().toISOString().replace(/\.\d+Z$/, "+00:00");

  await envoyerImage(cible, { fichier: fiche.pec, pec, urn, hex, job, bloc: o.bloc || BLOC, delaiMs });

  const jdf = construireJdf({
    mire: fiche,
    pec,
    nom: mire.nom,
    urn,
    job,
    retour: o.retour,
    type: mire.type,
    support: o.support,
    epaisseur: o.epaisseur,
    throwDistanceOffset: o.throwDistanceOffset,
    date,
  });
  const reponse = await posterJob(
    cible,
    multipart(jmfSoumettre({ id: `m${job}`, date }), jdf),
    delaiMs,
  );
  const statut = (/^HTTP\/1\.\d (\d+)/.exec(reponse) || [])[1];
  const code = (/ReturnCode="(\d+)"/.exec(reponse) || [])[1];
  if (statut !== "200" || code !== "0") {
    throw new Error(`FEndMgr a refusé la mire ${mire.nom} (HTTP ${statut ?? "?"}, ReturnCode ${code ?? "?"})`);
  }
  return { urn, job };
}

/**
 * Même envoi que envoyerMire, depuis un fil d'exécution à part : le traitement des PDF, synchrone dans le
 * processus principal, ne peut plus interrompre le flux de l'image plus de 10 s.
 */
function envoyerMireIsole(mire, o) {
  return new Promise((resolve, reject) => {
    const fil = new Worker(path.join(__dirname, "envoiMireFil.js"), { workerData: { mire, o } });
    let fini = false;
    fil.once("message", (m) => {
      fini = true;
      if (m.ok) resolve(m.resultat);
      else reject(Object.assign(new Error(m.message), m.code ? { code: m.code } : {}));
    });
    fil.once("error", (e) => {
      fini = true;
      reject(e);
    });
    fil.once("exit", (code) => {
      if (!fini) reject(new Error(`Envoi de la mire ${mire.nom} interrompu (fil d'exécution arrêté, code ${code})`));
    });
  });
}

module.exports = { envoyerMire, envoyerMireIsole, adresse };
