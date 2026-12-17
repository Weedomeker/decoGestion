const path = require("path");
const os = require("os");
const fs = require("fs");
const { performance } = require("perf_hooks");
const logger = require("../logger/logger");
const modifyPdf = require("../app");
const amalgameCredences = require("../amalgameCredences.js").modifyPdf;
const createDec = require("../dec");
const generateCutFile = require("../generateCutFile").generateCutFile;
const createJob = require("../jobsList");
const modelDeco = require("../models/Deco");
const refModels = require("../services/refModels");
const modelRefDeco = refModels.LM;
const checkVernis = require("../checkVernis");
const { generateStickers, createStickersPage } = require("../generateStickers");
const { lireMiniatureForcee } = require("../stickers/miniatureForcee");
const generateImages = require("../generateImages");
const getPreview = require("../getPreview");
const findStock = require("../findStock");
const Stocks = require("../models/Stocks");
const { state } = require("../services/appState");
const { saveProfilsKits, getPrixVisuel } = require("../services/profilsKitsService");
const { claimStubOrCreate, compterPanneauSurMesure } = require("../services/decoStubService");
const dossierService = require("../gamesys/services/dossierService");
const annulationGamesys = require("../services/annulationGamesysService");
const { saveFormatsTauroIfNeeded } = require("../services/formatsService");
const { broadcastWS, broadcastCompletedJob } = require("../services/websocketService");
const usePdfWorker = require("../utils/pdfWorker");
const { createStagingDir, removeStagingDir } = require("../utils/hotFolderDelivery");
const { deposerPdf, copierEnAttente, inscrireSansPdf } = require("../tauro/depotTauro");
const fileDepot = require("../tauro/fileDepot");
const { buildHistoryFilter } = require("../utils/historyFilter");
const { texte, regexLitterale } = require("../utils/rechercheTexte");
const { ENTETE_CSV, CHAMPS_CSV, ligneCsv } = require("../utils/historyCsv");
const { calculerPlan } = require("../tauro/planTauro");
const { lancerTauro, trierPourEtiquettes } = require("../tauro/lancerTauro");
const { UnrecoverableError } = require("bullmq");
const { withMongoRetry } = require("../utils/retryMongo");
const { formatDureeMs } = require("../utils/duree");
const { castoName } = require("../utils/jobNames");
const { nomsJob, prefixeJpg } = require("../utils/nomsJob");
const { buildCoteClientComment } = require("../utils/coteClient");
const { mentionExpo, commentaireExpo } = require("../expo/mention");
const { plaqueTropPetite } = require("../utils/credencePlaque");
const { extractRefFromFilename, validateRefFormat, REF_FORMAT_HINT } = require("../services/referencesCheckService");
const { setConcurrency, getConcurrency } = require("../services/queueService");
const { controlerEspaceDisque, basculerSortieSecours } = require("../utils/espaceDisque");
const queueControl = require("../services/queueControlService");
const progression = require("../services/progressionService");
const { saveJobsConcurrency, getConfig } = require("../services/configService");
const { composeJpgPage } = require("../composeJpgPage");
const { imposerPanneau } = require("../surMesure/impositionPool");
const { nomFichierCut } = require("../surMesure/imposition");
const { refusJobSurMesure } = require("../surMesure/controleJob");
const { finitionDuVernis } = require("../surMesure/finition");
const { plaqueMm } = require("../surMesure/apparierPanneaux");
const { baseFichierSurMesure, cheminApercuSurMesure, formatReel } = require("../surMesure/nomFichier");
const { hauteurGabarit } = require("./surMesureController");

// Met le JPG du job au format de page configuré, avec son nom en en-tête.
// En cas d'échec, le JPG brut reste livré : la mise en page ne doit pas bloquer la production.
// Un JPG fraîchement écrit peut rester verrouillé un instant sous Windows (antivirus, indexation) :
// l'ouverture échoue alors en UNKNOWN/EBUSY/EPERM, d'où quelques nouvelles tentatives espacées.
// Le nom du fichier est imprimé (préfixe de session Tauro compris).
async function applyJpgPage(jpgPath, cmd) {
  if (!fs.existsSync(jpgPath) || fs.statSync(jpgPath).size === 0) return;
  const transientCodes = ["UNKNOWN", "EBUSY", "EPERM"];
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await composeJpgPage(jpgPath, getConfig()?.jpgPage);
      return;
    } catch (error) {
      if (attempt < 3 && transientCodes.includes(error.code)) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        continue;
      }
      logger.error(`Mise en page du JPG impossible : ${error.message}`, { cmd });
      return;
    }
  }
}

