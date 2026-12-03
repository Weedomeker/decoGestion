/*
  Routes appelées par le FEndMgr de la Tauro pour les mires que decoGestion lui envoie :
    - POST /tauro/jmf/:job : accusé de réception, états du job, réglages modifiés à la Tauro (Resource).
      Toujours acquitté par une Response JMF, commandes comprises, même mires désactivées : sans elle,
      FEndMgr renvoie le message et le garde en file de réessai (x2resources\Queued\<adresse de decoGestion>).
      Depuis le 03/12/2026 les mires ne donnent plus d'adresse de rappel : la route ne sert qu'à celles
      envoyées avant et encore sur la Tauro, et reste pour qu'elles ne figent pas FEndMgr.
    - GET /tauro/mires/apercu/:type.png : aperçu de la mire (vignette du dossier Diagnostics), que
      FEndMgr télécharge à la réception du job.
*/
"use strict";
const express = require("express");
const fs = require("fs");
const { configMires } = require("./config");
const { lireMire } = require("./fiche");
const { reponseJmf } = require("./jdf");

function routeurMires({ state, logger }) {
  const router = express.Router();

  router.post("/tauro/jmf/:job", express.text({ type: () => true, limit: "2mb" }), (req, res) => {
    const corps = typeof req.body === "string" ? req.body : "";
    const quoi = /<(Acknowledge|Signal|Command|Query)\b[^>]*\sType="(\w+)"/.exec(corps);
    const qe = (/QueueEntryID="(\d+)"/.exec(corps) || [])[1];
    const etat = (/<JobPhase\b[^>]*\sStatus="(\w+)"/.exec(corps) || [])[1];
    const modif = [...corps.matchAll(/<Modifier Name="(\w+)" Value="([^"]*)"/g)].map((m) => `${m[1]}=${m[2]}`);
    logger.info(
      `Tauro → mire ${req.params.job} : ${quoi ? `${quoi[1]} ${quoi[2]}` : "message"}` +
        `${qe ? ` (QueueEntryID ${qe})` : ""}${etat ? ` ${etat}` : ""}${modif.length ? ` ${modif.join(", ")}` : ""}`,
    );
    const reponse = reponseJmf(corps);
    if (!reponse) return res.status(200).set("Content-Length", "0").end();
    res.status(200).type("application/vnd.cip4-jmf+xml").send(reponse);
  });

  router.get("/tauro/mires/apercu/:fichier", (req, res) => {
    const type = String(req.params.fichier).replace(/\.png$/i, "");
    const dossier = configMires(state)?.dossiers?.[type];
    if (!dossier) return res.status(404).end();
    try {
      const { vignette } = lireMire(dossier);
      if (!vignette || !fs.existsSync(vignette)) return res.status(404).end();
      res.type("image/png").send(fs.readFileSync(vignette));
    } catch (error) {
      logger.warn(`Aperçu de la mire ${type} illisible : ${error.message}`);
      res.status(404).end();
    }
  });

  return router;
}

module.exports = { routeurMires };
