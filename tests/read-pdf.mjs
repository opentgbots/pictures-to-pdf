/**
 * Reads the PDF files of this bot back, as strictly as possible: every object must stand exactly where the table says, and every
 * piece of data must be exactly as long as it claims. It knows only the few things that our files contain.
 */

import assert from 'node:assert/strict';

/**
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number, image: { fields: string, data: Uint8Array }, place: (right: number, down: number) => number[] }[]}
 *   the pages. `place` says where a point of the stored picture appears on the page. Both are measured from the upper left corner,
 *   from 0 to 1. So place(0, 0) is where the first point of the file ends up
 */
export function readPdf(bytes) {
  const text = Buffer.from(bytes).toString('latin1'); // one letter for each byte, so that positions stay the same
  assert.match(text, /^%PDF-1\.5\n%[\x80-\xff]{4}\n/);
  const table = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  const [, count, lines] = text.slice(table).match(/^xref\n0 (\d+)\n((?:.{19}\n)+)trailer\n<<\/Size \1 \/Root 1 0 R>>\n/);
  const rows = lines.match(/.{19}\n/g);
  assert.equal(rows.length, Number(count));
  assert.equal(rows[0], '0000000000 65535 f \n');

  let end = 15; // every object must begin where the one before ended, so that there is nothing between them
  const objects = rows.slice(1).map((row, i) => {
    const at = Number(row.match(/^(\d{10}) 00000 n \n$/)[1]);
    assert.equal(at, end);
    const [head, fields] = text.slice(at).match(/^(?:\d+ 0 obj\n)<<(.*)>>\n/);
    assert.ok(head.startsWith(`${i + 1} 0 obj\n`));
    end = at + head.length;
    let data;
    const length = fields.match(/\/Length (\d+)$/)?.[1];
    if (length !== undefined) {
      assert.equal(text.slice(end, end + 7), 'stream\n');
      data = bytes.slice(end + 7, end + 7 + Number(length));
      end += 7 + Number(length);
      assert.equal(text.slice(end, end + 11), '\nendstream\n');
      end += 11;
    }
    assert.equal(text.slice(end, end + 7), 'endobj\n');
    end += 7;
    return { fields, data };
  });
  assert.equal(end, table);

  /** Follow a reference such as "/Parent 2 0 R". */
  const follow = (fields, name) => objects[Number(fields.match(new RegExp(`${name} (\\d+) 0 R`))[1]) - 1];
  const list = follow(objects[0].fields, '/Pages').fields;
  const kids = [...list.match(/\/Kids \[(.*)\]/)[1].matchAll(/(\d+) 0 R/g)].map(([, number]) => objects[Number(number) - 1]);
  assert.equal(kids.length, Number(list.match(/\/Count (\d+)/)[1]));
  return kids.map(({ fields }) => {
    assert.equal(follow(fields, '/Parent').fields, list);
    const [width, height] = fields.match(/\/MediaBox \[0 0 (\S+) (\S+)\]/).slice(1).map(Number);
    const drawing = Buffer.from(follow(fields, '/Contents').data).toString('latin1');
    const [a, b, c, d, e, f] = drawing.match(/^(\S+) (\S+) (\S+) (\S+) (\S+) (\S+) cm \/P Do$/).slice(1).map(Number);
    return {
      width,
      height,
      image: follow(fields, '/P'),
      // A PDF measures from the lower left corner upwards, so "down" is turned round before and after. This is the rule from the
      // PDF standard: x' = a x + c y + e, and y' = b x + d y + f.
      place: (right, down) => [(a * right + c * (1 - down) + e) / width, 1 - (b * right + d * (1 - down) + f) / height],
    };
  });
}
