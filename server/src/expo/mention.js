// Mention « EXPO » dans les noms de sortie (PDF, JPG, étiquettes) et le commentaire Deco.

const EXPO_RE = /\bexpo\b/i;

// Suffixe à ajouter à un nom : vide s'il dit déjà EXPO (« ARCHE … EXPO droit MAT »).
const mentionExpo = (nom) => (EXPO_RE.test(String(nom || "")) ? "" : " EXPO");

// Commentaire Deco : « EXPO » en tête, une seule fois, devant le reste (« EXPO — Cote PDF : … »).
function commentaireExpo(commentaire = "") {
  const reste = String(commentaire || "").trim();
  if (/^EXPO(\s|—|$)/.test(reste)) return reste;
  return reste ? `EXPO — ${reste}` : "EXPO";
}

module.exports = { mentionExpo, commentaireExpo };
