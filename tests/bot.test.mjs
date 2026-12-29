/** Tests for the bot. Run them with: npm test */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import { makePdf } from '../tgcloud/lib/pdf.js';
import { readPicture } from '../tgcloud/lib/pictures.js';
import { BUTTONS, CLEARED, NOTES, ONLY_PICTURES, PROBLEMS, status } from '../tgcloud/lib/texts.js';
import { calls, chat, failing, files, meanwhile, reset, stored } from './fake-sdk.mjs';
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
/** What the bot says about so many pictures. */
const has = (pictures) => status(pictures, MOST_PICTURES);
/** The newest text of the bot in the chat, as the owner sees it, after all corrections. */
const newest = () => [...chat.values()].at(-1);
/** How many answers of the bot are in the chat? */
const answers = () => chat.size;
const texts = (all) => all.filter(({ method }) => method === 'sendMessage').map(({ parameters }) => parameters.text);
const upTo = (most, from = 1) => Array.from({ length: most - from + 1 }, (_, i) => from + i);

// --- Collecting -----------------------------------------------------------------------------------------------------------------

test('greets the owner, and answers other commands in the same way', async () => {
  for (const text of ['/start', '/start abc', '/help']) {
    const [{ method, parameters }, ...more] = await during(() => write({ text }));
    assert.deepEqual([method, parameters.chat_id, more.length], ['sendMessage', 1, 0]);
    assert.match(parameters.text, /^Hello, Ann!.*pictures[^]*up to 20 pictures/);
  }
});

test('one photo becomes a PDF with one page, and the bot forgets it', async () => {
  assert.deepEqual(await during(() => write(photo(100))), [{ method: 'sendMessage', parameters: { chat_id: 1, text: has(1), reply_markup: KEYBOARD } }]);
  const all = await press('pdf');
  const { widths, pages, caption, keyboard } = pdfIn(all);
  assert.deepEqual([widths, caption, keyboard], [[100], 'Here is your PDF with 1 page.', undefined]);
  assert.deepEqual(pages[0].image.data, files.get('file100'), 'the JPEG file is inside, unchanged');
  assert.deepEqual(notes(all), [NOTES.working]);
  assert.equal(stored.size, 0);
  // Pressing the old button again does nothing.
  assert.deepEqual(await press('pdf'), [{ method: 'answerCallbackQuery', parameters: { callback_query_id: 'press', text: NOTES.empty } }]);
});

test('an album that arrives all at once, in any order, loses nothing and gets one answer with the right number', async () => {
  for (let round = 0; round < 40; round += 1) {
    reset();
    const album = upTo(10).map((i) => ({ message_id: 95 + i, media_group_id: '777', ...photo(100 + i) })); // the numbers go past 100
    const mixed = album.map((message) => [Math.random(), message]).sort(([a], [b]) => a - b).map(([, message]) => message);
    // Half of the rounds spread the album over some time, so that the answer has to be corrected again and again.
    const spread = round % 2 ? 30 : 0;
    const all = await during(() => Promise.all(mixed.map(async (message) => {
      await new Promise((done) => { setTimeout(done, Math.random() * spread); });
      await write(message);
    })));
    assert.deepEqual([answers(), newest().text, newest().reply_markup], [1, has(10), KEYBOARD]);
    assert.ok(all.length <= 10, 'never more calls than pictures');
    assert.deepEqual(pdfIn(await press('pdf')).widths, upTo(110, 101));
    assert.equal(stored.size, 0);
  }
});

test('pictures sent in the same second without an album get one answer too, and later ones their own', async () => {
  await Promise.all([1, 2, 3].map((i) => write({ date: 5000, ...photo(100 + i) })));
  assert.deepEqual([answers(), newest().text], [1, has(3)]);
  await write(photo(104));
  assert.deepEqual([...chat.values()].map(({ text }) => text), [has(3), has(4)]);
  assert.deepEqual(pdfIn(await press('pdf')).widths, upTo(104, 101));
});

test('a picture that arrives while the PDF is being made is not lost, and its answer has the right number', async () => {
  const album = (i) => ({ media_group_id: '777', ...photo(100 + i) });
  const seen = new Set();
  await write(album(1));
  for (let round = 2; round < 80; round += 1) {
    chat.clear();
    // The next picture of the same album arrives at some moment during the work.
    const all = await during(() => Promise.all([
      onPress({ id: 'press', from: { id: 1 }, data: 'pdf', message: { chat: { id: 1 } } }),
      new Promise((done) => { setTimeout(done, Math.random() * 25); }).then(() => write(album(round))),
    ]));
    const isIn = pdfIn(all).widths.includes(100 + round);
    seen.add(isIn);
    // If it is in the PDF, there may be an answer all the same, but it must not promise a picture that is gone.
    if (isIn) assert.ok([undefined, NOTES.empty].includes(newest()?.text), newest()?.text);
    else assert.deepEqual([newest().text, newest().reply_markup], [has(1), KEYBOARD]);
    assert.deepEqual([...stored.keys()].filter((name) => !/^(picture|answered):/.test(name)), []);
    if (isIn) await write(album(round + 100)); // so that the next round has something to work on
  }
  assert.equal(seen.size, 2, 'both cases happened');
});

