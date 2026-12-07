import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { createTempDatabase } from './helpers/temp-db.js';
import { unzip } from './helpers/unzip.js';
import { buildXlsx } from '../src/xlsx.js';

let temp;
let app;

before(async () => {
  temp = await createTempDatabase();
  app = buildApp(temp.db);
});

beforeEach(() => temp.db.query('TRUNCATE offers'));

after(async () => {
  await app.close();
  await temp.drop();
});

async function addOffer(offer) {
  const res = await app.inject({ method: 'POST', url: '/offers', payload: offer });
  assert.equal(res.statusCode, 201, res.body);
}

function decode(text) {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

// Renvoie les lignes de la feuille : pour chaque cellule, sa valeur, son style et son type.
async function exportRows() {
  const res = await app.inject('/offers/export.xlsx');
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(res.headers['content-disposition'], /^attachment; filename="offres-de-stage\.xlsx"$/);

  const files = unzip(res.rawPayload);
  assert.deepEqual(Object.keys(files).sort(), [
    '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels',
    'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml',
  ]);
  const sheet = files['xl/worksheets/sheet1.xml'];
  // Aucune formule dans tout le fichier.
  assert.doesNotMatch(sheet, /<f[ >]/);

  return [...sheet.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map(([, row]) => Object.fromEntries(
    [...row.matchAll(/<c r="([A-Z]+)\d+"(?: t="(\w+)")? s="(\d)">(?:<is><t xml:space="preserve">(.*?)<\/t><\/is>|<v>(.*?)<\/v>)<\/c>/gs)]
      .map(([, column, type, style, text, number]) => [column, {
        value: text !== undefined ? decode(text) : Number(number),
        type,
        style: Number(style),
      }]),
  ));
}

test('exporte une ligne par offre, avec le lien, le statut et les dates', async () => {
  await addOffer({
    company: 'Société A',
    title: 'Stage web',
    city: 'Orléans',
    url: 'https://exemple.test/offre?id=1&ref=2',
    status: 'entretien',
    applied_at: '2026-11-20',
    start_date: '2027-03-01',
    duration: '6 mois',
  });
  await addOffer({ company: 'Société B', title: 'Stage data' });

  const [header, ...rows] = await exportRows();
  assert.equal(header.A.value, 'Entreprise');
  assert.equal(header.L.value, 'Lien');
  assert.equal(rows.length, 2);

  // Les offres sortent de la plus récente à la plus ancienne.
  const [second, first] = rows;
  assert.equal(second.A.value, 'Société B');
  assert.equal(second.D.value, 'À postuler');
  assert.equal(second.L, undefined);

  assert.equal(first.A.value, 'Société A');
  assert.equal(first.D.value, 'Entretien');
  assert.equal(first.L.value, 'https://exemple.test/offre?id=1&ref=2');
  // Dates : nombres de jours Excel (20/11/2026 = 46346), affichés en jj/mm/aaaa (style 2).
  assert.deepEqual(first.E, { value: 46346, type: undefined, style: 2 });
  assert.equal(first.F.value, 46447);
  assert.equal(first.M.style, 2);
});

test('neutralise les valeurs qui commencent par = + - @ sans apostrophe visible', async () => {
  const risky = ['=HYPERLINK("http://evil.test","clic")', '+33 6 00', '-5 jours', '@SUM(A1)', '=1+1'];
  for (const [i, notes] of risky.entries()) {
    await addOffer({ company: `Entreprise ${i}`, title: 'Stage', notes });
  }
  await addOffer({ company: 'Sûre', title: 'Stage', notes: 'Rappeler = jeudi', missions: '<b>gras</b> & "guillemets"' });

  const [, ...rows] = await exportRows();
  const byCompany = Object.fromEntries(rows.map((row) => [row.A.value, row]));

  for (const [i, notes] of risky.entries()) {
    const cell = byCompany[`Entreprise ${i}`].K;
    // Texte intact, écrit comme texte, avec le style « toujours du texte » (quotePrefix).
    assert.deepEqual(cell, { value: notes, type: 'inlineStr', style: 1 }, notes);
  }

  const safe = byCompany['Sûre'];
  assert.deepEqual(safe.K, { value: 'Rappeler = jeudi', type: 'inlineStr', style: 0 });
  assert.equal(safe.H.value, '<b>gras</b> & "guillemets"');
});

test('le style 1 est bien le format texte avec quotePrefix', async () => {
  const res = await app.inject('/offers/export.xlsx');
  const styles = unzip(res.rawPayload)['xl/styles.xml'];
  const xfs = [...styles.match(/<cellXfs[^>]*>(.*?)<\/cellXfs>/s)[1].matchAll(/<xf [^>]*\/>/g)].map(([xf]) => xf);
  assert.match(xfs[1], /numFmtId="49"/);
  assert.match(xfs[1], /quotePrefix="1"/);
  assert.match(xfs[2], /numFmtId="164"/);
  assert.match(styles, /<numFmt numFmtId="164" formatCode="dd\/mm\/yyyy"\/>/);
});

test('les missions restent une cellule, renvoyée à la ligne, toujours protégée', async () => {
  await addOffer({ company: 'Liste', title: 'Stage', missions: '- Créer des tableaux de bord\n- Écrire les tests' });
  await addOffer({ company: 'Paragraphe', title: 'Stage', missions: 'Créer des tableaux de bord.\nÉcrire les tests.' });
  await addOffer({ company: 'Formule', title: 'Stage', missions: '=HYPERLINK("http://evil.test")\n- Écrire les tests' });

  const [, ...rows] = await exportRows();
  const byCompany = Object.fromEntries(rows.map((row) => [row.A.value, row]));
  // Une seule cellule, retours à la ligne gardés. Le tiret de début reste du
  // texte (style 5 : texte forcé + renvoi à la ligne), comme toute valeur à risque.
  assert.deepEqual(byCompany.Liste.H, {
    value: '- Créer des tableaux de bord\n- Écrire les tests', type: 'inlineStr', style: 5,
  });
  assert.deepEqual(byCompany.Paragraphe.H, {
    value: 'Créer des tableaux de bord.\nÉcrire les tests.', type: 'inlineStr', style: 4,
  });
  assert.equal(byCompany.Formule.H.style, 5);
  // Les autres colonnes ne changent pas de style.
  assert.equal(byCompany.Liste.A.style, 0);

  const styles = unzip((await app.inject('/offers/export.xlsx')).rawPayload)['xl/styles.xml'];
  const cellXfs = styles.match(/<cellXfs count="6">(.*?)<\/cellXfs>/s)[1];
  const xfs = [...cellXfs.matchAll(/<xf [^>]*(?:\/>|>.*?<\/xf>)/g)].map(([xf]) => xf);
  assert.equal(xfs.length, 6);
  assert.match(xfs[4], /wrapText="1"/);
  assert.doesNotMatch(xfs[4], /quotePrefix/);
  assert.match(xfs[5], /wrapText="1"/);
  assert.match(xfs[5], /numFmtId="49"/);
  assert.match(xfs[5], /quotePrefix="1"/);
});

test('exporte un fichier valide même sans aucune offre', async () => {
  const rows = await exportRows();
  assert.equal(rows.length, 1);
});

test('le générateur neutralise aussi tabulation et retour chariot, et retire les caractères interdits', () => {
  const file = buildXlsx('Test', [{ title: 'Valeur' }], [['\t=1+1'], ['\r=1+1'], ['a\u0000b\u0007c'], ['texte']]);
  const sheet = unzip(file)['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<c r="A2" t="inlineStr" s="1"><is><t xml:space="preserve">\t=1\+1<\/t>/);
  assert.match(sheet, /<c r="A3" t="inlineStr" s="1">/);
  assert.match(sheet, /<c r="A4" t="inlineStr" s="0"><is><t xml:space="preserve">abc<\/t>/);
  assert.match(sheet, /<c r="A5" t="inlineStr" s="0">/);
});
