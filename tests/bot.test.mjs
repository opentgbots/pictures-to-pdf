/** Tests for the bot. Run them with: npm test */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import { makePdf } from '../tgcloud/lib/pdf.js';
import { readPicture } from '../tgcloud/lib/pictures.js';
import { BUTTONS, CLEARED, COLLECTED, NOTES, PROBLEMS, waiting } from '../tgcloud/lib/texts.js';
import { calls, failing, files, reset, stored } from './fake-sdk.mjs';
import { exif, insideOf, jpeg, png, turned } from './make-pictures.mjs';
import { readPdf } from './read-pdf.mjs';

// The bot imports 'sdk', which doesn't exist on this computer. This tells Node to use our stand-in instead.
registerHooks({
  resolve: (name, context, next) => next(name === 'sdk' ? new URL('./fake-sdk.mjs', import.meta.url).href : name, context),
});
// These have to be loaded after that, so they can't be normal import lines at the top.
const { default: onMessage } = await import('../tgcloud/handlers/message.js');
const { default: onPress } = await import('../tgcloud/handlers/callback_query.js');
const { MOST_BYTES, MOST_PICTURES } = await import('../tgcloud/lib/collection.js');

const KEYBOARD = { inline_keyboard: [[{ text: BUTTONS.pdf, callback_data: 'pdf' }], [{ text: BUTTONS.clear, callback_data: 'clear' }]] };
let last; // the number of the last message, so that each one gets its own, as from Telegram
beforeEach(() => { reset(); last = 7; }); // from 8 on, so that the step from 9 to 10 is always among them

/** Do something, and return the calls that the bot made meanwhile. */
async function during(work) {
  calls.length = 0;
  await work();
  return [...calls];
}
/** Send the bot a message from Ann. Every message has its own second, unless `content` says something else. */
const write = (content) => {
  last += 1;
  return onMessage({ message_id: last, date: 1000 + last, from: { id: 1, first_name: 'Ann' }, chat: { id: 1, type: 'private' }, ...content });
};
/** Press a button. */
const press = (data) => during(() => onPress({ id: 'press', from: { id: 1 }, data, message: { message_id: 3, chat: { id: 1, type: 'private' } } }));

/** Make a file that "Telegram" knows. Its width tells the pictures apart in the PDF. */
function upload(width, options) {
  const bytes = jpeg({ width, height: 30, ...options });
  files.set(`file${width}`, bytes);
  return { file_id: `file${width}`, file_size: bytes.length };
}
/** A message with a photo. Telegram offers several sizes; only the largest is a file that exists here. */
const photo = (width, options) => ({
  photo: [{ file_id: 'small', width: 9, height: 3, file_size: 5 }, { ...upload(width, options), width, height: 30 }, { file_id: 'middle', width: 19, height: 6, file_size: 9 }],
});
/** A message with a picture as a file. */
const file = (bytes, size = bytes.length) => {
  const id = `document${files.size}`;
  files.set(id, bytes);
  return { document: { file_id: id, file_size: size, file_name: 'any.name' } };
};
/** The answer with the PDF: its pages, its caption and its buttons. */
function pdfIn(all) {
  const [{ parameters }, ...others] = all.filter(({ method }) => method === 'sendDocument');
  assert.equal(others.length, 0);
  assert.equal(parameters.chat_id, 1);
  assert.deepEqual([parameters.document.name, parameters.document.type], ['pictures.pdf', 'application/pdf']);
  assert.ok(parameters.caption.length <= 1024, 'Telegram allows no longer caption');
  const pages = readPdf(parameters.document.bytes);
  return { pages, widths: pages.map(({ image }) => Number(image.fields.match(/\/Width (\d+)/)[1])), caption: parameters.caption, keyboard: parameters.reply_markup };
}
const notes = (all) => all.filter(({ method }) => method === 'answerCallbackQuery').map(({ parameters }) => parameters.text);
const texts = (all) => all.filter(({ method }) => method === 'sendMessage').map(({ parameters }) => parameters.text);
const upTo = (most, from = 1) => Array.from({ length: most - from + 1 }, (_, i) => from + i);

// --- Collecting -----------------------------------------------------------------------------------------------------------------

test('greets the owner, and answers other commands in the same way', async () => {
  for (const text of ['/start', '/start abc', '/help']) {
    const [{ method, parameters }, ...more] = await during(() => write({ text }));
    assert.deepEqual([method, parameters.chat_id, more.length], ['sendMessage', 1, 0]);
    assert.match(parameters.text, /^Hello, Ann!.*pictures/);
  }
});