test('a picture that arrives while the PDF is being sent is counted without the ones in the PDF', async () => {
  for (const width of [101, 102]) await write(photo(width));
  // The PDF is on its way, so the first two pictures aren't forgotten yet. The answer to the third counts all three at first.
  let first;
  meanwhile.set('sendDocument', async () => { await write(photo(103)); first = newest().text; });
  assert.deepEqual(pdfIn(await press('pdf')).widths, [101, 102]);
  assert.deepEqual([first, newest().text, newest().reply_markup], [has(3), has(1), KEYBOARD]);
  meanwhile.clear();
  assert.deepEqual(pdfIn(await press('pdf')).widths, [103]);
});

test('if the answer can\'t be corrected, the bot goes on', async () => {
  const album = (i) => write({ media_group_id: '777', ...photo(100 + i) });
  await album(1);
  // Too many calls: the number is wrong for a moment, and the next picture corrects it.
  failing.set('editMessageText', Object.assign(new Error('Too Many Requests'), { code: 429 }));
  await album(2);
  assert.deepEqual([answers(), newest().text], [1, has(1)]);
  failing.clear();
  await album(3);
  assert.deepEqual([answers(), newest().text], [1, has(3)]);
  // The owner has deleted the answer: they get a new one.
  failing.set('editMessageText', Object.assign(new Error('message to edit not found'), { code: 400 }));
  await album(4);
  assert.deepEqual([answers(), newest().text], [2, has(4)]);
  assert.deepEqual(pdfIn(await press('pdf')).widths, upTo(104, 101));
});

test('says how many pictures are waiting when somebody writes something else', async () => {
  assert.deepEqual(await during(() => write({ text: 'hello' })), [{ method: 'sendMessage', parameters: { chat_id: 1, text: ONLY_PICTURES } }]);
  await write(photo(100));
  assert.deepEqual(await during(() => write({ sticker: {} })), [{ method: 'sendMessage', parameters: { chat_id: 1, text: has(1), reply_markup: KEYBOARD } }]);
  assert.match(has(1), /^I have 1 of 20 pictures\. Send me more/);
  assert.match(has(20), /^I have 20 of 20 pictures, and I can't take more/);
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

test('takes the first 20 pictures, however many arrive at once, and says that the others are left out', async () => {
  // Three albums, 27 pictures, all at the same time and in any order.
  for (let round = 0; round < 15; round += 1) {
    reset();
    const albums = upTo(27).map((i) => ({ message_id: 90 + i, media_group_id: `album${Math.ceil(i / 10)}`, ...photo(100 + i) }));
    await Promise.all(albums.sort(() => Math.random() - 0.5).map(write));
    assert.equal(answers(), 3);
    assert.equal(newest().text, has(20));
    const all = await press('pdf');
    // Cloudflare allows 50 calls for each message, and every picture takes two of them.
    assert.ok(all.length + MOST_PICTURES <= 50);
    const { widths, keyboard, caption } = pdfIn(all);
    assert.deepEqual([widths, keyboard, caption], [upTo(120, 101), undefined, 'Here is your PDF with 20 pages.']);
    assert.equal(stored.size, 0);
  }
  await write(photo(200)); // after the PDF, there is room again
  assert.equal(newest().text, has(1));
});

test('one PDF holds up to 5 MB', async () => {
  const size = Math.floor(MOST_BYTES / 2);
  for (const width of [101, 102, 103]) await write(photo(width, { size }));
  const first = pdfIn(await press('pdf'));
  assert.deepEqual([first.widths, first.keyboard], [[101, 102], KEYBOARD]);
  assert.match(first.caption, /with 2 pages\.\n\nNot all your pictures fit/);
  const second = pdfIn(await press('pdf'));
  assert.deepEqual([second.widths, second.keyboard, second.caption], [[103], undefined, 'Here is your PDF with 1 page.']);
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
  assert.deepEqual(texts(await during(() => write(file(jpeg({ size: MOST_BYTES }))))), [has(1)]);
});

test('an unsuitable file in an album doesn\'t disturb the others', async () => {
  const album = [file(jpeg({ width: 101 })), file(png({ type: 6 })), file(jpeg({ width: 103 }))];
  await Promise.all(album.map((message) => write({ media_group_id: '8', ...message })));
  assert.deepEqual([...chat.values()].map(({ text }) => text).sort(), [has(2), PROBLEMS.seeThrough].sort());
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
  const all = await during(() => Promise.all([1, 2, 3].map((id) => onPress({ id, from: { id: 1 }, data: 'pdf', message: { chat: { id: 1 } } }))));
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
