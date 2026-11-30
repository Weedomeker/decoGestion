/*
  Envoi des mires d'un lancement de session (plan.mires) au FEndMgr de la Tauro, une par une, dans
  l'ordre des n°. Chaque mire envoyée est inscrite au journal (clé « mire:<nom> ») : la numérotation du
  jour la compte, et une mire déjà envoyée n'est pas renvoyée. Un échec n'arrête ni les autres mires ni
  les jobs : il est signalé (l'opérateur peut ajouter la mire à la main depuis les Images techniques).
  En dev, rien ne part vers la Tauro sauf `envoyerEnDev`.
*/
"use strict";

/** Job « journal » d'une mire (format de journalTauro.inscrire / dejaInscrit). */
const pourJournal = (m) => ({
  _id: m.cle,
  nomTauro: m.nomTauro,
  clesTauro: [m.cle],
  hfTauro: "FEndMgr",
  ex: 0,
  signatureTauro: "",
});

async function envoyerMiresSession(mires, deps) {
  const { config, logger, envoyerMire, inscrire, dejaInscrit } = deps;
  const env = deps.env ?? process.env.NODE_ENV;
  const bilan = { envoyees: [], ignorees: [], simulees: [], echecs: [] };
  const ordre = [...mires].sort((a, b) => a.ordreTauro - b.ordreTauro);

  for (const m of ordre) {
    try {
      if (await dejaInscrit(pourJournal(m))) {
        logger.info(`Mire ${m.nomTauro} déjà envoyée : ignorée`);
        bilan.ignorees.push(m.nomTauro);
        continue;
      }
      if (env === "development" && !config.envoyerEnDev) {
        logger.info(`[dev] Mire ${m.nomTauro} non envoyée à la Tauro (miresTauro.envoyerEnDev absent)`);
        bilan.simulees.push(m.nomTauro);
        continue;
      }
      const debut = Date.now();
      await envoyerMire(
        { dossier: config.dossiers[m.type], nom: m.nomTauro, type: m.type },
        {
          fendmgr: config.fendmgr,
          retour: config.retour,
          support: config.support,
          epaisseur: config.epaisseur,
          throwDistanceOffset: config.throwDistanceOffset,
        },
      );
      await inscrire(pourJournal(m), { mode: "session" });
      logger.info(`Mire ${m.nomTauro} envoyée à la Tauro en ${Math.round((Date.now() - debut) / 1000)} s`);
      bilan.envoyees.push(m.nomTauro);
    } catch (error) {
      logger.error(`Mire ${m.nomTauro} non envoyée : ${error.message}`);
      bilan.echecs.push({ nom: m.nomTauro, erreur: error.message });
    }
  }
  return bilan;
}

module.exports = { envoyerMiresSession, pourJournal };