test('one photo becomes a PDF with one page, and the bot forgets it', async () => {
  assert.deepEqual(await during(() => write(photo(100))), [{ method: 'sendMessage', parameters: { chat_id: 1, text: COLLECTED, reply_markup: KEYBOARD } }]);
  const all = await press('pdf');
  const { widths, pages, caption, keyboard } = pdfIn(all);
  assert.deepEqual([widths, caption, keyboard], [[100], 'Here is your PDF with 1 page.', undefined]);
  assert.deepEqual(pages[0].image.data, files.get('file100'), 'the JPEG file is inside, unchanged');
  assert.deepEqual(notes(all), [NOTES.working]);
  assert.equal(stored.size, 0);
  // Pressing the old button again does nothing.
  assert.deepEqual(await press('pdf'), [{ method: 'answerCallbackQuery', parameters: { callback_query_id: 'press', text: NOTES.empty } }]);
});

test('an album that arrives all at once, in any order, loses nothing and gets one answer', async () => {
  for (let round = 0; round < 30; round += 1) {
    reset();
    const album = upTo(10).map((i) => ({ message_id: 95 + i, media_group_id: '777', ...photo(100 + i) })); // the numbers go past 100
    const mixed = album.map((message) => [Math.random(), message]).sort(([a], [b]) => a - b).map(([, message]) => message);
    const answers = await during(() => Promise.all(mixed.map(write)));
    assert.deepEqual(texts(answers), [COLLECTED]);
    assert.deepEqual(pdfIn(await press('pdf')).widths, upTo(110, 101));
    assert.equal(stored.size, 0);
  }
});

test('pictures sent in the same second without an album get one answer too, and later ones their own', async () => {
  const together = await during(() => Promise.all([1, 2, 3].map((i) => write({ date: 5000, ...photo(100 + i) }))));
  assert.deepEqual(texts(together), [COLLECTED]);
  assert.deepEqual(texts(await during(() => write(photo(104)))), [COLLECTED]);
  assert.deepEqual(pdfIn(await press('pdf')).widths, upTo(104, 101));
});

test('a picture that arrives while the PDF is being made is not lost, and gets an answer', async () => {
  const album = (i) => ({ media_group_id: '777', ...photo(100 + i) });
  await write(album(1));
  for (let round = 2; round < 40; round += 1) {
    // The next picture of the same album arrives at some moment during the work.
    const all = await during(() => Promise.all([
      onPress({ id: 'press', data: 'pdf', message: { chat: { id: 1 } } }),
      new Promise((done) => { setTimeout(done, Math.random() * 12); }).then(() => write(album(round))),
    ]));
    const { widths } = pdfIn(all);
    const isIn = widths.includes(100 + round);
    if (isIn) await write(album(round + 100)); // so that the next round has something to work on
    else assert.deepEqual(texts(all), [COLLECTED], 'the late picture has an answer with a button');
    assert.equal([...stored.keys()].filter((name) => name.startsWith('picture:')).length, 1);
  }
});

test('says how many pictures are waiting when somebody writes something else', async () => {
  assert.deepEqual(await during(() => write({ text: 'hello' })), [{ method: 'sendMessage', parameters: { chat_id: 1, text: waiting(0) } }]);
  await write(photo(100));
  assert.deepEqual(await during(() => write({ sticker: {} })), [{ method: 'sendMessage', parameters: { chat_id: 1, text: waiting(1), reply_markup: KEYBOARD } }]);
  assert.match(waiting(1), /1 picture from/);
  assert.match(waiting(2), /2 pictures from/);
});

test('"Start again" forgets everything', async () => {
  for (let i = 1; i <= 25; i += 1) await write(photo(100 + i));
  const all = await press('clear');
  assert.deepEqual([texts(all), notes(all), stored.size], [[CLEARED], [undefined], 0]);
  assert.deepEqual(notes(await press('pdf')), [NOTES.empty]);
});

test('forgets pictures after a week, even if the button is never pressed', async () => {
  await write(photo(100));
  assert.deepEqual([...stored.values()].map(({ ttl }) => ttl), [7 * 24 * 60 * 60, 60 * 60]);
});

// --- Limits and unsuitable pictures ----------------------------------------------------------------------------------------------

