import { BlockList, isIP } from 'node:net';

// Protection contre la falsification de requêtes côté serveur (SSRF) :
// l'API ne lit une page que sur une adresse publique d'Internet.

// IPv4 : tout ce qui n'est pas une adresse publique.
const PRIVATE_IPV4 = [
  ['0.0.0.0', 8], // « ce réseau », dont 0.0.0.0
  ['10.0.0.0', 8], // privé
  ['100.64.0.0', 10], // partagé (opérateurs)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, dont 169.254.169.254 (métadonnées cloud)
  ['172.16.0.0', 12], // privé
  ['192.0.0.0', 24], // réservé (IETF)
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // relais 6to4
  ['192.168.0.0', 16], // privé
  ['198.18.0.0', 15], // bancs d'essai
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // réservé, dont 255.255.255.255
];

// IPv6 : seules les adresses unicast globales (2000::/3) sont acceptées.
// Loopback (::1), non spécifiée (::), IPv4 mappée (::ffff:0:0/96), link-local
// (fe80::/10), locale unique (fc00::/7) et multicast (ff00::/8) sont en dehors.
const GLOBAL_IPV6 = [['2000::', 3]];
// Plages réservées à l'intérieur de 2000::/3.
const RESERVED_IPV6 = [
  ['2001::', 23], // protocoles IETF, dont Teredo (2001::/32)
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4 : contient une adresse IPv4 quelconque
  ['3fff::', 20], // documentation
];

function blockList(ranges, family) {
  const list = new BlockList();
  for (const [network, prefix] of ranges) list.addSubnet(network, prefix, family);
  return list;
}

const privateIpv4 = blockList(PRIVATE_IPV4, 'ipv4');
const globalIpv6 = blockList(GLOBAL_IPV6, 'ipv6');
const reservedIpv6 = blockList(RESERVED_IPV6, 'ipv6');

// Vrai seulement pour une adresse IP publique. Tout le reste est refusé,
// y compris une valeur qui n'est pas une adresse.
export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !privateIpv4.check(address, 'ipv4');
  if (family === 6) {
    return globalIpv6.check(address, 'ipv6') && !reservedIpv6.check(address, 'ipv6');
  }
  return false;
}
