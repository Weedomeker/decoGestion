const logger = require("../logger/logger");
const { getDbConnection, getOdbcStatus } = require("../gamesys/config/db");
const { closeConnection } = require("../gamesys/lib/db");
const dossierService = require("../gamesys/services/dossierService");

// Contrôle, à l'ajout d'un job, que ses dossiers ne sont pas annulés dans Gamesys. Le résultat sert
// à alerter l'opérateur, qui peut passer outre : ce contrôle ne doit jamais bloquer un ajout. Gamesys
// déconnecté ou en erreur → aucun dossier annulé signalé (la synchro de decoGestion-API rattrape).
//
// `dossiers` : [{ numCmd, sousDossier }]. Sous-dossier connu → contrôle de « 168251/00 » ; inconnu
// (saisie manuelle du formulaire) → contrôle de la commande entière, signalée par « 168251 ».
async function dossiersAnnules(dossiers, { ouvrir = getDbConnection, statut = getOdbcStatus } = {}) {
  const avecSousDossier = new Set();
  const sansSousDossier = new Set();
  for (const { numCmd, sousDossier } of dossiers || []) {
    const num = parseInt(numCmd, 10);
    if (!Number.isInteger(num) || num <= 0) continue;
    const sd = String(sousDossier || "").trim();
    if (sd) avecSousDossier.add(`${num}/${sd}`);
    else sansSousDossier.add(num);
  }
  if (avecSousDossier.size === 0 && sansSousDossier.size === 0) return [];
  if (statut() !== "connected") return [];

  let connection;
  try {
    connection = await ouvrir();
    const annules = await dossierService.checkAnnulations(connection, [...avecSousDossier]);
    const commandes = sansSousDossier.size
      ? await dossierService.checkAnnulationsParCommande(connection, [...sansSousDossier])
      : [];
    return [...annules, ...commandes.map(String)];
  } catch (error) {
    logger.warn(`Contrôle d'annulation Gamesys impossible, ajout non bloqué : ${error.message}`);
    return [];
  } finally {
    if (connection) await closeConnection(connection).catch(() => {});
  }
}

module.exports = { dossiersAnnules };