test('more than 20 pictures become several PDFs, and none is lost', async () => {
  for (let i = 1; i <= 2 * MOST_PICTURES + 1; i += 1) await write(photo(100 + i));
  const first = await press('pdf');
  // Telegram's side of the limit: Cloudflare allows 50 calls for each message, and every picture takes two of them.
  assert.ok(first.length + MOST_PICTURES <= 50);
  assert.deepEqual([pdfIn(first).widths, pdfIn(first).keyboard], [upTo(120, 101), KEYBOARD]);
  assert.match(pdfIn(first).caption, /with 20 pages\.\n\nNot all your pictures fit/);
  const second = pdfIn(await press('pdf'));
  assert.deepEqual([second.widths, second.keyboard], [upTo(140, 121), KEYBOARD]);
  const third = pdfIn(await press('pdf'));
  assert.deepEqual([third.widths, third.keyboard, third.caption], [[141], undefined, 'Here is your PDF with 1 page.']);
});

test('one PDF holds up to 5 MB', async () => {
  const size = Math.floor(MOST_BYTES / 2);
  for (const width of [101, 102, 103]) await write(photo(width, { size }));
  assert.deepEqual(pdfIn(await press('pdf')).widths, [101, 102]);
  assert.deepEqual(pdfIn(await press('pdf')).widths, [103]);
  // If Telegram doesn't tell the size of a picture, it gets a PDF of its own.
  await write(photo(104));
  const unknown = photo(105);
  for (const one of unknown.photo) delete one.file_size;
  await write(unknown);
  assert.deepEqual([pdfIn(await press('pdf')).widths, pdfIn(await press('pdf')).widths], [[104], [105]]);
});

test('says at once, and in plain words, why a file can\'t be used', async () => {
  const heic = new Uint8Array(Buffer.from('\0\0\0\x18ftypheic'));
  const cases = [
    [png({ type: 6 }), 'seeThrough'], [png({ type: 4 }), 'seeThrough'], [png({ extra: [['tRNS', Buffer.alloc(6)]] }), 'seeThrough'],
    [heic, 'kind'], [new Uint8Array(0), 'kind'], [new Uint8Array(Buffer.from('%PDF-1.4')), 'kind'], [png({ interlaced: 1 }), 'kind'],
    [jpeg({ colours: 4 }), 'kind'], [jpeg({ bits: 12, kind: 0xc1 }), 'kind'], [jpeg({ kind: 0xc3 }), 'kind'],
    [jpeg().subarray(0, 12), 'damaged'], [jpeg({ height: 0 }), 'damaged'], [png({ complete: false }), 'damaged'],
    [png({ width: 0 }), 'damaged'], [png({ type: 3 }), 'damaged'], [png().subarray(0, 60), 'damaged'],
  ];
  for (const [bytes, problem] of cases) {
    const all = await during(() => write(file(bytes)));
    assert.deepEqual(all.slice(1), [{
      method: 'sendMessage', parameters: { chat_id: 1, text: PROBLEMS[problem], reply_parameters: { message_id: last, allow_sending_without_reply: true } },
    }], problem);
  }
  assert.equal(stored.size, 0);
});

test('a file that is too large isn\'t even fetched', async () => {
  const all = await during(() => write(file(jpeg(), MOST_BYTES + 1)));
  assert.deepEqual([all.length, texts(all)], [1, [PROBLEMS.large]]);
  assert.deepEqual(texts(await during(() => write(file(jpeg({ size: MOST_BYTES }))))), [COLLECTED]);
});

test('an unsuitable file in an album doesn\'t disturb the others', async () => {
  const album = [file(jpeg({ width: 101 })), file(png({ type: 6 })), file(jpeg({ width: 103 }))];
  const all = await during(() => Promise.all(album.map((message) => write({ media_group_id: '8', ...message }))));
  assert.deepEqual(texts(all).sort(), [COLLECTED, PROBLEMS.seeThrough].sort());
  assert.deepEqual(pdfIn(await press('pdf')).widths, [101, 103]);
});

test('a photo that can\'t be read is left out, and isn\'t in the way later', async () => {
  for (const width of [101, 102, 103]) await write(photo(width));
  files.set('file102', new Uint8Array(5));
  const { widths, caption } = pdfIn(await press('pdf'));
  assert.deepEqual(widths, [101, 103]);
  assert.match(caption, /leave out 1 picture /);
  await write(photo(104));
  files.set('file104', new Uint8Array(5));
  assert.deepEqual(texts(await press('pdf')), [PROBLEMS.allDamaged]);
  assert.equal(stored.size, 0);
});

// --- When something goes wrong ---------------------------------------------------------------------------------------------------