// 1234567 → "1.2 Mo" (lignes de log).
function formatSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} Mo` : `${Math.round(bytes / 1024)} Ko`;
}

// Résout sur le premier modèle qui retourne un document non-null, avec son index.
// Court-circuite dès le premier résultat trouvé plutôt que d'attendre tous les modèles.
function findFirstRef(models, ref) {
  return new Promise((resolve) => {
    let remaining = models.length;
    if (remaining === 0) return resolve({ doc: null, index: -1 });
    let settled = false;
    models.forEach((model, index) => {
      const refNum = Number(ref);
      const refQuery = !isNaN(refNum) ? { $in: [String(ref), refNum] } : String(ref);
      model
        .findOne({ ref: refQuery })
        .lean()
        .then((doc) => {
          remaining--;
          if (doc && !settled) {
            settled = true;
            resolve({ doc, index });
          } else if (remaining === 0 && !settled) {
            resolve({ doc: null, index: -1 });
          }
        })
        .catch(() => {
          remaining--;
          if (remaining === 0 && !settled) resolve({ doc: null, index: -1 });
        });
    });
  });
}

function getJobs(req, res) {
  // Pendant un traitement, la file garde les jobs déjà faits jusqu'à la fin : ils ne sont plus « en attente ».
  const traites = new Set(state.jobs.completed.map((job) => String(job._id)));
  const jobs = state.jobs.jobs.filter((job) => !traites.has(String(job._id)));
  res.json({ ...state.jobs, jobs, repriseArret: state.repriseArret, depotsEnAttente: state.depotsEnAttente });
}

// « Vu » sur l'avertissement d'arrêt pendant un traitement : retiré pour tous les postes.
function effacerRepriseArret(req, res) {
  state.repriseArret = null;
  broadcastWS({ type: "update" });
  res.status(204).end();
}

async function editJob(req, res) {
  const updates = req.body;

  if (!updates._id) {
    return res.status(400).json({ error: "ID requis" });
  }

  const objIndex = state.jobs.jobs.findIndex((obj) => String(obj._id) === String(updates._id));

  if (objIndex === -1) {
    return res.status(404).json({ error: "Objet non trouvé" });
  }

  // Prise de stock : recalculée côté serveur à partir de la quantité réellement disponible
  // (jamais depuis les valeurs envoyées par le client, potentiellement obsolètes).
  if (updates.useStock === true) {
    return applyStockToJob(objIndex, res);
  }

  const allowedFields = ["ville", "ex", "format", "visuel", "stock", "use", "useStock"];

  const filteredUpdates = Object.keys(updates)
    .filter((key) => allowedFields.includes(key))
    .reduce((obj, key) => {
      obj[key] = updates[key];
      return obj;
    }, {});

  state.jobs.jobs[objIndex] = {
    ...state.jobs.jobs[objIndex],
    ...filteredUpdates,
  };

  broadcastWS({
    type: "update",
    object: state.jobs.jobs[objIndex],
  });

  res.status(200).json({
    message: "Objet mis à jour avec succès",
    object: state.jobs.jobs[objIndex],
  });
}

// Retire du stock la quantité disponible pour un job (jusqu'à `job.ex`).
// Si le stock ne couvre qu'une partie de la commande, le job existant est réduit
// au solde à produire (production normale) et un job jumeau, marqué `useStock`,
// est créé pour la quantité couverte par le stock — les deux partagent le même
// `cmd`, donc `generateStickers` (qui groupe par `cmd` et cumule les `ex`) numérote
// correctement les étiquettes sur le total réel de la commande.
async function applyStockToJob(objIndex, res) {
  const job = state.jobs.jobs[objIndex];
  // Crédence dupliquée : le stock se compte en panneaux, job.ex en plaques de 2 panneaux.
  const requestedEx = parseInt(job.panneaux || job.ex) || 0;

  if (!job.ref || requestedEx < 1) {
    return res.status(400).json({ error: "Job invalide pour une prise en stock." });
  }

  try {
    const stock = await findStock(job.ref);
    const availableEx = parseInt(stock?.ex) || 0;

    if (availableEx < 1) {
      return res.status(409).json({ error: "Ce visuel n'est plus disponible en stock." });
    }

    const stockQty = Math.min(availableEx, requestedEx);
    const remainingEx = requestedEx - stockQty;

    const qty = (n) => (job.panneaux ? { panneaux: n, ex: Math.ceil(n / 2) } : { ex: n });
    if (remainingEx > 0) {
      state.jobs.jobs[objIndex] = { ...job, ...qty(remainingEx), useStock: false };
      const stockJob = { ...job, _id: Date.now(), ...qty(stockQty), useStock: true };
      state.jobs.jobs.push(stockJob);
    } else {
      state.jobs.jobs[objIndex] = { ...job, useStock: true };
    }

    broadcastWS({ type: "update" });

    return res.status(200).json({
      message:
        remainingEx > 0
          ? `${stockQty} ex pris en stock, ${remainingEx} ex ajouté(s) en production pour la commande N°${job.cmd}.`
          : `Commande N°${job.cmd} entièrement couverte par le stock (${stockQty} ex).`,
      stockQty,
      remainingEx,
    });
  } catch (error) {
    logger.error(`Erreur lors de la prise en stock du job ${job.cmd} (ref ${job.ref}) : ${error.message}`);
    return res.status(500).json({ error: "Erreur serveur lors de la prise en stock." });
  }
}

async function addJob(req, res) {
  const data = {
    client: req.body.client,
    allFormatTauro: req.body.allFormatTauro,
    formatTauro: req.body.formatTauro,
    prodBlanc: req.body.prodBlanc,
    format: req.body.format,
    format2: req.body.format2,
    visuel: req.body.visuel,
    visuel2: req.body.visuel2,
    numCmd: req.body.numCmd ? req.body.numCmd : 0,
    numCmd2: req.body.numCmd2 ? req.body.numCmd2 : 0,
    sousDossier: req.body.sousDossier || "",
    sousDossier2: req.body.sousDossier2 || "",
    prix: req.body.prix,
    prix2: req.body.prix2,
    ville: typeof req.body.ville === "string" ? req.body.ville.toUpperCase() : "",
    ex: req.body.ex !== null ? req.body.ex : "",
    perte: req.body.perte,
    regmarks: req.body.regmarks,
    bandes: req.body.bandes !== false,
    cut: req.body.cut,
    teinteMasse: req.body.teinteMasse,
    stock: req.body.stock,
    surMesure: req.body.surMesure,
    surMesureKind: req.body.surMesureKind,
    orientation: req.body.orientation,
    printFormat: req.body.printFormat,
    smPanneau: req.body.smPanneau,
    expo: req.body.expo === true,
    // Réf de la ligne Gamesys pour un PDF expo sans réf dans son nom (« ARCHE … EXPO gauche MAT.pdf »).
    expoRef: req.body.expo === true && req.body.expoRef ? String(req.body.expoRef).trim() : "",
  };
  // Les refus n'apparaissaient que dans le navigateur : un dossier bloqué ne laissait aucune trace côté serveur.
  const reject = (status, body) => {
    logger.warn(
      `add_job refusé (${status}) cmd=${data.numCmd} client=${data.client} visuel=${data.visuel} format=${data.format} formatTauro=${data.formatTauro} : ${body.error}`,
    );
    return res.status(status).json(body);
  };
  if (!data.client || !data.visuel || !data.formatTauro || !data.format) {
    return reject(400, { error: "Champs obligatoires manquants : client, visuel, format, formatTauro." });
  }

  const client = data.client.toUpperCase();
  const client2 = (req.body.client2 || data.client)?.toUpperCase();
  let visuel = data.visuel?.split("/").pop() || "";
  let visuel2 = data.visuel2?.split("/").pop() || "";

  if (client === "BRICO") {
    visuel = visuel.replace(".pdf", "").trim();
  }
  if (client2 === "BRICO") {
    visuel2 = visuel2.replace(".pdf", "").trim();
  }

  const visuPath = data.visuel;
  let visuPath2 = data.visuel2;
  const formatTauro = data.formatTauro?.split("_")?.pop() || "";
  let prodBlanc = data.prodBlanc;
  const format = data.format;
  let format2 = data.format2;
  const reg = data.regmarks;
  const teinteMasse = data.teinteMasse;

  // Validation du nombre d'exemplaires
  const nbEx = parseInt(data.ex);
  if (!nbEx || nbEx < 1) {
    return reject(400, { error: "Le nombre d'exemplaires doit être un entier positif (≥ 1)." });
  }

  // Dossier annulé dans Gamesys : alerte (409), l'opérateur peut confirmer et renvoyer avec
  // `confirmAnnule` (réimpression, SAV…). Gamesys injoignable → pas d'alerte, jamais de blocage.
  if (req.body.confirmAnnule === true) {
    logger.warn(`add_job : ajout confirmé sans contrôle d'annulation Gamesys cmd=${data.numCmd} cmd2=${data.numCmd2}`);
  } else {
    const annules = await annulationGamesys.dossiersAnnules([
      { numCmd: data.numCmd, sousDossier: data.sousDossier },
      { numCmd: data.numCmd2, sousDossier: data.sousDossier2 },
    ]);
    if (annules.length > 0) {
      const liste = annules.map((n) => `N°${n}`).join(", ");
      return reject(409, {
        code: "DOSSIER_ANNULE",
        annules,
        error: `${annules.length > 1 ? "Les commandes" : "La commande"} ${liste} ${
          annules.length > 1 ? "sont annulées" : "est annulée"
        } dans Gamsys.`,
      });
    }
  }

  // Sur-mesure imposé depuis le PDF des créa : un job par panneau, sans référence catalogue.
  const smPanneau = data.surMesure && data.surMesureKind === "visuel" ? data.smPanneau : null;
  if (smPanneau) {
    const refus = refusJobSurMesure({
      panneau: smPanneau,
      formatTauro,
      decoupeSM: state.paths.sortieDecoupeSM,
      jobs: state.jobs.jobs,
    });
    if (refus) return reject(400, refus);
    data.printFormat = `${smPanneau.largeur / 10}x${smPanneau.hauteur / 10}`;
  }

  // Crédences BRICO/CASTO : règle selon le nombre d'exemplaires
  // (?!\d) évite de capturer "100x25" dans "100x255" — seules "300x60" / "255x60" matchent
  const _formatVisuCheck = format?.match(/\d{3}x\d{2}(?!\d)/i)?.[0] || "";
  const isCredenceBricoCasto = !!_formatVisuCheck && (client === "BRICO" || client === "CASTO");
  // 1 ex complété par le même visuel sans n° de commande 2 : le 2e panneau part en stock.
  // Explicite (complementStock) ou implicite (même visuel choisi en 2e partie, N° commande 2 vide).
  const sameVisuelSansCmd2 = !!data.visuel2 && data.visuel2 === data.visuel && !parseInt(data.numCmd2);
  const complementStock = isCredenceBricoCasto && nbEx === 1 && (req.body.complementStock === true || sameVisuelSansCmd2);
  if (req.body.complementStock === true && !complementStock) {
    return reject(400, {
      error: "Le complément stock n'est possible que pour une crédence BRICO/CASTO à 1 ex.",
    });
  }
  // Crédence dupliquée : nombre de panneaux commandés (job.ex devient le nombre de plaques).
  let panneauxDuplique = null;
  if (isCredenceBricoCasto) {
    if (complementStock) {
      data.visuel2 = data.visuel;
      data.format2 = data.format;
      data.numCmd2 = 0;
      data.sousDossier2 = "";
      data.prix2 = undefined;
      visuel2 = visuel;
      visuPath2 = data.visuel;
      format2 = data.format;
    } else if (nbEx === 1 && !data.visuel2) {
      return reject(400, {
        error: "Les crédences BRICO/CASTO (1 ex) doivent être amalgamées avec un 2e visuel différent.",
      });
    } else if (nbEx >= 2 && (!data.visuel2 || data.visuel2 === data.visuel)) {
      // 2 ex : même visuel amalgamé 2 fois sur la plaque, les 2 panneaux appartiennent à la commande —
      // sans numCmd2, cmd2 vaudrait 0 et l'étiquette V2 sortirait en "STOCK" (generateStickers).
      // Chaque plaque porte 2 panneaux : ex = nombre de plaques. Un nombre impair laisse un panneau
      // en trop sur la dernière plaque, qui part en stock (processJob).
      panneauxDuplique = nbEx;
      data.ex = Math.ceil(nbEx / 2);
      data.visuel2 = data.visuel;
      data.format2 = data.format;
      if (!parseInt(data.numCmd2)) data.numCmd2 = data.numCmd;
      visuel2 = visuel;
      visuPath2 = data.visuel;
      format2 = data.format;
    }
  }

  // Crédences : finitions incompatibles (MAT vs BRILLANT) interdites à l'amalgame
  if (_formatVisuCheck && (client === "BRICO" || client === "CASTO") && visuPath2 && visuPath2 !== visuPath) {
    const fin1 = /brillant/i.test(visuPath) ? "BRILLANT" : /mat/i.test(visuPath) ? "MAT" : null;
    const fin2 = /brillant/i.test(visuPath2) ? "BRILLANT" : /mat/i.test(visuPath2) ? "MAT" : null;
    if (fin1 && fin2 && fin1 !== fin2) {
      return reject(400, {
        error: `Amalgame impossible : finitions incompatibles (panneau 1 : ${fin1}, panneau 2 : ${fin2}). Les deux crédences doivent avoir la même finition.`,
      });
    }
  }

  // Crédences : la plaque doit contenir les panneaux côte à côte (255x60 + 300x60 → 150x305)
  if (_formatVisuCheck && !teinteMasse) {
    const emprise = plaqueTropPetite(formatTauro, format, visuPath2 ? format2 : "");
    if (emprise) {
      return reject(400, {
        error: `Plaque ${formatTauro} trop petite pour les crédences (emprise ${emprise.width}x${emprise.height} requise). Choisissez une plaque plus grande.`,
      });
    }
  }

  // Vérification que les fichiers visuels existent bien sur le disque
  if (visuPath && !teinteMasse) {
    if (!fs.existsSync(path.resolve(visuPath))) {
      return reject(400, { error: `Visuel introuvable sur le disque : ${visuPath}` });
    }
  }
  if (visuPath2 && !teinteMasse) {
    if (!fs.existsSync(path.resolve(visuPath2))) {
      return reject(400, { error: `2e visuel introuvable sur le disque : ${visuPath2}` });
    }
  }

  state.process.writePath = prodBlanc
    ? path.join(state.paths.saveFolder, "Prod avec BLANC")
    : path.join(state.paths.saveFolder, `Deco_Std_${formatTauro}`);

  let prefixClient = "";
  if (client === null) {
    prefixClient = "";
  } else if (client === "LM") {
    prefixClient = "LM";
  } else if (client === "CASTO") {
    prefixClient = "CASTO";
  } else if (client === "BRICO") {
    prefixClient = "BRICO";
  } else if (client === "ECOM") {
    prefixClient = "ECOM";
  }

  let prefixClient2 = "";
  if (client2 === "LM") prefixClient2 = "LM";
  else if (client2 === "CASTO") prefixClient2 = "CASTO";
  else if (client2 === "BRICO") prefixClient2 = "BRICO";
  else if (client2 === "ECOM") prefixClient2 = "ECOM";

  state.process.fileName = `${data.numCmd} - ${prefixClient} ${
    data.ville ? `${data.ville.toUpperCase()  } - ` : ""
  }${teinteMasse === true ? format?.split("_").pop()?.replace("/", "") : formatTauro} - ${visuel.replace(
    /\.[^/.]+$/,
    "",
  )}${data.expo ? mentionExpo(visuel) : ""} ${data.ex}_EX`;

  state.process.fileName2 = `${data.numCmd2 === 0 ? "" : `${data.numCmd2  } - `}${prefixClient2} ${
    data.ville ? `${data.ville.toUpperCase()  } - ` : ""
  }${teinteMasse === true ? format2?.split("_").pop() : formatTauro} - ${visuel2.replace(/\.[^/.]+$/, "")} ${
    data.ex
  }_EX`;

  try {
    if (!fs.existsSync(state.process.writePath)) {
      fs.mkdirSync(state.process.writePath, { recursive: true });
    }
    if (!fs.existsSync(`${state.paths.jpgPath}/${state.paths.sessionPRINTSA}`)) {
      fs.mkdirSync(`${state.paths.jpgPath}/${state.paths.sessionPRINTSA}`, { recursive: true });
    }
  } catch (err) {
    return reject(500, { error: `Impossible de créer le dossier de sortie : ${err.message}` });
  }

  const smBase = smPanneau
    ? baseFichierSurMesure({
        cmd: data.numCmd,
        client,
        ville: data.ville,
        panneau: smPanneau,
        orientation: data.orientation,
        jobs: state.jobs.jobs,
      })
    : undefined;
  if (smBase) state.process.fileName = `${smBase}${data.expo ? mentionExpo(smBase) : ""} ${data.ex}_EX`;

  state.process.jpgName = `${state.paths.jpgPath}/${state.paths.sessionPRINTSA}/${state.process.fileName}`;
  state.process.jpgName2 = `${state.paths.jpgPath}/${state.paths.sessionPRINTSA}/${state.process.fileName2}`;

  const exactFormat = format?.match(/\d{3}x\d{2,}/i)?.[0];
  const query = { $text: { $search: visuel } };
  if (exactFormat) query.format = exactFormat;

  let findRefTeinteMasse = null;
  if (data.teinteMasse) {
    try {
      findRefTeinteMasse = await modelRefDeco
        .find(query, { score: { $meta: "textScore" } })
        .sort({ score: { $meta: "textScore" } })
        .limit(1);
    } catch (err) {
      logger.warn(`Recherche RefDeco teinte masse échouée (index texte manquant ?) : ${err.message}`);
      findRefTeinteMasse = [];
    }
  }

  const matchRef = smPanneau
    ? smPanneau.deco || smPanneau.nom
    : data.teinteMasse
      ? findRefTeinteMasse?.[0]?.ref
      : extractRefFromFilename(visuel, client) || data.expoRef || null;
  const matchRef2 = visuel2 ? extractRefFromFilename(visuel2, client2) : null;

  // Validation du format de la référence extraite (avant toute requête MongoDB)
  if (matchRef && !teinteMasse && !smPanneau && !validateRefFormat(matchRef, client)) {
    return reject(400, {
      error: `Format de référence non conforme pour le client ${client} : "${matchRef}" extrait de "${visuel}". Attendu : ${REF_FORMAT_HINT[client] || "format inconnu"}.`,
      code: "REF_FORMAT_INVALID",
    });
  }
  if (matchRef2 && visuel2 && !validateRefFormat(matchRef2, client2)) {
    return reject(400, {
      error: `Format de référence non conforme pour le client ${client2} (visuel 2) : "${matchRef2}" extrait de "${visuel2}". Attendu : ${REF_FORMAT_HINT[client2] || "format inconnu"}.`,
      code: "REF_FORMAT_INVALID",
    });
  }

  // Validation MongoDB des références extraites
  const RefModelClient = refModels[client];
  const RefModelClient2 = refModels[client2];
  const otherRefModels = Object.values(refModels);

  let refCrossClientWarning = null;
  let prodBlancCorrected = false;
  let refValidated = null;
  let refValidated2 = null;

  // Vérification référence 1
  if (!matchRef && !teinteMasse) {
    return reject(400, {
      error: `Impossible d'extraire une référence du fichier "${visuel}" pour le client ${client}.`,
      code: "REF_EXTRACTION_FAILED",
    });
  }

  if (matchRef && RefModelClient && !smPanneau) {
    try {
      const allModels = [RefModelClient, ...otherRefModels.filter((m) => m !== RefModelClient)];
      const { doc, index: resultIndex } = await findFirstRef(allModels, matchRef);
      refValidated = doc;

      // Vérifier si la référence provient d'une collection d'un autre client
      if (refValidated && resultIndex > 0) {
        refCrossClientWarning = `Référence "${matchRef}" déclarée pour le client ${client} mais trouvée dans une autre collection. Vérifiez la cohérence.`;
        logger.warn(`${refCrossClientWarning}`);
      }
      if (!refValidated) {
        return reject(400, {
          error: `Référence "${matchRef}" introuvable en base MongoDB (client ${client}). Vérifiez que ce visuel est bien référencé.`,
          code: "REF_NOT_FOUND",
        });
      }
      // Vérification cohérence format fichier vs base
      const formatFromRef = refValidated.format?.toLowerCase();
      const formatFromFile = format?.match(/\d{2,}x\d{2,}/i)?.[0]?.toLowerCase();
      if (formatFromRef && formatFromFile && formatFromRef !== formatFromFile) {
        const msg = `Format incohérent pour la ref ${matchRef} : sélectionné=${formatFromFile}, base=${formatFromRef}. Vérifiez le format du visuel.`;
        logger.warn(`${msg}`);
        return reject(400, { error: msg, code: "FORMAT_MISMATCH" });
      }
      // RefEcom.blanc : forcer prodBlanc si la référence est marquée blanc en base
      if (client === "ECOM" && refValidated.blanc === true && !prodBlanc) {
        logger.warn(`RefEcom ${matchRef} marquée blanc=true en base mais prodBlanc=false — correction automatique`);
        prodBlanc = true;
        prodBlancCorrected = true;
        state.process.writePath = path.join(state.paths.saveFolder, "Prod avec BLANC");
        if (!fs.existsSync(state.process.writePath)) {
          fs.mkdirSync(state.process.writePath, { recursive: true });
        }
      }
    } catch (err) {
      logger.error(`Erreur MongoDB validation ref "${matchRef}" (${client}) : ${err.message}`);
      return res.status(500).json({ error: "Erreur lors de la vérification de la référence en base.", code: "DB_ERROR" });
    }
  }

  // Vérification référence 2 (si visuel2 présent)
  if (matchRef2 && RefModelClient2 && visuel2) {
    try {
      const allModels2 = [RefModelClient2, ...otherRefModels.filter((m) => m !== RefModelClient2)];
      const { doc: doc2, index: resultIndex2 } = await findFirstRef(allModels2, matchRef2);
      refValidated2 = doc2;

      if (refValidated2 && resultIndex2 > 0) {
        const warn2 = `Référence 2 "${matchRef2}" déclarée pour le client ${client2} mais trouvée dans une autre collection. Vérifiez la cohérence.`;
        logger.warn(`${warn2}`);
        refCrossClientWarning = refCrossClientWarning ? `${refCrossClientWarning} · ${warn2}` : warn2;
      }
      if (!refValidated2) {
        return reject(400, {
          error: `Référence 2 "${matchRef2}" introuvable en base MongoDB (client ${client2}). Vérifiez que ce visuel est bien référencé.`,
          code: "REF_NOT_FOUND",
        });
      }
      const formatFromRef2 = refValidated2.format?.toLowerCase();
      const formatFromFile2 = format2?.match(/\d{2,}x\d{2,}/i)?.[0]?.toLowerCase();
      if (formatFromRef2 && formatFromFile2 && formatFromRef2 !== formatFromFile2) {
        const msg2 = `Format incohérent pour la ref 2 ${matchRef2} : sélectionné=${formatFromFile2}, base=${formatFromRef2}. Vérifiez le format du visuel.`;
        logger.warn(`${msg2}`);
        return reject(400, { error: msg2, code: "FORMAT_MISMATCH" });
      }
    } catch (err) {
      logger.error(`Erreur MongoDB validation ref2 "${matchRef2}" (${client2}) : ${err.message}`);
      return res.status(500).json({ error: "Erreur lors de la vérification de la référence 2 en base.", code: "DB_ERROR" });
    }
  }

  const newJob = createJob(
    client,
    data.numCmd,
    data.numCmd2,
    data.ville,
    format?.match(/\d{2,}x\d{2,}/i)?.[0],
    format2?.match(/\d{2,}x\d{2,}/i)?.[0],
    formatTauro,
    visuel,
    visuel2,
    matchRef ? matchRef : 0,
    matchRef2 ? matchRef2 : 0,
    data.ex,
    visuPath,
    visuPath2,
    state.process.writePath,
    state.process.jpgName,
    state.process.jpgName2,
    data.perte,
    reg,
    data.cut,
    data.teinteMasse,
    data.stock ? data.stock : false,
    prodBlanc,
    client2,
    refValidated || null,
    refValidated2 || null,
    data.prix,
    data.prix2,
    data.sousDossier,
    data.sousDossier2,
    {
      surMesure: !!data.surMesure,
      surMesureKind: data.surMesureKind || undefined,
      orientation: data.orientation || undefined,
      printFormat: data.printFormat || undefined,
      smPage: smPanneau?.page,
      smNom: smPanneau?.nom,
      smBase,
      smFormat: smPanneau ? formatReel(smPanneau) : undefined,
      smVernis: smPanneau?.vernis || undefined,
      expo: data.expo,
      // Expo standard : nom de sa miniature d'étiquette (Apercus/), rendue depuis le PDF de la créa.
      expoBase: data.expo && !smPanneau ? state.process.fileName.replace(/ \d+_EX$/, "") : undefined,
    },
  );
  newJob.bandes = data.bandes;
  if (complementStock) newJob.complementStock = true;
  if (panneauxDuplique) newJob.panneaux = panneauxDuplique;

  const jobExist = state.jobs.jobs.find(
    (item) =>
      item.cmd === newJob.cmd &&
      item.ref === newJob.ref &&
      item.visuel === newJob.visuel &&
      item.visuel2 === newJob.visuel2 &&
      item.smPage === newJob.smPage &&
      // Une page « _2ex » donne un panneau par ligne Gamesys : même page, noms différents.
      item.smNom === newJob.smNom &&
      // Un expo (logo) et un panneau catalogue de même réf ne sont pas le même visuel.
      !!item.expo === !!newJob.expo &&
      !!item.complementStock === !!newJob.complementStock,
  );

  if (!jobExist) {
    state.jobs.jobs.push(newJob);
    broadcastWS({ type: "update" });
  }

  let modelStock = null;
  // Un panneau en stock n'a pas le logo d'un expo : rien à proposer.
  if (matchRef && !data.expo) {
    const stock = await findStock(matchRef);
    if (stock) {
      const { visuel, finition, format, ref, ex } = stock;
      modelStock = { visuel, ref, format, finition, ex };
    }
  }

  if (jobExist) {
    // Conserve tous les sous-dossiers fusionnés (clés du journal Tauro)
    jobExist.sousDossiers = [
      ...new Set([...(jobExist.sousDossiers || [jobExist.sousDossier]), newJob.sousDossier].filter(Boolean)),
    ];
    if (newJob.panneaux) {
      jobExist.panneaux = (jobExist.panneaux || parseInt(jobExist.ex) * 2) + newJob.panneaux;
      jobExist.ex = Math.ceil(jobExist.panneaux / 2);
    } else {
      jobExist.ex = parseInt(jobExist.ex) + parseInt(newJob.ex);
    }
    broadcastWS({ type: "update", object: jobExist });
    return res.status(200).json({
      message: `Exemplaires fusionnés avec la commande existante (total : ${jobExist.panneaux || jobExist.ex} ex).`,
      object: jobExist,
      stock: modelStock,
    });
  }

  return res.status(201).json({
    message: "Commande ajoutée",
    object: newJob,
    stock: modelStock,
    refCrossClientWarning: refCrossClientWarning || null,
    prodBlancCorrected,
  });
}

