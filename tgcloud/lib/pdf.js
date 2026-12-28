/** Writes a PDF file with one picture on each page, without any library. */

/** The long side of a page of A4, in the PDF's unit of 1/72 inch. */
const LONG_SIDE = 842;

/** Turn a text into bytes. Everything we write around the pictures consists of plain letters, which take one byte each. */
function ascii(text) {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** Put pieces of bytes together. */
function join(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/**
 * How to draw a picture so that it is the right way up, for each of the eight notes that a phone can leave.
 *
 * A PDF draws every picture as a square with sides of length 1. Six numbers say where it goes on the page: the first two where its
 * lower edge points to, the next two where its left edge points to, and the last two where its lower left corner is. `w` and `h`
 * are the width and the height of the page. The even numbers up to 4, and 5 and 7, are mirrored; some selfies are stored like that.
 */
const DRAW = {
  1: (w, h) => [w, 0, 0, h, 0, 0], // as it is
  2: (w, h) => [-w, 0, 0, h, w, 0], // mirrored
  3: (w, h) => [-w, 0, 0, -h, w, h], // upside down
  4: (w, h) => [w, 0, 0, -h, 0, h], // upside down and mirrored
  5: (w, h) => [0, -h, -w, 0, w, h], // on its side and mirrored
  6: (w, h) => [0, -h, w, 0, 0, h], // on its side: the phone was held upright
  7: (w, h) => [0, h, w, 0, 0, 0], // on its other side and mirrored
  8: (w, h) => [0, h, -w, 0, w, 0], // on its other side
};

/**
 * Make a PDF with one picture on each page. Every page has the shape of its picture.
 *
 * @param {import('./pictures.js').Picture[]} pictures from readPicture, in the order of the pages. At least one
 * @returns {Uint8Array} the file
 */
export function makePdf(pictures) {
  // A PDF is a list of numbered objects, followed by a table that says at which byte each object begins. An object refers to
  // another one by its number, as in "2 0 R". The first two are written at the end, when all pages are known.
  const objects = [null, null];
  /** Add an object and return its number. `fields` describe it. If there is `data`, it is part of the object. */
  const add = (fields, data) => objects.push(data
    ? [ascii(`<<${fields} /Length ${data.reduce((sum, part) => sum + part.length, 0)}>>\nstream\n`), ...data, ascii('\nendstream')]
    : [ascii(`<<${fields}>>`)]);

  const pages = pictures.map(({ width, height, turn, format, data }) => {
    // From 5 on, the picture lies on its side. Then its height becomes the width of the page.
    const [wide, high] = turn >= 5 ? [height, width] : [width, height];
    const scale = LONG_SIDE / Math.max(wide, high);
    // Two digits after the point are exact enough: that is less than a hundredth of a millimetre. A very narrow picture must not
    // end up with a side of zero.
    const [w, h] = [wide, high].map((side) => Math.max(1, Number((side * scale).toFixed(2))));
    const image = add(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} ${format}`, data);
    const drawing = add('', [ascii(`${DRAW[turn](w, h).join(' ')} cm /P Do`)]); // "at this place, draw P"
    return add(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources <</XObject <</P ${image} 0 R>>>> /Contents ${drawing} 0 R`);
  });
  objects[0] = [ascii('<</Type /Catalog /Pages 2 0 R>>')];
  objects[1] = [ascii(`<</Type /Pages /Count ${pages.length} /Kids [${pages.map((page) => `${page} 0 R`).join(' ')}]>>`)];

  // PDF 1.5 is the first version that allows PNG pictures with 16 bits. The second line has four bytes above 127. They tell other
  // programs that this file isn't plain text.
  const parts = [ascii('%PDF-1.5\n%'), Uint8Array.of(0xe2, 0xe3, 0xcf, 0xd3, 10)];
  let at = parts[0].length + parts[1].length;
  const begins = objects.map((content, i) => {
    const begin = at;
    for (const part of [ascii(`${i + 1} 0 obj\n`), ...content, ascii('\nendobj\n')]) { parts.push(part); at += part.length; }
    return begin;
  });
  // The table. Every line must be exactly 20 bytes long, so there is a space before the end of each line.
  const table = begins.map((begin) => `${String(begin).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(ascii(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}`
    + `trailer\n<</Size ${objects.length + 1} /Root 1 0 R>>\nstartxref\n${at}\n%%EOF\n`));
  return join(parts);
}
