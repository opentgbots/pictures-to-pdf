/**
 * Reads what a PDF must know about a picture: its size, its colours, and which way is up.
 *
 * The trick that keeps this bot quick: a PDF can hold a JPEG file exactly as it is, and the compressed inside of most PNG files
 * too. So the bot never has to unpack a picture. It only reads the few facts at the beginning of the file.
 */

/** A picture that can't go into a PDF. `problem` is one of the names in PROBLEMS, see texts.js. */
export class PictureError extends Error {
  /** @param {'kind' | 'seeThrough' | 'damaged'} problem */
  constructor(problem) {
    super(`This picture can't be used: ${problem}`);
    this.problem = problem;
  }
}

/**
 * @typedef {object} Picture
 * @property {number} width as stored in the file, before turning
 * @property {number} height
 * @property {number} turn which way is up, from 1 to 8. See pdf.js
 * @property {string} format how the PDF must read the data, in the PDF's own words
 * @property {Uint8Array[]} data what goes into the PDF
 */

/** Make numbers of several bytes readable. A Uint8Array alone only gives single bytes. */
const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
/** A few bytes as letters, for the names of parts. */
const letters = (bytes) => String.fromCharCode(...bytes);

/**
 * Which way is up? Phones store a photo as the camera saw it, and add a note on how it has to be turned: a number from 1 to 8,
 * the "orientation". It stands in a small list of facts about the photo, called Exif.
 *
 * @param {Uint8Array} exif the list, from its first byte
 * @returns {number} 1, "leave it as it is", if there is no note or it makes no sense
 */
function readTurn(exif) {
  if (exif.length < 8) return 1;
  const view = viewOf(exif);
  const little = view.getUint16(0) === 0x4949; // there are two ways to write numbers: the smallest byte first, or last
  const list = view.getUint32(4, little); // where the list begins
  if (list + 2 > exif.length) return 1;
  const entries = view.getUint16(list, little);
  for (let i = 0; i < entries; i += 1) {
    const entry = list + 2 + i * 12; // every entry takes 12 bytes
    if (entry + 12 > exif.length) return 1;
    if (view.getUint16(entry, little) === 0x0112) { // the number of the entry "orientation"
      const turn = view.getUint16(entry + 8, little);
      return turn >= 1 && turn <= 8 ? turn : 1;
    }
  }
  return 1;
}

/** The PDF's words for one colour value per point (grey) and for three (red, green, blue). */
const COLOURS = { 1: '/DeviceGray', 3: '/DeviceRGB' };

/** @returns {Picture} */
function readJpeg(bytes) {
  const view = viewOf(bytes);
  let turn = 1;
  // A JPEG file is a row of parts. Each begins with the byte FF, a byte for its kind, and its length. We jump from one to the next.
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) break;
    const kind = bytes[at + 1];
    if (kind === 0xff) { at += 1; continue; } // files may contain more FF bytes than necessary, as filling
    const length = view.getUint16(at + 2);
    // C0 to CF describe the picture itself, except for C4, C8 and CC, which mean something else.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      const [bits, height, width, colours] = [bytes[at + 4], view.getUint16(at + 5), view.getUint16(at + 7), bytes[at + 9]];
      if (!width || !height) throw new PictureError('damaged');
      // PDF readers know the three usual ways of packing (C0, C1, C2) with 8 bits. The four colours of printing machines are left
      // out as well, because programs don't agree on whether they are stored upside down.
      if (kind > 0xc2 || bits !== 8 || !COLOURS[colours]) throw new PictureError('kind');
      return { width, height, turn, format: `/ColorSpace ${COLOURS[colours]} /BitsPerComponent 8 /Filter /DCTDecode`, data: [bytes] };
    }
    const content = bytes.subarray(at + 4, at + 2 + length);
    // The part E1 is used for Exif, but also for other things. Exif begins with its name and two empty bytes.
    if (kind === 0xe1 && letters(content.subarray(0, 4)) === 'Exif') turn = readTurn(content.subarray(6));
    at += 2 + length;
  }
  throw new PictureError('damaged');
}

/** @returns {Picture} */
function readPng(bytes) {
  const view = viewOf(bytes);
  const data = [];
  let head;
  let palette;
  let turn = 1;
  let complete = false;
  // A PNG file is a row of parts too. Each has its length, a name of four letters, its content and a checksum of 4 bytes.
  for (let at = 8; at + 12 <= bytes.length && !complete;) {
    const length = view.getUint32(at);
    const name = letters(bytes.subarray(at + 4, at + 8));
    const content = bytes.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR' && length === 13) {
      head = { width: view.getUint32(at + 8), height: view.getUint32(at + 12), bits: content[8], type: content[9], interlaced: content[12] };
    }
    if (name === 'PLTE') palette = content; // some PNG files have a list of up to 256 colours, and every point is a number in it
    if (name === 'tRNS') throw new PictureError('seeThrough'); // one colour, or some of the list, is see-through
    if (name === 'eXIf') turn = readTurn(content);
    if (name === 'IDAT') data.push(content);
    if (name === 'IEND') complete = true;
    at += length + 12;
  }
  if (!complete || !head?.width || !head.height || !data.length || (head.type === 3 && !palette)) throw new PictureError('damaged');
  // The types 4 and 6 store for each point how see-through it is. A PDF wants that separately, so the picture would have to be
  // unpacked and packed again. That takes far longer than the free plan of Cloudflare allows.
  if (head.type === 4 || head.type === 6) throw new PictureError('seeThrough');
  if (head.interlaced) throw new PictureError('kind'); // stored in seven rounds, from coarse to fine. PDF doesn't know that

  const colours = head.type === 2 ? 3 : 1;
  // For a list of colours, the PDF wants the number of the last one, and then all of them, written with the digits 0-9 and a-f.
  const space = head.type === 3
    ? `[/Indexed /DeviceRGB ${palette.length / 3 - 1} <${[...palette].map((byte) => byte.toString(16).padStart(2, '0')).join('')}>]`
    : COLOURS[colours];
  // PNG doesn't pack the points themselves but the differences to their neighbours. "Predictor 15" tells the PDF reader so.
  return {
    width: head.width,
    height: head.height,
    turn,
    format: `/ColorSpace ${space} /BitsPerComponent ${head.bits} /Filter /FlateDecode `
      + `/DecodeParms <</Predictor 15 /Colors ${colours} /BitsPerComponent ${head.bits} /Columns ${head.width}>>`,
    data,
  };
}

/**
 * Read a picture. We look at the file itself and not at its name, because names can be wrong.
 *
 * @param {Uint8Array} bytes the whole file
 * @returns {Picture}
 * @throws {PictureError} if it can't go into a PDF
 */
export function readPicture(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return readJpeg(bytes);
  if (bytes[0] === 0x89 && letters(bytes.subarray(1, 4)) === 'PNG') return readPng(bytes);
  throw new PictureError('kind');
}