// Chemin du JPG tel que le client le lit (public/PRINTSA#…/x.jpg).
const cheminPublic = (chemin) => chemin.split("/").slice(2).join("/");

async function processJob(job, req) {
  const regexCredences = /^\d{3}x\d{2}$/i;
  const isCredences = regexCredences.test(job.format_visu);
  const isStock = job?.useStock;
  // Crédence 1 ex complétée par le même visuel : le 2e panneau imprimé alimente le stock. Rien n'est
  // imprimé quand la commande est prise en stock (useStock), donc pas de complément dans ce cas.
  const isComplementStock = !!job?.complementStock && isCredences && !isStock;
  // Crédence dupliquée en nombre impair : le panneau en trop de la dernière plaque part en stock.
  const panneauxEnTrop = isCredences && !isStock && job?.panneaux ? job.ex * 2 - job.panneaux : 0;

  // Avec blanc, l'encre WHITE sortirait magenta sur le JPG et la miniature : rendue sans elle.
  const rendreJpg = (rendu) =>
    usePdfWorker({ ...rendu, tempDir: job.dossierTemporaire, sansBlanc: !!job.prodBlanc });

  let pdfTime = 0;
  let jpgTime = 0;

  // S7 — un job dont le livrable (PDF ou JPG) n'a pas pu être produit ne doit PAS finir dans
  // state.jobs.completed ni être diffusé comme terminé. On accumule ici la première cause
  // d'échec ; en fin de fonction on émet un jobError et on throw (BullMQ retente selon attempts).
  let deliverableError = null;

  // Chaque ligne de ce job porte cmd/client : préfixe [cmd] dans la console, champs filtrables en base.
  const log = logger.child({ cmd: job.cmd, client: job.client });
  const startJob = performance.now();

  log.info(`Début ${job.client} · ${job.visuel} · ${job.format_visu} · ${job.ex} ex`, { ref: job.ref });
  if (isCredences && job.visuPath2) {
    log.info(`2e panneau · ${job.visuel2}`, { ref2: job.ref2 });
  }

  if (job.refDbData && !job.teinteMasse) {
    if (!fs.existsSync(path.resolve(job.visuPath))) {
      log.error(`Annulé : visuel introuvable sur le disque (${job.visuPath})`);
      broadcastWS({ type: "jobError", job, reason: "Visuel introuvable sur le disque" });
      progression.echec(job._id, "Visuel introuvable sur le disque");
      return;
    }
    if (String(job.ref) !== String(job.refDbData.ref)) {
      log.error(`Annulé : incohérence de référence (job ${job.ref} ≠ attendue ${job.refDbData.ref})`);
      broadcastWS({ type: "jobError", job, reason: "Incohérence de référence" });
      progression.echec(job._id, "Incohérence de référence");
      return;
    }
  }

  const { fileName, fileName2, pdfBaseName } = nomsJob(job);

  const sortFolder = req.body.sortFolder;

  try {
    if (!fs.existsSync(job.writePath)) {
      fs.mkdirSync(job.writePath, { recursive: true });
    }
    if (!fs.existsSync(`${state.paths.jpgPath}/${state.paths.sessionPRINTSA}`)) {
      fs.mkdirSync(`${state.paths.jpgPath}/${state.paths.sessionPRINTSA}`, { recursive: true });
    }
    if (sortFolder) {
      const vernisFolder = `${state.paths.jpgPath}/${state.paths.sessionPRINTSA}/${
        checkVernis(fileName) === "_S" ? "Satin" : checkVernis(fileName)
      }`;
      if (!fs.existsSync(vernisFolder)) fs.mkdirSync(vernisFolder, { recursive: true });
    }
  } catch (err) {
    log.error("Création des dossiers de sortie impossible :", err);
    progression.echec(job._id, `Création des dossiers de sortie impossible : ${err.message}`);
    return;
  }

  // Session Tauro : le JPG est préfixé (« S1711A-011 ») pour se trier dans l'ordre d'impression,
  // et son en-tête (nom du fichier) commence donc par la session. Pas passé à castoName. Vide pour les autres jobs.
  const prefixe = prefixeJpg(job);
  const dossierJour = `${state.paths.jpgPath}/${state.paths.sessionPRINTSA}`;
  const jpgName = `${dossierJour}/${prefixe}${fileName}`;
  const jpgName2 = isCredences ? `${dossierJour}/${fileName2}` || "" : "";
  // Chemin du JPG livré, pour le jpgName du job terminé (crédence : nom amalgamé).
  let jpgLivre = `${jpgName}.jpg`;
  // Dépôt exclusif refusé (PDF déjà dans le hot folder) : pas de nouvelle tentative BullMQ.
  let depotIrrecuperable = null;

  if (!job.teinteMasse && !isStock) {
    // job.writePath est le hot folder du RIP Tauro : il consomme le PDF dès son arrivée. Le PDF est
    // donc produit et vérifié dans un dossier local, le JPG en est tiré, et le PDF n'est déposé
    // dans le hot folder qu'en dernier, une fois tout le livrable validé — sinon la vérification
    // échouait (ENOENT) et chaque retry BullMQ renvoyait le PDF à l'impression.
    let stagingDir = null;
    let stagedPdfPath = null;
    let cutSurMesure = null;
    let zoneSurMesure = null;

    try {
      progression.etape(job._id, "pdf");
      stagingDir = await createStagingDir(job.dossierTemporaire);
      stagedPdfPath = path.join(stagingDir, pdfBaseName);
      const startPdf = performance.now();
      if (job.smNom) {
        const impose = await imposerPanneau({
          chemin: job.visuPath,
          nomFichier: path.parse(job.visuPath).name,
          page: job.smPage,
          plaque: plaqueMm(job.format_Plaque),
          hauteurAttendue: hauteurGabarit(job.format_visu),
          sortie: stagedPdfPath,
          libelle: fileName,
          nom: job.smNom,
        });
        if (impose.nom !== job.smNom) throw new Error(`Panneau ${impose.nom} différent du job ${job.smNom}`);
        cutSurMesure = impose.cut;
        zoneSurMesure = impose.zone;
        pdfTime = performance.now() - startPdf;
      } else if (isCredences) {
        const visuals = [{ file: job.visuPath, name: fileName }];
        if (job.visuPath2) {
          visuals.push({ file: job.visuPath2, name: fileName2 });
        }
        await amalgameCredences({ visuals, plaque: job.format_Plaque, bandes: !!job.bandes }, stagedPdfPath);
        const endPdf = performance.now();
        pdfTime = endPdf - startPdf;
      } else {
        await modifyPdf(job.visuPath, stagingDir, fileName, job.format_Plaque, job.reg, !!job.bandes);
        const endPdf = performance.now();
        pdfTime = endPdf - startPdf;
      }
    } catch (error) {
      log.error("Génération du PDF échouée :", error);
      deliverableError = deliverableError || `Échec de génération du PDF : ${error.message || error}`;
    }

    if (stagedPdfPath) {
      try {
        if (!fs.existsSync(stagedPdfPath) || fs.statSync(stagedPdfPath).size === 0) {
          log.error(`PDF manquant ou vide : ${stagedPdfPath}`);
          deliverableError = deliverableError || "PDF de sortie manquant ou vide";
        } else {
          log.info(`PDF OK (${formatSize(fs.statSync(stagedPdfPath).size)})`);
        }
      } catch (err) {
        log.error("Vérification du PDF impossible :", err);
        deliverableError = deliverableError || `Vérification du PDF impossible : ${err.message}`;
      }
    }

    const outJpgPath =
      isCredences && job.visuPath2
        ? path.join(
            `${dossierJour}/${prefixe}${castoName(fileName.split("/").pop())} + ${castoName(jpgName2.split("/").pop())}.jpg`,
          )
        : `${jpgName}.jpg`;
    // path.join a mis des antislashs sous Windows : seul le nom du fichier crédence est repris.
    jpgLivre = isCredences && job.visuPath2 ? `${dossierJour}/${path.basename(outJpgPath)}` : outJpgPath;

    // Après un échec, l'étape en cause reste celle affichée.
    if (!deliverableError) progression.etape(job._id, "jpg");
    const jpgDejaPresent = fs.existsSync(outJpgPath) && fs.statSync(outJpgPath).size > 0;

    if (jpgDejaPresent) {
      log.info("JPG déjà présent, génération ignorée");
    } else {
      try {
        const startJpg = performance.now();
        if (job.smNom) {
          // Jamais l'aperçu catalogue : il montrerait le décor pleine largeur, pas le panneau coupé.
          // La plaque est en paysage, haut du panneau à gauche : un quart de tour le remet debout.
          await rendreJpg({ pdf: stagedPdfPath, jpg: outJpgPath, rotate: 90 });
        } else if (job.expoBase) {
          // Expo : l'aperçu catalogue n'a pas le logo. Rendu depuis le PDF de la créa, debout comme
          // les aperçus, puis copié tel quel (avant la mise en page) pour la miniature des étiquettes.
          await rendreJpg({ pdf: job.visuPath, jpg: outJpgPath });
          const apercu = cheminApercuSurMesure(dossierJour, job.expoBase);
          await fs.promises.mkdir(path.dirname(apercu), { recursive: true });
          await fs.promises.copyFile(outJpgPath, apercu);
        } else if (job.ref) {
          if (isCredences && job.visuPath2) {
            // Rendu depuis le PDF amalgamé plutôt que depuis les aperçus des panneaux : certains
            // aperçus sont mal nommés (ex. "MARBRE BLANC CARRÉ 3664714023259" pour le marbre uni).
            // Le PDF de plaque est en paysage (/Rotate 90) ; le JPG crédence reste en portrait, dans
            // le même sens que les aperçus.
            await rendreJpg({ pdf: stagedPdfPath, jpg: outJpgPath, rotate: -90 });
          } else {
            const previewFound = await getPreview(job.ref, jpgName, isStock, job.visuel);
            if (!previewFound) {
              log.warn(`Aucun aperçu pour la ref ${job.ref}, JPG rendu depuis le PDF`);
              await rendreJpg({ pdf: stagedPdfPath, jpg: outJpgPath });
            }
          }
        } else {
          const visuelNoExt = job.visuel?.replace(/\.[^.]+$/, "") || "";
          const previewFound = visuelNoExt ? await getPreview(visuelNoExt, jpgName, isStock) : false;
          if (!previewFound) {
            await rendreJpg({ pdf: stagedPdfPath, jpg: outJpgPath });
          }
        }
        const endJpg = performance.now();
        jpgTime = endJpg - startJpg;
      } catch (error) {
        log.error("Génération du JPG échouée :", error);
      }

      // Uniquement sur un JPG fraîchement généré : un JPG déjà présent a déjà reçu sa mise en page.
      await applyJpgPage(outJpgPath, job.cmd);
    }

    try {
      if (!fs.existsSync(outJpgPath) || fs.statSync(outJpgPath).size === 0) {
        log.error(`JPG manquant ou vide : ${outJpgPath}`);
        deliverableError = deliverableError || "JPG de sortie manquant ou vide";
      } else {
        log.info(`JPG OK (${formatSize(fs.statSync(outJpgPath).size)})`);
        progression.jpg(job._id, cheminPublic(jpgLivre));
      }
    } catch (err) {
      log.error("Vérification du JPG impossible :", err);
      deliverableError = deliverableError || `Vérification du JPG impossible : ${err.message}`;
    }

    // Miniature des étiquettes. Sans elle, l'étiquette sort sans image, jamais avec celle du catalogue.
    if (!deliverableError && zoneSurMesure) {
      try {
        const apercu = cheminApercuSurMesure(`${state.paths.jpgPath}/${state.paths.sessionPRINTSA}`, job.smBase);
        await fs.promises.mkdir(path.dirname(apercu), { recursive: true });
        await rendreJpg({ pdf: stagedPdfPath, jpg: apercu, rotate: 90, zone: zoneSurMesure });
      } catch (err) {
        log.warn(`Miniature d'étiquette non générée : ${err.message}`);
      }
    }

    if (!deliverableError) progression.etape(job._id, "depot");
    // Le .cut part avant le PDF : le RIP consomme le PDF à l'arrivée, la table doit déjà avoir sa découpe.
    if (!deliverableError && cutSurMesure) {
      try {
        const dossierCut = state.paths.sortieDecoupeSM;
        // Le dossier configuré n'est jamais créé : absent, il signale un partage réseau coupé.
        if (dossierCut !== state.paths.decoupeSM) await fs.promises.mkdir(dossierCut, { recursive: true });
        const cheminCut = path.join(dossierCut, nomFichierCut(job.smNom));
        await fs.promises.writeFile(cheminCut, cutSurMesure);
        log.info(`Découpe écrite : ${cheminCut}`);
      } catch (err) {
        log.error("Écriture du .cut impossible :", err);
        deliverableError = `Écriture du .cut impossible : ${err.message}`;
      }
    }

    if (!deliverableError) {
      try {
        // Session Tauro avec dossier d'attente : le PDF part dans l'attente, la file de dépôt
        // l'enverra dans l'ordre d'impression (Asanti numérote les jobs dans leur ordre d'arrivée).
        const file = fileDepot.courante();
        if (job.nomTauro && job.dossierAttente && file?.attend(job._id)) {
          const chemin = await copierEnAttente(job, { stagedPdfPath, dossier: job.dossierAttente, log });
          // Job repris après son dépôt (bloqué puis relancé par BullMQ) : sa copie ne repartira pas,
          // elle resterait dans l'attente. Un PDF bloqué n'est jamais touché (même chemin, à déposer).
          if (!file.pret(job._id, chemin) && file.etat(job._id) === "depose") {
            await fs.promises.unlink(chemin).catch(() => {});
            await fs.promises.unlink(fileDepot.ficheDe(chemin)).catch(() => {});
            log.info("PDF déjà déposé par la file, copie d'attente retirée");
          }
        } else {
          await deposerPdf(job, { stagedPdfPath, pdfBaseName, log });
        }
      } catch (err) {
        log.error("Dépôt du PDF dans le hot folder impossible :", err);
        if (err instanceof UnrecoverableError) depotIrrecuperable = err;
        else deliverableError = `Dépôt du PDF dans le hot folder impossible : ${err.message}`;
      }
    }
    await removeStagingDir(stagingDir);
    if (depotIrrecuperable) {
      broadcastWS({ type: "jobError", job, reason: depotIrrecuperable.message });
      throw depotIrrecuperable;
    }
  } else {
    try {
      progression.etape(job._id, "jpg");
      await generateImages(job, state.paths.previewDeco, `${jpgName}.jpg`, isStock);
      await applyJpgPage(`${jpgName}.jpg`, job.cmd);
      progression.jpg(job._id, cheminPublic(jpgLivre));
      if (job.teinteMasse) await inscrireSansPdf(job, { log });
    } catch (error) {
      log.error("Génération de l'image échouée :", error);
      deliverableError = deliverableError || `Échec de génération de l'image : ${error.message || error}`;
    }
  }

  const matchName1 = isCredences ? job.visuel.match(/ \d{3}x\d{2}/i) : job.visuel.match(/ \d{2,3}x\d{2,3}/i);

  let matchRef1;
  if (isCredences) {
    matchRef1 = job.client === "CASTO" ? job.visuel.match(/\d{13}/) : job.ref ? { 0: String(job.ref) } : null;
  } else {
    matchRef1 = job.visuel.match(/[A-Z]+\d*-\d+/i) || job.ref;
  }

  const deco = job.smNom
    ? job.ref
    : matchName1 && job.visuel.includes(matchName1[0])
      ? job.client === "CASTO"
        ? job.visuel
            .split(matchName1[0])[1]
            ?.replace(/cm/gi, "")
            ?.replace(/\.pdf$/i, "")
            ?.replace(matchRef1 ? matchRef1[0] : "", "")
            ?.replace(" MAT", "")
            .trim()
        : job.visuel.split(matchName1[0])[0].trim()
      : job.visuel;

  const matchName2 = isCredences && job.visuel2 ? job.visuel2.match(/ \d{3}x\d{2}/i) : null;

  const matchRef2 = job.visuel2
    ? isCredences
      ? job.client === "CASTO"
        ? job.visuel2.match(/\d{13}/)
        : job.ref2
          ? { 0: String(job.ref2) }
          : null
      : job.visuel2.match(/[A-Z]+\d*-\d+/i)
    : null;

  const deco2 =
    matchName2 && job.visuel2.includes(matchName2[0])
      ? job.client === "CASTO"
        ? job.visuel2
            .split(matchName2[0])[1]
            ?.replace(/cm/gi, "")
            ?.replace(/\.pdf$/i, "")
            ?.replace(matchRef2 ? matchRef2[0] : "", "")
            ?.replace(" MAT", "")
            .trim()
        : job.visuel2.split(matchName2[0])[0].trim()
      : job.visuel2;

  const saveDeco = async ({ cmd, visuel, formatVisu, ref, temps, explicitPrix, expectSiblingSameCmd = false, sousDossier }) => {
    const safeRef = ref && String(ref) !== "0" ? ref : null;
    const resolvedFormat = formatVisu?.split("_").pop().replace("/", "");
    let dateLivraisonSouhaitee;
    let prixTotal;
    // Le frontend calcule déjà le prix exact du sous-dossier (sumEntetePrix sur le sous-dossier
    // précis, ex "164668/02") au moment où l'utilisateur sélectionne le visuel via la recherche de
    // dossier — aucune ambiguïté possible à ce stade puisqu'on n'est pas encore redescendu au
    // numéro de commande racine. Quand ce prix est transmis, on l'utilise tel quel et on évite le
    // matching approximatif de getPrixVisuel (par nom/format/orientation), qui reste nécessaire
    // uniquement pour le flux de saisie manuelle (pas de recherche de dossier, donc pas de prix
    // précalculé disponible).
    let prix = explicitPrix != null ? Number(explicitPrix) : undefined;
    let commandeInfo;
    let formatPlaqueGamesys;
    if (cmd) {
      try {
        ({ dateLivraisonSouhaitee } = await dossierService.getDossierLivraisonDates(cmd));
      } catch (err) {
        log.warn(`Gamesys : date de livraison non récupérée pour ${cmd} : ${err.message}`);
      }
      try {
        // prixTotal vient de commandeInfo (fetchDossierCommandeInfo interroge aussi endv_px_total
        // désormais — fusionné avec l'ancien fetchDossierPrixTotal, même table/WHERE) plutôt que
        // d'un aller-retour ODBC + connexion dédiée séparés.
        commandeInfo = await dossierService.getDossierCommandeInfo(cmd);
        prixTotal = commandeInfo?.prixTotal ?? null;
      } catch (err) {
        log.warn(`Gamesys : infos commande / prix total non récupérés pour ${cmd} : ${err.message}`);
      }
      try {
        formatPlaqueGamesys = await dossierService.getDossierFormatPlaque(cmd);
      } catch (err) {
        log.warn(`Gamesys : format plaque non récupéré pour ${cmd} : ${err.message}`);
      }
      if (prix === undefined) {
        try {
          // soleDoc vérifié directement plutôt que deviné sur la forme du format (un format
          // "255x60"-shaped ne veut pas dire que CE numCmd a réellement 2 documents Deco — cas réel
          // constaté commande 167637/CASTO/terrazzo gris, format crédence-shaped mais un seul
          // document) : on ne cherche le fallback "un seul visuel Gamesys" que si aucun autre
          // document Deco n'existe déjà pour ce numCmd ET qu'aucun 2e panneau de CE job ne va être
          // sauvegardé sous le même numCmd (crédence amalgamée avec cmd2 === cmd, cf.
          // expectSiblingSameCmd plus bas). Les stubs gamesysStub (créés proactivement, sans visuel)
          // sont exclus du compte : ce ne sont pas des documents visuel concurrents.
          let soleDoc = !expectSiblingSameCmd;
          if (soleDoc && cmd) {
            const existingSiblings = await modelDeco.countDocuments({ numCmd: cmd, gamesysStub: { $ne: true } });
            soleDoc = existingSiblings === 0;
          }
          prix = await getPrixVisuel({
            cmd,
            ref: safeRef,
            deco: visuel,
            format: resolvedFormat,
            soleDoc,
            orientation: job.orientation || undefined,
          });
        } catch (err) {
          log.warn(`Gamesys : prix du visuel non récupéré pour ${cmd} : ${err.message}`);
        }
      }
    }
    const data = {
      date: job.date,
      dateLivraisonSouhaitee: dateLivraisonSouhaitee || undefined,
      prixTotal: prixTotal != null ? prixTotal : undefined,
      prix: prix != null ? prix : undefined,
      client: job.client,
      numCmd: cmd || 0,
      sousDossier: sousDossier || undefined,
      mag: job.ville,
      dibond: job.format_Plaque,
      deco: visuel,
      ref: safeRef,
      format: resolvedFormat,
      // Sur-mesure : vernis du panneau, la ref hors catalogue n'en donne pas (sinon finition vide).
      finition: job.smNom ? finitionDuVernis(job.smVernis) : undefined,
      ex: parseInt(job.panneaux || job.ex),
      temps,
      perte: job.perte ? parseFloat(job.perte) : 0,
      status: safeRef ? "A imprimer" : "ref_invalide",
      app_version: `v${state.appVersion}`,
      app_commit: state.app.commit || undefined,
      ip: req.ip.split(":").pop() === "1" || req.hostname === "localhost" ? os.hostname() : req.ip.split(":").pop(),
      comment: (job.expo ? commentaireExpo : (c) => c)(
        buildCoteClientComment(
          job.printFormat,
          isStock
            ? `Pris en stock le ${new Date().toLocaleString()}`
            : isComplementStock
              ? `+${parseInt(job.ex) || 1} panneau(x) mis en stock le ${new Date().toLocaleString()}`
              : panneauxEnTrop > 0
                ? `+${panneauxEnTrop} panneau(x) mis en stock le ${new Date().toLocaleString()}`
                : "",
          job.smNom ? "Cote PDF" : undefined,
        ),
      ),
      prodBlanc: !!job.prodBlanc,
      surMesure: !!job.surMesure,
      surMesureKind: job.surMesureKind || undefined,
      orientation: job.orientation || undefined,
      dateCommande: commandeInfo?.dateCommande ?? undefined,
      codeClient: commandeInfo?.codeClient ?? undefined,
      refClient: commandeInfo?.refClient ?? undefined,
      nombreProfil: commandeInfo?.nombreProfil ?? undefined,
      nombreKitPose: commandeInfo?.nombreKitPose ?? undefined,
      formatPlaqueGamesys: formatPlaqueGamesys ?? undefined,
    };
    // Retenter ne crée pas de doublon si la 1re écriture a abouti sans réponse : le stub déjà
    // réclamé est alors repris par reprendreDecoNonLancee (même numCmd/ref/sousDossier) — sauf
    // ref absente, où un doublon reste possible dans ce cas rare.
    const enregistre = await withMongoRetry(() => claimStubOrCreate(modelDeco, cmd || 0, data), {
      label: `Sauvegarde Deco job ${job.cmd}`,
    });
    if (job.smNom && Number.isInteger(job.smPage)) {
      await withMongoRetry(() => compterPanneauSurMesure(modelDeco, enregistre?._id, job.smPage, data.ex), {
        label: `Comptage sur-mesure job ${job.cmd}`,
      });
    }
  };

  // S7 — livrable vérifié AVANT toute écriture en base : si BullMQ retente le job, le stub
  // Gamesys a déjà été réclamé à la 1ère tentative et claimStubOrCreate créerait un doublon.
  if (deliverableError) {
    log.error(`Échec : ${deliverableError}`);
    broadcastWS({ type: "jobError", job, reason: deliverableError });
    throw new Error(`Job ${job.cmd} : ${deliverableError}`);
  }

  progression.etape(job._id, "base");
  try {
    const totalTime = parseFloat((((jpgTime ?? 0) + (pdfTime ?? 0)) / 1000).toFixed(2)) || 0;
    // Calculé avant le 1er saveDeco pour savoir si un 2e panneau (crédence amalgamée) va être
    // sauvegardé sous le MÊME numCmd juste après — auquel cas le 1er appel ne doit pas se fier au
    // fallback "un seul visuel Gamesys" de getPrixVisuel (2 documents Deco vont bien partager ce
    // numCmd, même si aucun n'existe encore en base au moment de ce 1er appel).
    const isDuplicated = job.visuel === job.visuel2;
    const secondPanelSharesCmd = isCredences && job.cmd2 && job.visuel2 && !isDuplicated && job.cmd2 === job.cmd;

    await saveDeco({
      cmd: job.cmd || 0,
      visuel: deco,
      formatVisu: job.format_visu,
      ref: job.ref,
      temps: totalTime,
      explicitPrix: job.prix,
      expectSiblingSameCmd: secondPanelSharesCmd,
      sousDossier: job.sousDossier,
    });

    if (isCredences && job.cmd2 && job.visuel2 && !isDuplicated) {
      await saveDeco({
        cmd: job.cmd2 || 0,
        visuel: deco2,
        formatVisu: job.format2_visu || job.format_visu,
        ref: job.ref2,
        explicitPrix: job.prix2,
        sousDossier: job.sousDossier2,
        temps: totalTime,
      });
    }
  } catch (error) {
    log.error("Historique Deco non enregistré :", error);
    // Le PDF/JPG peut être bon mais l'historique Mongo absent — on ne fait pas échouer le job
    // (le livrable existe), mais on le signale explicitement au lieu d'un échec silencieux.
    broadcastWS({ type: "jobWarning", job, reason: `Historique non enregistré : ${error.message}` });
  }

  try {
    await saveProfilsKits(job);
  } catch (err) {
    log.warn(`Profils/kits non enregistrés : ${err.message}`);
  }

  if (isStock) {
    try {
      // job.ex correspond ici exactement à la quantité prise en stock : en cas de couverture
      // partielle, applyStockToJob() (editJob) a scindé la commande et ce job ne porte que
      // la portion "stock" — le solde à produire est un job séparé avec useStock=false.
      const stockQtyUsed = parseInt(job.panneaux || job.ex) || 1;
      await Stocks.findOneAndUpdate({ ref: job.ref }, { $inc: { ex: -stockQtyUsed } }, { new: true });
      log.info(`Stock : -${stockQtyUsed} ex`, { ref: job.ref });
    } catch (error) {
      log.error(`Stock non déduit (ref ${job.ref}) :`, error);
    }
  }

  if ((isComplementStock || panneauxEnTrop > 0) && job.ref && String(job.ref) !== "0") {
    try {
      // Complément : 1 panneau en stock par plaque imprimée (job.ex plaques).
      const stockQtyAdded = isComplementStock ? parseInt(job.ex) || 1 : panneauxEnTrop;
      const finition = /brillant/i.test(job.visuel) ? "BRILLANT" : /mat/i.test(job.visuel) ? "MAT" : "";
      await Stocks.findOneAndUpdate(
        { ref: String(job.ref) },
        {
          $inc: { ex: stockQtyAdded },
          $setOnInsert: { visuel: job.visuel, format: job.format_visu, finition },
        },
        { new: true, upsert: true },
      );
      log.info(`Stock : +${stockQtyAdded} ex (complément crédence)`, { ref: job.ref });
    } catch (error) {
      log.error(`Stock non alimenté (ref ${job.ref}) :`, error);
      broadcastWS({ type: "jobWarning", job, reason: `Stock non mis à jour : ${error.message}` });
    }
  } else if (isComplementStock || panneauxEnTrop > 0) {
    log.warn(`Complément stock ignoré : pas de référence valide (${job.visuel})`);
  }

  if (job.cut && !job.smNom) {
    const pathCutFiles = `./server/public/${state.paths.sessionPRINTSA}/Cut/`;
    if (!fs.existsSync(pathCutFiles)) {
      fs.mkdirSync(pathCutFiles, { recursive: true });
    }
    const fTauro = job.format_Plaque.split("_").pop();
    const fVisu = job.format_visu.split("_").pop();
    const wPlate = parseFloat(fTauro.toLowerCase().split("x")[0]);
    const hPlate = parseFloat(fTauro.toLowerCase().split("x")[1]);
    const width = parseFloat(fVisu.toLowerCase().split("x")[0]);
    const height = parseFloat(fVisu.toLowerCase().split("x")[1]);

    if (job.client === "LM" || job.client === "ECOM") {
      try {
        createDec(wPlate, hPlate, width, height, pathCutFiles);
        generateCutFile(hPlate * 10, wPlate * 10, height * 10, width * 10, 6, pathCutFiles);
      } catch (error) {
        log.error("Fichier de coupe non généré :", error);
      }
    }
  }

  log.info(`Terminé en ${formatDureeMs(performance.now() - startJob)}`);
  progression.fait(job._id);
  // Un job relancé par BullMQ (stalled/retry) ne doit pas être compté deux fois : generateStickers
  // cumule les `ex` par cmd, un doublon transformait 1/2 en 1/4.
  if (state.jobs.completed.some((completedJob) => completedJob._id === job._id)) {
    log.warn("Job déjà terminé dans ce traitement, non recompté");
    return;
  }
  // Même forme que createJob (public/PRINTSA#…/x.jpg) : le JPG préfixé reste affichable.
  if (prefixe) job.jpgName = cheminPublic(jpgLivre);
  state.jobs.completed.push(job);
  broadcastCompletedJob(job);
}

