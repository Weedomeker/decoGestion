const logger = require("../logger/logger");
const { state } = require("../services/appState");
const { trouverPdfExpo } = require("../expo/expoPdf");

// Dossier des PDF expo : clé `EXPO` de config.json, à défaut celle du sur-mesure (même dossier
// « SESSIONS PRINTSA » chez Déco-K-In, config.json n'étant pas versionné).
const dossierExpo = () => state.paths.sourceExpo || state.paths.sourceSM;

// GET /expo/:numero → { expo, dossier, pdfs: [{ nom, chemin, dossier, ref, ex }] }
async function getExpo(req, res) {
  const numero = String(req.params.numero || "").trim();
  if (!/^\d+$/.test(numero)) return res.status(400).json({ error: "Numéro de commande invalide." });
  const racine = dossierExpo();
  if (!racine) return res.json({ expo: false, dossier: "", pdfs: [] });
  try {
    const pdfs = await trouverPdfExpo(racine, numero);
    return res.json({ expo: pdfs.length > 0, dossier: racine, pdfs });
  } catch (error) {
    logger.warn(`Recherche des PDF expo de ${numero} impossible : ${error.message}`);
    return res.json({ expo: false, dossier: racine, pdfs: [], error: error.message });
  }
}

module.exports = { getExpo, dossierExpo };
