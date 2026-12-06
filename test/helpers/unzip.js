import { crc32, inflateRawSync } from 'node:zlib';

// Lit un zip à partir de son répertoire central et vérifie le CRC de chaque fichier.
export function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('fin de zip introuvable');
  const count = buffer.readUInt16LE(end + 10);
  let position = buffer.readUInt32LE(end + 16);

  const files = {};
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(position) !== 0x02014b50) throw new Error('entrée centrale invalide');
    const method = buffer.readUInt16LE(position + 10);
    const crc = buffer.readUInt32LE(position + 16);
    const packedSize = buffer.readUInt32LE(position + 20);
    const nameLength = buffer.readUInt16LE(position + 28);
    const extraLength = buffer.readUInt16LE(position + 30);
    const commentLength = buffer.readUInt16LE(position + 32);
    const offset = buffer.readUInt32LE(position + 42);
    const name = buffer.toString('utf8', position + 46, position + 46 + nameLength);

    if (buffer.readUInt32LE(offset) !== 0x04034b50) throw new Error(`en-tête local invalide : ${name}`);
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    const packed = buffer.subarray(start, start + packedSize);
    const data = method === 8 ? inflateRawSync(packed) : packed;
    if (crc32(data) !== crc) throw new Error(`CRC incorrect : ${name}`);

    files[name] = data.toString('utf8');
    position += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}