async function runJobs(req, res) {
  saveFormatsTauroIfNeeded(req.body.formatTauro);

  const status = req.body.run;
  if (!status) {
    return res.status(400).json({ error: "Jobs not run" });
  }

  // Lancement Tauro : plan recalculé et vérifié contre l'aperçu, étiquettes dans l'ordre d'impression.
  if (req.body.tauro) {
    return lancerTauro(req, res, {
      state,
      queueControl,
      calculerPlan,
      controlerEspaceDisque,
      basculerSortieSecours,
      getConcurrency,
      generateStickersForJobs,
      broadcastWS,
      progression,
      logger,
      tmpdir: os.tmpdir,
    });
  }

  // Verrou pris avant tout await, libéré dans le finally quel que soit le chemin de sortie.
  if (!queueControl.reserver()) {
    return res.status(409).json({ error: "Un traitement est déjà en cours" });
  }

  // Faux tant que rien n'est lancé : un refus ne touche pas à la progression du lancement précédent.
  let lance = false;
  let erreur;

  try {
    // `ids` optionnel : ne traiter qu'une sélection (dans l'ordre de la liste) ; absent = toute la file.
    const jobsToRun = queueControl.selectJobs(state.jobs.jobs, req.body.ids);

    if (jobsToRun.length === 0) {
      return res.status(400).json({ error: "Aucun job à traiter" });
    }

    let refusDisque = controlerEspaceDisque(jobsToRun, os.tmpdir(), getConcurrency());
    if (refusDisque && process.env.NODE_ENV === "development" && state.paths.sortieDevSecours) {
      logger.warn(`${refusDisque.error} Sortie déplacée sur ${state.paths.sortieDevSecours}.`);
      const dossierTemporaire = basculerSortieSecours(jobsToRun, state.paths.sortieDevSecours);
      refusDisque = controlerEspaceDisque(jobsToRun, dossierTemporaire, getConcurrency());
    }
    if (refusDisque) {
      logger.warn(`File non lancée : ${refusDisque.error}`);
      return res.status(507).json(refusDisque);
    }

    state.jobs.completed = [];
    const startTime = performance.now();
    lance = true;
    progression.demarrer(jobsToRun, { concurrence: getConcurrency });
    broadcastWS({ type: "start", startTime });

    const { failed, cancelled } = await queueControl.enqueueRun(
      jobsToRun,
      { sortFolder: req.body.sortFolder, ip: req.ip },
      { dejaReserve: true },
    );

    const traitees = state.jobs.completed.map(({ cmd, cmd2 }) => (cmd2 > 0 ? `${cmd}+${cmd2}` : cmd));
    const duree = formatDureeMs(performance.now() - startTime);
    logger.info(
      `Traitement terminé en ${duree} : ${jobsToRun.length} job(s), ${failed} en échec, ${cancelled} annulé(s)${
        traitees.length ? ` · ${traitees.join(", ")}` : ""
      }`,
    );

    state.jobs.jobs = state.jobs.jobs.filter(
      (job) => !state.jobs.completed.some((completedJob) => completedJob._id === job._id),
    );

    progression.etiquettes();
    try {
      await generateStickersForJobs(trierPourEtiquettes(state.jobs.completed, jobsToRun));
    } catch (error) {
      logger.error("Génération des étiquettes échouée :", error);
      progression.avertir("Étiquettes non générées");
    }

    progression.finir();
    broadcastWS({ type: "end", endTime: performance.now() });

    res.status(200).json({ message: "Jobs completed successfully" });
  } catch (error) {
    logger.error("Traitement des jobs échoué :", error);
    erreur = error.message;
    res.status(500).json({ error: "Internal server error" });
  } finally {
    if (lance) progression.finir({ erreur });
    queueControl.liberer();
  }
}

