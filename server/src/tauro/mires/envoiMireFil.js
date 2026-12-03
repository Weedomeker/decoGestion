/*
  Fil d'exécution d'envoi d'une mire (voir envoyerMireIsole dans envoiMire.js) : workerData = { mire, o },
  renvoie { ok, resultat } ou { ok: false, message, code }.
*/
"use strict";
const { parentPort, workerData } = require("worker_threads");
const { envoyerMire } = require("./envoiMire");

envoyerMire(workerData.mire, workerData.o).then(
  (resultat) => parentPort.postMessage({ ok: true, resultat }),
  (e) => parentPort.postMessage({ ok: false, message: e.message, code: e.code }),
);
