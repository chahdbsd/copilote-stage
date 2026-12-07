import { randomBytes } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { simplify } from './match.js';

// Profil local : profil/profil.md, jamais commité ni copié dans l'image.
// Il est relu à chaque demande : une modification compte tout de suite.
export const PROFILE_PATH = new URL('../profil/profil.md', import.meta.url);
export const MAX_PROFILE_LENGTH = 10_000;

const HOW_TO = 'Copie profil/profil.exemple.md en profil/profil.md, puis remplis-le.';

// Le profil part chez le fournisseur d'IA : il ne doit contenir aucune
// coordonnée. Une adresse e-mail ou un numéro de téléphone bloque la comparaison.
const EMAIL = /[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i;
const PHONE = /(?:\+33\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/;

export function hasContact(text) {
  return EMAIL.test(text) || PHONE.test(text);
}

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
  if (hasContact(text)) {
    return {
      available: false,
      message: 'Le profil contient une adresse e-mail ou un numéro de téléphone. Retire-les de profil/profil.md : il est envoyé au fournisseur d\'IA.',
    };
  }
  return { available: true, text };
}

// Ajout d'un point au profil depuis la page (bouton « Je connais »).
export const ADDED_HEADING = '## Ajouté depuis les comparaisons';
export const MAX_SKILL_LENGTH = 60;

// Erreur dont le message peut être montré tel quel à l'utilisateur.
export class ProfileError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'ProfileError';
    this.statusCode = statusCode;
  }
}

// Caractères qui couperaient la ligne ou resteraient invisibles.
const LINE_BREAK = /[\p{Cc}\p{Zl}\p{Zp}]/u;

export function checkSkill(raw) {
  if (typeof raw !== 'string') throw new ProfileError(400, 'Indique le point à ajouter au profil.');
  if (LINE_BREAK.test(raw)) {
    throw new ProfileError(400, 'Le point doit tenir sur une seule ligne, sans saut de ligne.');
  }
  const skill = raw.trim().replace(/\s+/g, ' ');
  if (!skill) throw new ProfileError(400, 'Le point à ajouter est vide.');
  if (skill.length > MAX_SKILL_LENGTH) {
    throw new ProfileError(400, `Le point est trop long (${skill.length} caractères, ${MAX_SKILL_LENGTH} au maximum).`);
  }
  if (hasContact(skill)) {
    throw new ProfileError(400, "Ce point ressemble à une adresse e-mail ou à un numéro de téléphone : il n'est pas ajouté au profil.");
  }
  return skill;
}

// Mots comparés sans majuscules, accents ni pluriel simple (« APIs » = « API »).
function words(text) {
  return simplify(text).trim().split(' ').filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word));
}

export function profileHasSkill(profileText, skill) {
  const needle = words(skill).join(' ');
  return needle !== '' && ` ${words(profileText).join(' ')} `.includes(` ${needle} `);
}

// Ajoute « - point » à la fin de la rubrique, créée si elle manque.
// Le reste du fichier et ses fins de ligne ne changent pas.
export function insertSkill(content, skill) {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const line = `- ${skill}`;
  const start = lines.findIndex((text) => text.trim() === ADDED_HEADING);

  if (start === -1) {
    while (lines.length && lines.at(-1).trim() === '') lines.pop();
    lines.push('', ADDED_HEADING, '', line, '');
    return lines.join(eol);
  }

  let end = lines.findIndex((text, i) => i > start && /^#{1,6}\s/.test(text));
  if (end === -1) end = lines.length;
  let at = end;
  while (at > start + 1 && lines[at - 1].trim() === '') at -= 1;
  if (at === start + 1) lines.splice(at, 0, '', line);
  else lines.splice(at, 0, line);
  return lines.join(eol);
}

const toFilePath = (path) => (path instanceof URL ? fileURLToPath(path) : path);

// Écriture sûre : un fichier temporaire dans le même dossier, puis un renommage.
// Le profil n'est jamais à moitié écrit, même si l'API s'arrête en route.
async function writeAtomic(file, content) {
  const temporary = join(dirname(file), `.${basename(file)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    await rename(temporary, file);
  } catch (err) {
    await unlink(temporary).catch(() => {});
    throw err;
  }
}

async function addSkillNow(path, raw) {
  const skill = checkSkill(raw);
  const profile = await readProfile(path);
  if (!profile.available) throw new ProfileError(409, profile.message);
  if (profileHasSkill(profile.text, skill)) {
    return { added: false, skill, message: `« ${skill} » est déjà dans le profil.` };
  }

  const file = toFilePath(path);
  const updated = insertSkill(await readFile(file, 'utf8'), skill);
  if (updated.trim().length > MAX_PROFILE_LENGTH) {
    throw new ProfileError(409, `Le profil atteint sa taille maximale (${MAX_PROFILE_LENGTH} caractères). Raccourcis profil/profil.md.`);
  }
  await writeAtomic(file, updated);
  return { added: true, skill, message: `« ${skill} » est ajouté au profil.` };
}

// Les ajouts passent l'un après l'autre : deux clics rapprochés
// ne peuvent pas effacer l'ajout de l'autre.
let queue = Promise.resolve();

export function addSkill(path, raw) {
  const run = queue.then(() => addSkillNow(path, raw));
  queue = run.catch(() => {});
  return run;
}
