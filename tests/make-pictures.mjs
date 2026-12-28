/** Makes picture files for the tests. They have a real beginning, which is all that the bot looks at. */

import { deflateSync } from 'node:zlib';

/** A number written with `size` bytes, largest byte first. */
const number = (value, size) => { const bytes = Buffer.alloc(size); bytes.writeUIntBE(value, 0, size); return bytes; };

/** The list of facts that phones put into a photo. `little` chooses the second of the two ways to write numbers. */
export function exif(turn, little = false) {
  const write = (value, size) => (little ? number(value, size).reverse() : number(value, size));
  /** One entry: its number, its type (3 is a number of two bytes), how many values, and the value. */
  const entry = (id, value) => Buffer.concat([write(id, 2), write(3, 2), write(1, 4), write(value, 2), Buffer.alloc(2)]);
  return Buffer.concat([Buffer.from(little ? 'II' : 'MM'), write(42, 2), write(8, 4), write(2, 2), entry(0x0103, 6), entry(0x0112, turn), write(0, 4)]);
}

/** One part of a JPEG file. */
const part = (kind, content) => Buffer.concat([Buffer.from([0xff, kind]), number(content.length + 2, 2), content]);

/** A JPEG file. `kind` is the way of packing, `size` fills the file up to so many bytes. */
export function jpeg({ width = 40, height = 30, colours = 3, bits = 8, kind = 0xc0, facts = [], size = 0 } = {}) {
  const begin = Buffer.concat([
    Buffer.from([0xff, 0xd8]), part(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    ...facts.map((content) => part(0xe1, content)),
    Buffer.from([0xff]), // filling, which is allowed between two parts
    part(kind, Buffer.concat([Buffer.from([bits]), number(height, 2), number(width, 2), Buffer.from([colours]), Buffer.alloc(colours * 3)])),
  ]);
  return new Uint8Array(Buffer.concat([begin, Buffer.alloc(Math.max(20, size - begin.length - 2), 7), Buffer.from([0xff, 0xd9])]));
}
/** The facts, in the form in which they stand in a JPEG file. */
export const turned = (turn, little) => ({ facts: [Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exif(turn, little)])] });

/** A PNG file. The types: 0 grey, 2 colours, 3 a list of colours, 4 and 6 the first two with see-through parts. */
export function png({ width = 4, height = 3, type = 2, bits = 8, interlaced = 0, extra = [], complete = true } = {}) {
  // The checksums stay empty, because the bot doesn't look at them, and neither does a PDF reader.
  const chunk = (name, content) => Buffer.concat([number(content.length, 4), Buffer.from(name), content, Buffer.alloc(4)]);
  const values = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const packed = deflateSync(Buffer.alloc(height * (1 + Math.ceil((width * values * bits) / 8)), 1));
  return new Uint8Array(Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(width, 4), number(height, 4), Buffer.from([bits, type, 0, 0, interlaced])])),
    ...extra.map(([name, content]) => chunk(name, content)),
    // Programs may cut the inside into several pieces.
    chunk('IDAT', packed.subarray(0, 5)), chunk('IDAT', packed.subarray(5)),
    ...(complete ? [chunk('IEND', Buffer.alloc(0))] : []),
  ]));
}
/** The packed inside of a PNG file made here, put together again. */
export const insideOf = (file) => {
  const pieces = [];
  const bytes = Buffer.from(file);
  for (let at = 8; at < bytes.length; at += bytes.readUInt32BE(at) + 12) {
    if (bytes.toString('latin1', at + 4, at + 8) === 'IDAT') pieces.push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  }
  return new Uint8Array(Buffer.concat(pieces));
};
