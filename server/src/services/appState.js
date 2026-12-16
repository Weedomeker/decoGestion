const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const logger = require("../logger/logger");

// Recalculée à chaque lecture : le serveur de prod tourne plusieurs jours sans redémarrage.
function dayDate(date = new Date()) {
  return date
    .toLocaleDateString("fr-FR", {
      year: "numeric",
      month: "short",
      day: "numeric",
    })
    .replace(".", "")
    .toLocaleUpperCase();
}

const serverRoot = path.join(__dirname, "../..");
const projectRoot = path.join(serverRoot, "..");

const state = {
  paths: {
    decoECOM: "",
    decoLM: "",
    decoCASTO: "",
    decoBRICO: "",
    previewDeco: "",
    sourceSM: "",
    sourceExpo: "", // PDF expo des créa (clé `EXPO` de config.json, expo/expoPdf.js)
    decoupeSM: "",
    sortieDevSecours: "",
    attenteTauro: "", // vide : PDF de session déposés directement, sans file d'ordre (fileDepot.js)
    jpgPath: "./server/public",
    get sessionPRINTSA() {
      return `PRINTSA#${dayDate()}`;
    },
    // En dev, comme le hot folder, la découpe reste en local : rien ne part vers la table.
    get sortieDecoupeSM() {
      return process.env.NODE_ENV === "development"
        ? path.join(serverRoot, "public", this.sessionPRINTSA, "Cut")
        : this.decoupeSM;
    },
    saveFolder:
      process.env.NODE_ENV === "development"
        ? path.join(serverRoot, "/public/tmp")
        : path.join(serverRoot, "/public/TAURO"),
    serverRoot,
    projectRoot,
  },
  // config.json `miresTauro` : mires techniques des sessions Tauro (null = désactivées, tauro/mires/config.js)
  miresTauro: null,
  process: {
    fileName: "",
    fileName2: "",
    writePath: "",
    jpgName: "",
    jpgName2: "",
    pdfTime: undefined,
    jpgTime: undefined,
  },
  jobs: {
    jobs: [],
    completed: [],
  },
  // Jobs retirés de Redis au démarrage après un arrêt pendant un traitement (retirerJobsOrphelins) :
  // { date, attente: [libellés], enCours: [libellés], attenteSupprimes: [PDF] }, affiché dans la file
  // jusqu'à « Vu ». attenteSupprimes : PDF d'attente des jobs retirés (fileDepot.js).
  repriseArret: null,
  // PDF de session restés dans le dossier d'attente, non déposés (hot folder injoignable, arrêt du
  // serveur pendant les envois) : { dossier, fichiers: [noms] }, avec « Reprendre le dépôt » dans la File.
  depotsEnAttente: null,
  // Version de l'appli : build-info.json (écrit au build, seule source en prod) sinon package.json + git.
  app: { version: undefined, commit: null, buildDate: null },
  appVersion: undefined, // alias de app.version (usages historiques)
  networkStatus: { LM: false, CASTO: false, BRICO: false, ECOM: false, PREVIEW: false, SM: false, EXPO: false, DECOUPESM: false, TAURO: false },
  networkDepuis: {}, // { LM: ISO, ... } : date du dernier changement d'état de chaque chemin
  disque: { sortie: null, temp: null }, // { dossier, libre } mesurés par checkNetworkPaths
};

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function gitShortCommit(rootDir) {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

// En dev, build-info.json (reste d'un build local) serait périmé : on lit package.json + git.
function loadAppVersion(rootDir = projectRoot, { preferBuildInfo = process.env.NODE_ENV !== "development" } = {}) {
  const packageJson = readJson(path.join(rootDir, "package.json"));
  let buildInfo = preferBuildInfo ? readJson(path.join(rootDir, "build-info.json")) : null;

  // Build fait avant la release (puis copie) : sa version et son commit sont faux, on ne s'y fie pas
  // pour ne pas enregistrer une mauvaise app_version sur chaque Deco.
  if (buildInfo?.version && packageJson?.version && buildInfo.version !== packageJson.version) {
    logger.warn(
      `build-info.json périmé (v${buildInfo.version} ≠ package.json v${packageJson.version}) : relancez npm run build.`,
    );
    buildInfo = null;
  }

  if (buildInfo?.version) {
    // "-dirty" : le build contenait des modifications non commitées, le sha seul ne suffit pas à le retrouver.
    const commit = buildInfo.commit ? `${buildInfo.commit}${buildInfo.dirty ? "-dirty" : ""}` : null;
    state.app = { version: buildInfo.version, commit, buildDate: buildInfo.buildDate || null };
  } else {
    if (!packageJson) logger.error(`Lecture de package.json impossible dans ${rootDir}`);
    state.app = { version: packageJson?.version, commit: gitShortCommit(rootDir), buildDate: null };
  }

  state.appVersion = state.app.version;
  logger.debug(`Version de l'application: ${state.app.version} (${state.app.commit || "commit inconnu"})`);
}

function updateSourcePath(key) {
  switch (key) {
    case "ECOM":
      state.paths.decoECOM = `./server/public/${key}`;
      break;
    case "LM":
      state.paths.decoLM = `./server/public/${key}`;
      break;
    case "CASTO":
      state.paths.decoCASTO = `./server/public/${key}`;
      break;
    case "BRICO":
      state.paths.decoBRICO = `./server/public/${key}`;
      break;
    case "preview":
      state.paths.previewDeco = `./server/public/${key}`;
      break;
    default:
      break;
  }
}

module.exports = {
  state,
  loadAppVersion,
  updateSourcePath,
};