function deleteJob(req, res) {
  const jobId = req.body._id;

  if (!jobId) {
    return res.status(400).json({ error: "No job ID provided" });
  }

  const jobIndex = state.jobs.jobs.findIndex((job) => job._id === jobId);

  if (jobIndex === -1) {
    return res.status(404).json({ error: "Job not found" });
  }

  state.jobs.jobs.splice(jobIndex, 1);
  broadcastWS(state.jobs);

  return res.sendStatus(200);
}

// Réordonne la file d'attente ; pendant un traitement, l'ordre est répercuté sur les priorités
// BullMQ des jobs pas encore démarrés, sauf en lancement Tauro (ordre d'impression figé par les noms).
async function reorderJobs(req, res) {
  const { ids } = req.body;
  if (!Array.isArray(ids)) {
    return res.status(400).json({ error: "Liste d'ids requise" });
  }

  state.jobs.jobs = queueControl.reorderByIds(state.jobs.jobs, ids);
  const reprioritized = queueControl.estLancementTauro() ? 0 : await queueControl.applyPriorities(state.jobs.jobs);
  broadcastWS({ type: "update" });

  return res.status(200).json({ reprioritized });
}

async function getQueueStatus(req, res) {
  res.json(await queueControl.getStatus());
}

async function pauseQueue(req, res) {
  try {
    await queueControl.pause();
    queueControl.broadcastQueueStatus();
    res.json(await queueControl.getStatus());
  } catch (error) {
    logger.error(`Pause de la queue impossible : ${error.message}`);
    res.status(500).json({ error: "Impossible de mettre la file en pause" });
  }
}

