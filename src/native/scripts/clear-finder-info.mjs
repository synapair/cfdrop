/**
 * Clears the Finder information in an uncompressed disk image made by `hdiutil makehybrid`.
 *
 * makehybrid marks every file and folder with "no icon position" (-1, -1). macOS reports that as
 * a com.apple.FinderInfo attribute, and `codesign --strict` rejects apps that have one. The
 * entries are changed in place in the HFS+ catalog, so the image never has to be mounted.
 * Format: Apple Technical Note TN1150, "HFS Plus Volume Format".
 */

import { closeSync, openSync, readSync, writeSync } from "node:fs";

const PARTITION_BLOCK = 512;
const FOLDER = 1;
const FILE = 2;
const SYMLINK = 0o120000;

export function clearFinderInfo(image) {
  const fd = openSync(image, "r+");
  try {
    const read = (position, length) => {
      const buffer = Buffer.alloc(length);
      if (readSync(fd, buffer, 0, length, position) !== length) throw new Error(`${image} is truncated`);
      return buffer;
    };

    // Apple partition map: one entry per block, starting at block 1.
    let volume = -1;
    for (let block = 1; volume < 0; block++) {
      const entry = read(block * PARTITION_BLOCK, PARTITION_BLOCK);
      if (entry.toString("latin1", 0, 2) !== "PM") throw new Error(`${image} has no HFS partition`);
      if (entry.toString("latin1", 48, 58) === "Apple_HFS\0") volume = entry.readUInt32BE(8) * PARTITION_BLOCK;
    }

    const header = read(volume + 1024, 512);
    if (header.toString("latin1", 0, 2) !== "H+") throw new Error(`${image} is not an HFS+ image`);
    const blockSize = header.readUInt32BE(40);

    // The catalog file, as a list of the image positions of its blocks.
    const catalogSize = Number(header.readBigUInt64BE(272));
    const blocks = [];
    for (let extent = 288; extent < 352; extent += 8) {
      const start = header.readUInt32BE(extent);
      for (let i = 0; i < header.readUInt32BE(extent + 4); i++) blocks.push(volume + (start + i) * blockSize);
    }
    if (blocks.length * blockSize < catalogSize) throw new Error(`${image} has a fragmented catalog`);
    const catalog = Buffer.concat(blocks.map((position) => read(position, blockSize)));

    let cleared = 0;
    const nodeSize = catalog.readUInt16BE(32);
    for (let node = catalog.readUInt32BE(24); node !== 0; node = catalog.readUInt32BE(node * nodeSize)) {
      const start = node * nodeSize;
      const records = catalog.readUInt16BE(start + 10);
      for (let i = 0; i < records; i++) {
        const key = start + catalog.readUInt16BE(start + nodeSize - 2 * (i + 1));
        const record = key + 2 + catalog.readUInt16BE(key);
        const type = catalog.readUInt16BE(record);
        if (type !== FOLDER && type !== FILE) continue;
        // Symbolic links are recognized by their Finder type, so theirs stays.
        if ((catalog.readUInt16BE(record + 42) & 0o170000) === SYMLINK) continue;
        catalog.fill(0, record + 48, record + 80);
        cleared++;
      }
    }

    blocks.forEach((position, i) => writeSync(fd, catalog, i * blockSize, blockSize, position));
    return cleared;
  } finally {
    closeSync(fd);
  }
}
