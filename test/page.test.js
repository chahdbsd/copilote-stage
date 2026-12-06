import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';

// Ces tests n'atteignent jamais la base.
const app = buildApp(null);

test('sert la page et ses fichiers', async () => {
  const page = await app.inject('/');
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.match(page.body, /<form id="offer-form"/);
  assert.match(page.body, /<form id="analyze-form"/);
  assert.match(page.body, /<textarea name="text"/);

  const script = await app.inject('/main.js');
  const paths = [
    ...page.body.matchAll(/(?:src|href)="(\/[^"]+)"/g),
    ...script.body.matchAll(/from '(\/[^']+)'/g),
  ];
  // Le lien d'export interroge la base : il est testé dans export.test.js.
  assert.match(page.body, /<a class="export" href="\/offers\/export\.xlsx" download>/);
  paths.splice(paths.findIndex(([, path]) => path === '/offers/export.xlsx'), 1);
  assert.equal(paths.length, 4);
  for (const [, path] of paths) {
    assert.equal((await app.inject(path)).statusCode, 200, path);
  }

  for (const [, id] of page.body.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(page.body.includes(`<section id="${id}"`), `section du menu : ${id}`);
  }
});

test('refuse un lien qui n\'est ni http ni https (400)', async () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'ftp://exemple.test']) {
    const res = await app.inject({
      method: 'POST',
      url: '/offers',
      payload: { company: 'Exemple', title: 'Stage', url },
    });
    assert.equal(res.statusCode, 400, url);
  }
});