async function resumeQueue(req, res) {
  try {
    await queueControl.resume();
    queueControl.broadcastQueueStatus();
    res.json(await queueControl.getStatus());
  } catch (error) {
    logger.error(`Reprise de la queue impossible : ${error.message}`);
    res.status(500).json({ error: "Impossible de reprendre la file" });
  }
}

async function cancelQueue(req, res) {
  if (!queueControl.isRunning()) {
    return res.status(409).json({ error: "Aucun traitement en cours" });
  }
  try {
    const removed = await queueControl.cancelPending();
    queueControl.broadcastQueueStatus();
    res.json({ removed });
  } catch (error) {
    logger.error(`Annulation impossible : ${error.message}`);
    res.status(500).json({ error: "Impossible d'annuler le traitement" });
  }
}

function setQueueConcurrency(req, res) {
  try {
    const concurrency = setConcurrency(req.body.concurrency);
    saveJobsConcurrency(concurrency);
    queueControl.broadcastQueueStatus();
    res.json({ concurrency });
  } catch (error) {
    if (error instanceof RangeError) {
      return res.status(400).json({ error: error.message });
    }
    logger.error(`Réglage de la concurrence impossible : ${error.message}`);
    res.status(500).json({ error: "Impossible d'enregistrer la concurrence" });
  }
}

