// Missions écrites une par ligne, chaque ligne commençant par « - ».
// Renvoie la liste des missions, ou null si le texte n'est pas une liste
// (par exemple un ancien paragraphe) : il s'affiche alors tel quel.
const BULLET = /^[-•*]\s+/;

export function missionItems(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length || !lines.every((line) => BULLET.test(line))) return null;
  const items = lines.map((line) => line.replace(BULLET, '').trim()).filter(Boolean);
  return items.length ? items : null;
}