test('if the PDF can\'t be sent or a picture can\'t be fetched, nothing is forgotten', async () => {
  for (const width of [101, 102]) await write(photo(width));
  for (const method of ['sendDocument', 'getFileContent']) {
    failing.set(method, new Error('offline'));
    await assert.rejects(press('pdf'), /offline/); // the shared code tells the owner that something went wrong
    failing.clear();
  }
  // An answer to the press that comes too late is no problem at all.
  failing.set('answerCallbackQuery', new Error('query is too old'));
  assert.deepEqual(pdfIn(await press('pdf')).widths, [101, 102]);
});

test('pressing the button twice makes one PDF', async () => {
  await write(photo(100));
  const all = await during(() => Promise.all([1, 2, 3].map((id) => onPress({ id, data: 'pdf', message: { chat: { id: 1 } } }))));
  assert.deepEqual(pdfIn(all).widths, [100]);
  assert.deepEqual(notes(all).sort(), [NOTES.busy, NOTES.busy, NOTES.working].sort());
});

// --- The PDF itself --------------------------------------------------------------------------------------------------------------

/** Where the first point of the file and the end of its first row belong, from 0 to 1 and from the upper left corner. This is the
 *  definition of the eight numbers in the Exif standard, for example 6: the first row is the right side, and it begins at the top. */
const TURNS = {
  1: [[0, 0], [1, 0]], 2: [[1, 0], [0, 0]], 3: [[1, 1], [0, 1]], 4: [[0, 1], [1, 1]],
  5: [[0, 0], [0, 1]], 6: [[1, 0], [1, 1]], 7: [[1, 1], [1, 0]], 8: [[0, 1], [0, 0]],
};

test('every page is the right way up, whichever way the phone was held', () => {
  const near = (actual, expected) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6, `${actual} is not ${expected}`));
  for (const [turn, [first, along]] of Object.entries(TURNS)) {
    const sources = [jpeg(turned(Number(turn))), jpeg(turned(Number(turn), true)), png({ width: 40, height: 30, extra: [['eXIf', exif(Number(turn))]] })];
    for (const source of sources) {
      const [{ width, height, place }] = readPdf(makePdf([readPicture(source)]));
      near(place(0, 0), first);
      near(place(1, 0), along);
      // The opposite corner is then fixed as well, and the page has the shape of the turned picture.
      near(place(1, 1), first.map((value) => 1 - value));
      assert.deepEqual([width, height], Number(turn) >= 5 ? [631.5, 842] : [842, 631.5]);
    }
  }
});

test('a missing or senseless note about turning leaves the picture as it is', () => {
  const broken = [{ facts: [Buffer.from('http://ns.adobe.com/xap/1.0/\0<x/>')] }, turned(0), turned(9),
    { facts: [turned(6).facts[0].subarray(0, 20)] }, { facts: [turned(6).facts[0].subarray(0, 30)] }, { facts: [Buffer.from('Exif\0\0')] }];
  for (const options of broken) assert.equal(readPicture(jpeg(options)).turn, 1);
  // Other facts after the note don't change it.
  assert.equal(readPicture(jpeg({ facts: [...turned(6).facts, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x/>')] })).turn, 6);
});

test('PNG files go in with their packed inside unchanged', () => {
  const list = Buffer.from([255, 0, 0, 0, 255, 0, 1, 2, 3]);
  const cases = [
    [png(), '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms <</Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns 4>>'],
    [png({ type: 0, bits: 16 }), '/ColorSpace /DeviceGray /BitsPerComponent 16 /Filter /FlateDecode /DecodeParms <</Predictor 15 /Colors 1 /BitsPerComponent 16 /Columns 4>>'],
    [png({ type: 3, bits: 2, extra: [['PLTE', list]] }), '/ColorSpace [/Indexed /DeviceRGB 2 <ff000000ff00010203>] /BitsPerComponent 2 /Filter /FlateDecode /DecodeParms <</Predictor 15 /Colors 1 /BitsPerComponent 2 /Columns 4>>'],
  ];
  for (const [source, format] of cases) {
    const [{ image }] = readPdf(makePdf([readPicture(source)]));
    assert.ok(image.fields.includes(format), image.fields);
    assert.deepEqual(image.data, insideOf(source));
  }
});

test('grey photos and very narrow pictures work too', () => {
  const [grey, narrow] = readPdf(makePdf([jpeg({ colours: 1, kind: 0xc2 }), jpeg({ width: 1, height: 60000 })].map(readPicture)));
  assert.match(grey.image.fields, /\/DeviceGray/);
  assert.deepEqual([narrow.width, narrow.height], [1, 842]);
});