function deleteCompletedJobs(req, res) {
  const clearJobs = req.body.clear;

  if (!clearJobs) {
    return res.status(400).json({ error: "No jobs " });
  }

  state.jobs.completed = [];
  return res.sendStatus(200);
}

async function generateStickersOnly(req, res) {
  // Verrou pris avant tout await : un lancement pendant les étiquettes est refusé.
  if (!queueControl.reserver()) {
    return res.status(409).json({ error: "Un traitement est déjà en cours" });
  }
  let lance = false;
  let erreur;

  try {
    if (!state.paths.sessionPRINTSA) {
      return res.status(400).json({ error: "sessionPRINTSA est manquant" });
    }

    state.jobs.completed = [];
    const jobsToRun = queueControl.selectJobs(state.jobs.jobs, req.body?.ids);

    const startTime = performance.now();
    lance = true;
    progression.demarrer(jobsToRun, { concurrence: getConcurrency, etiquettesSeules: true });
    broadcastWS({ type: "start", startTime });

    await generateStickersForJobs(jobsToRun);

    state.jobs.completed.push(...jobsToRun);
    broadcastCompletedJob(jobsToRun);

    state.jobs.jobs = state.jobs.jobs.filter((job) => !jobsToRun.some((j) => j._id === job._id));

    progression.finir();
    broadcastWS({ type: "end", endTime: performance.now() });

    res.status(200).json({ message: "Étiquettes générées avec succès !" });
  } catch (error) {
    logger.error("Génération des étiquettes échouée :", error);
    erreur = "Étiquettes non générées";
    res.status(500).json({ error: "Erreur lors de la génération des étiquettes" });
  } finally {
    if (lance) progression.finir({ erreur });
    queueControl.liberer();
  }
}

async function generateStickersForJobs(jobs) {
  const baseFolder = path.join(state.paths.serverRoot, `./public/${state.paths.sessionPRINTSA}`);
  const tempFolder = path.join(baseFolder, "_tmp");
  const etiquettesFolder = path.join(baseFolder, "Etiquettes");

  await fs.promises.mkdir(tempFolder, { recursive: true });
  await fs.promises.mkdir(etiquettesFolder, { recursive: true });

  await generateStickers(jobs, tempFolder, true);

  const pdfPath = path.join(etiquettesFolder, `${state.paths.sessionPRINTSA}.pdf`);
  // Lancement Tauro : jobs déjà triés dans l'ordre d'impression (trierPourEtiquettes) ; les pages suivent
  // cet ordre. Lancement classique : tri habituel par n° de commande, inchangé.
  const lancementTauro = jobs.some((job) => job.ordreTauro || job.horsSession);
  const ordreCommandes = lancementTauro
    ? jobs.flatMap((job) => [job.cmd, job.cmd2].filter((c) => c && Number(c) !== 0).map(String))
    : [];
  await createStickersPage(tempFolder, pdfPath, "A4", ordreCommandes);

  const files = await fs.promises.readdir(tempFolder);
  await Promise.all(
    files.map((file) => fs.promises.rename(path.join(tempFolder, file), path.join(etiquettesFolder, file))),
  );

  await fs.promises.rm(tempFolder, { recursive: true, force: true });
}

async function saveProfilsKitsFromCmd(req, res) {
  const { numCmd, client, pkOnly, ville } = req.body;
  if (!numCmd || !client) {
    return res.status(400).json({ error: "numCmd et client sont requis." });
  }
  try {
    const articles = await saveProfilsKits({ cmd: String(numCmd), client, isPkOnly: !!pkOnly, ville: ville || "" });
    if (articles === null) {
      return res.json({ message: "Déjà enregistré en base.", alreadyExists: true });
    }
    res.json({ message: "Profils/kits enregistrés.", articles: articles || [] });
  } catch (err) {
    logger.warn(`saveProfilsKitsFromCmd échoué pour cmd=${numCmd} : ${err.message}`);
    res.status(500).json({ error: err.message || "Erreur lors de l'enregistrement." });
  }
}

const SUGGESTION_FIELDS = { ville: "mag", ref: "ref", visuel: "deco", format: "format", client: "client" };

async function getSuggestions(req, res) {
  const { field, q } = req.query;
  const mongoField = SUGGESTION_FIELDS[field];
  if (!mongoField) return res.status(400).json({ error: "Champ invalide" });
  try {
    const recherche = regexLitterale(q);
    const filter = recherche ? { [mongoField]: recherche } : {};
    const values = await modelDeco.distinct(mongoField, filter);
    res.json(values.filter(Boolean).sort().slice(0, 20));
  } catch (error) {
    logger.error("Erreur getSuggestions:", error);
    res.status(500).json({ error: "Erreur lors de la récupération des suggestions" });
  }
}

