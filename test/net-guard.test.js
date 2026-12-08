import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress } from '../src/net-guard.js';

test('refuse les adresses privées, loopback, link-local et réservées (IPv4)', () => {
  for (const address of [
    '0.0.0.0', '0.1.2.3', '10.0.0.1', '100.64.0.1', '127.0.0.1', '127.255.255.254',
    '169.254.169.254', '169.254.0.1', '172.16.0.1', '172.31.255.255', '192.0.0.8',
    '192.0.2.10', '192.168.1.1', '198.18.0.1', '198.51.100.7', '203.0.113.9',
    '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255',
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test('refuse les adresses IPv6 non publiques, dont l\'IPv4 mappée', () => {
  for (const address of [
    '::', '::1', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '::ffff:10.0.0.1',
    '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2001::1', '2001:db8::1', '2002:7f00:1::1',
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test('accepte les adresses publiques', () => {
  for (const address of ['8.8.8.8', '93.184.215.14', '172.32.0.1', '2a00:1450:4007:80e::200e', '2606:4700::1111']) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('refuse ce qui n\'est pas une adresse IP', () => {
  for (const value of ['', 'localhost', 'exemple.fr', '127.1', undefined]) {
    assert.equal(isPublicAddress(value), false, String(value));
  }
});
