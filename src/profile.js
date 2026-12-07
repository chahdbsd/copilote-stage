import { readFile } from 'node:fs/promises';

// Profil local : profil/profil.md, jamais commité ni copié dans l'image.
// Il est relu à chaque demande : une modification compte tout de suite.
export const PROFILE_PATH = new URL('../profil/profil.md', import.meta.url);
export const MAX_PROFILE_LENGTH = 10_000;

const HOW_TO = 'Copie profil/profil.exemple.md en profil/profil.md, puis remplis-le.';

// Le profil part chez le fournisseur d'IA : il ne doit contenir aucune
// coordonnée. Une adresse e-mail ou un numéro de téléphone bloque la comparaison.
const EMAIL = /[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i;
const PHONE = /(?:\+33\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/;

// Renvoie { available: true, text } ou { available: false, message }.
export async function readProfile(path = PROFILE_PATH) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { available: false, message: `Aucun profil trouvé. ${HOW_TO}` };
    }
    throw err;
  }

  text = text.trim();
  if (!text) {
    return { available: false, message: `Le profil est vide. ${HOW_TO}` };
  }
  if (text.length > MAX_PROFILE_LENGTH) {
    return {
      available: false,
      message: `Le profil est trop long (${text.length} caractères, ${MAX_PROFILE_LENGTH} au maximum). Raccourcis profil/profil.md.`,
    };
  }
  if (EMAIL.test(text) || PHONE.test(text)) {
    return {
      available: false,
      message: 'Le profil contient une adresse e-mail ou un numéro de téléphone. Retire-les de profil/profil.md : il est envoyé au fournisseur d\'IA.',
    };
  }
  return { available: true, text };
}