async function lookupVisuel(req, res) {
  const deco = regexLitterale(req.query.visuel);
  if (!deco) return res.status(400).json({ error: "visuel requis" });
  try {
    const filter = { deco };
    const format = regexLitterale(req.query.format);
    if (format) filter.format = format;
    const entry = await modelDeco.findOne(filter).sort({ createdAt: -1 });
    if (!entry) return res.json({});
    res.json({
      ref: entry.ref || "",
      ville: entry.mag || "",
      format: entry.format || "",
      client: entry.client || "",
    });
  } catch (error) {
    logger.error("Erreur lookupVisuel:", error);
    res.status(500).json({ error: "Erreur lookup" });
  }
}

async function getRefVisuels(req, res) {
  const { client } = req.query;
  const q = texte(req.query.q);
  if (!q || q.length < 2) return res.json([]);
  try {
    const filter = { model: regexLitterale(q) };
    const targets = client && refModels[client] ? [refModels[client]] : Object.values(refModels);
    const sets = await Promise.all(targets.map((m) => m.distinct("model", filter)));
    const visuels = [...new Set(sets.flat().filter(Boolean))].sort().slice(0, 20);
    res.json(visuels);
  } catch (error) {
    logger.error("Erreur getRefVisuels:", error);
    res.status(500).json({ error: "Erreur lookup visuels" });
  }
}

async function getRefFormats(req, res) {
  try {
    const models = Object.values(refModels);
    const sets = await Promise.all(models.map((m) => m.distinct("format")));
    const clean = /^\d+x\d+$/i;
    const formats = [...new Set(
      sets.flat()
        .map((f) => (f != null ? String(f).trim().toLowerCase() : ""))
        .filter((f) => clean.test(f)),
    )].sort((a, b) => {
      const [aw, ah] = a.split("x").map(Number);
      const [bw, bh] = b.split("x").map(Number);
      return aw - bw || ah - bh;
    });
    res.json(formats);
  } catch (error) {
    logger.error("Erreur getRefFormats:", error);
    res.status(500).json({ error: "Erreur récupération formats" });
  }
}

async function previewStickerQuick(req, res) {
  const { client, numCmd, ville, ref, visuel, format_visu, isStock } = req.body;
  if (!client) return res.status(400).json({ error: "client est requis" });
  if (!isStock && !numCmd) return res.status(400).json({ error: "numCmd est requis" });

  const syntheticJob = {
    cmd: Number(numCmd) || 0,
    ex: 1,
    client,
    ville: (ville || "").toUpperCase(),
    ref: ref || "",
    visuel: visuel || "",
    format_visu: format_visu || "",
    visuelIndex: 1,
    showStock: Boolean(isStock),
    visuPath2: null,
    visuel2: null,
    format2_visu: null,
    commandId: numCmd ? String(numCmd) : "STOCK",
    // Modèle en cours d'édition dans l'onglet Sticker ; absent → modèle par défaut de l'enseigne.
    etiquetteElements: Array.isArray(req.body.elements) ? req.body.elements : undefined,
  };
  // Aperçu choisi à la main ou fichier importé dans l'onglet Sticker (cette étiquette seulement)
  try {
    syntheticJob.miniatureForcee = lireMiniatureForcee(req.body) || undefined;
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }

  const tmpDir = path.join(os.tmpdir(), `sticker_preview_${Date.now()}`);
  try {
    await fs.promises.mkdir(tmpDir, { recursive: true });
    await generateStickers([syntheticJob], tmpDir, true);

    const files = await fs.promises.readdir(tmpDir);
    const pdfFile = files.find((f) => f.endsWith(".pdf"));
    if (!pdfFile) return res.status(500).json({ error: "Aucun sticker généré" });

    const pdfBytes = await fs.promises.readFile(path.join(tmpDir, pdfFile));
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "inline");
    res.send(pdfBytes);
  } catch (error) {
    logger.error("Erreur previewStickerQuick:", error);
    res.status(500).json({ error: "Erreur lors de la génération de l'aperçu" });
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function generateStickerQuick(req, res) {
  const { client, numCmd, ex, ville, ref, visuel, format_visu, isStock } = req.body;
  if (!client) return res.status(400).json({ error: "client est requis" });
  if (!isStock && !numCmd) return res.status(400).json({ error: "numCmd est requis" });
  if (!state.paths.sessionPRINTSA)
    return res.status(400).json({ error: "sessionPRINTSA est manquant" });

  const syntheticJob = {
    cmd: Number(numCmd) || 0,
    ex: Number(ex) || 1,
    client,
    ville: (ville || "").toUpperCase(),
    ref: ref || "",
    visuel: visuel || "",
    format_visu: format_visu || "",
    visuelIndex: 1,
    showStock: Boolean(isStock),
    visuPath2: null,
    visuel2: null,
    format2_visu: null,
    commandId: numCmd ? String(numCmd) : "STOCK",
    // Modèle en cours d'édition dans l'onglet Sticker ; absent → modèle par défaut de l'enseigne.
    etiquetteElements: Array.isArray(req.body.elements) ? req.body.elements : undefined,
  };
  // Aperçu choisi à la main ou fichier importé dans l'onglet Sticker (cette étiquette seulement)
  try {
    syntheticJob.miniatureForcee = lireMiniatureForcee(req.body) || undefined;
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }

  try {
    await generateStickersForJobs([syntheticJob]);
    res.status(200).json({ message: "Sticker généré avec succès !" });
  } catch (error) {
    logger.error("Génération du sticker rapide échouée :", error);
    res.status(500).json({ error: "Erreur lors de la génération du sticker" });
  }
}

async function getHistory(req, res) {
  const limit = Math.min(parseInt(req.query.limit) || 20, 100);
  const skip = Math.max(parseInt(req.query.skip) || 0, 0);

  try {
    // Dans le try : Express 4 ne rattrape pas une erreur levée hors try dans un handler async.
    const filter = buildHistoryFilter(req.query);
    const [entries, totalDocs] = await Promise.all([
      modelDeco.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
      modelDeco.countDocuments(filter),
    ]);
    res.json({ data: entries, count: entries.length, total: totalDocs });
  } catch (error) {
    logger.error("Erreur getHistory:", error);
    res.status(500).json({ error: "Erreur lors de la récupération de l'historique" });
  }
}

async function exportHistory(req, res) {
  const pad = (n) => String(n).padStart(2, "0");
  const today = new Date();
  const dateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  try {
    const filter = buildHistoryFilter(req.query);
    // Curseur : les documents arrivent un par un, au lieu de charger tout l'historique en mémoire.
    const cursor = modelDeco.find(filter, CHAMPS_CSV).sort({ date: -1 }).lean().cursor();

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="historique-${dateStr}.csv"`);
    res.write(ENTETE_CSV);

    for await (const entry of cursor) {
      if (res.destroyed) break; // téléchargement annulé
      // Réseau plus lent que Mongo : on attend que la réponse se vide.
      // « close » aussi : un téléchargement annulé n'émet jamais « drain ».
      if (!res.write(ligneCsv(entry))) {
        await new Promise((resolve) => {
          const fin = () => {
            res.off("drain", fin);
            res.off("close", fin);
            resolve();
          };
          res.once("drain", fin);
          res.once("close", fin);
        });
      }
    }
    await cursor.close();
    res.end();
  } catch (error) {
    logger.error("Erreur exportHistory:", error);
    // Une fois le CSV commencé, plus de réponse JSON possible : la connexion est coupée,
    // le navigateur signale un téléchargement en échec plutôt qu'un fichier tronqué.
    if (res.headersSent) res.destroy(error);
    else res.status(500).json({ error: "Erreur lors de l'export de l'historique" });
  }
}

async function getStats(req, res) {
  const period = req.query.period || "week";

  const now = new Date();
  let from = null;
  const to = new Date(now);
  to.setHours(23, 59, 59, 999);

  if (period === "week") {
    from = new Date(now);
    from.setDate(from.getDate() - 6);
    from.setHours(0, 0, 0, 0);
  } else if (period === "month") {
    from = new Date(now);
    from.setDate(from.getDate() - 29);
    from.setHours(0, 0, 0, 0);
  }
  // period === "all" : from reste null, pas de filtre date

  const matchStage = from ? { $match: { date: { $gte: from, $lte: to } } } : null;

  const pipeline = [
    ...(matchStage ? [matchStage] : []),
    {
      $facet: {
        byClient: [
          {
            $group: {
              _id: "$client",
              count: { $sum: 1 },
              avgTemps: { $avg: "$temps" },
              totalPerte: { $sum: "$perte" },
            },
          },
          {
            $project: {
              _id: 0,
              client: "$_id",
              count: 1,
              avgTemps: { $round: ["$avgTemps", 1] },
              totalPerte: { $round: ["$totalPerte", 2] },
            },
          },
          { $sort: { count: -1 } },
        ],
        totals: [
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
              avgTemps: { $avg: "$temps" },
              totalPerte: { $sum: "$perte" },
            },
          },
          {
            $project: {
              _id: 0,
              count: 1,
              avgTemps: { $round: ["$avgTemps", 1] },
              totalPerte: { $round: ["$totalPerte", 2] },
            },
          },
        ],
      },
    },
  ];

  try {
    const [result] = await modelDeco.aggregate(pipeline);
    const totals = result.totals[0] || { count: 0, avgTemps: 0, totalPerte: 0 };
    res.json({
      period,
      from: from ? from.toISOString() : null,
      to: to.toISOString(),
      totals,
      byClient: result.byClient,
    });
  } catch (error) {
    logger.error("Erreur getStats:", error);
    res.status(500).json({ error: "Erreur lors du calcul des statistiques" });
  }
}

module.exports = {
  getJobs,
  effacerRepriseArret,
  editJob,
  addJob,
  runJobs,
  deleteJob,
  deleteCompletedJobs,
  reorderJobs,
  getQueueStatus,
  pauseQueue,
  resumeQueue,
  cancelQueue,
  setQueueConcurrency,
  generateStickersOnly,
  generateStickerQuick,
  previewStickerQuick,
  getSuggestions,
  lookupVisuel,
  getRefVisuels,
  getRefFormats,
  getHistory,
  exportHistory,
  getStats,
  processJob,
  saveProfilsKitsFromCmd,
};
