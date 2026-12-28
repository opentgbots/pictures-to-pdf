/**
 * Remembers which pictures are waiting for the next PDF.
 *
 * An album arrives as one message for each picture, perhaps all at the same time. If there were one list that every message adds
 * itself to, two messages could read the same list, and one picture would get lost. So every picture has an entry of its own, and
 * nothing is ever read before it is written.
 *
 * The name of an entry contains the number of its message. Telegram numbers the messages of a chat in their order, and the storage
 * returns its entries in alphabetical order. So the pictures are always in the order of the chat, however they arrived.
 */

import { kv } from 'sdk';

/** What one PDF can hold. See "Limits" in README.md for the reasons. */
export const MOST_PICTURES = 20;
export const MOST_BYTES = 5 * 1024 * 1024;

const PICTURE = 'picture:';
const ANSWERED = 'answered:';
const WORKING = 'working';

/** Entries that nobody uses disappear by themselves. In seconds. */
const WEEK = 7 * 24 * 60 * 60;
const HOUR = 60 * 60;
const MINUTE = 60;

/** Message 12 becomes "picture:0000000012". Without the zeros, 12 would come before 9 in alphabetical order. */
const keyOf = (messageId) => PICTURE + String(messageId).padStart(10, '0');

/**
 * Add a picture.
 *
 * @param {number} messageId the number of its message
 * @param {{ file: string, size: number }} picture Telegram's name for the file (file_id), and its size in bytes
 */
export const addPicture = (messageId, picture) => kv.set(keyOf(messageId), picture, { ttl: WEEK });

/**
 * Is this the first picture of a group that arrives? Then the bot answers it, and stays quiet for the others. The storage lets
 * only one message create an entry, so exactly one is the first, even if all arrive at the same time.
 *
 * @param {string | number} group what the pictures have in common
 * @returns {Promise<boolean>}
 */
export const isFirstOf = (group) => kv.add(`${ANSWERED}${group}`, 1, { ttl: HOUR });

/** Read all names that begin like this. The storage gives them in pages. */
async function namesOf(prefix) {
  const names = [];
  let cursor = null;
  do {
    const page = await kv.list({ prefix, limit: 1000, cursor });
    names.push(...page.keys);
    cursor = page.cursor;
  } while (cursor !== null);
  return names;
}

/** How many pictures are waiting? */
export const countPictures = async () => (await namesOf(PICTURE)).length;

/** Forget these entries. */
export const forget = (names) => Promise.all(names.map((name) => kv.delete(name)));

/**
 * Forget which groups were answered.
 *
 * This must happen before the pictures are read. A picture that arrives too late for this PDF is then the first of its group again,
 * so it gets an answer with a button, and nobody overlooks it.
 */
export const forgetAnswered = async () => forget(await namesOf(ANSWERED));

/** Forget everything that was collected. */
export const forgetAll = async () => {
  await forgetAnswered();
  await forget(await namesOf(PICTURE));
};

/**
 * Choose the pictures for the next PDF: from the beginning, as many as it can hold.
 *
 * @returns {Promise<{ pictures: { name: string, file: string }[], more: boolean }>} `more` is true if others have to wait
 */
export async function nextPictures() {
  const { entries } = await kv.entries({ prefix: PICTURE, limit: MOST_PICTURES + 1 }); // one more, to see whether others wait
  const pictures = [];
  let bytes = 0;
  for (const [name, { file, size }] of entries) {
    bytes += size;
    // A single picture is never larger than a PDF may be, so there is always at least one.
    if (pictures.length === MOST_PICTURES || (pictures.length > 0 && bytes > MOST_BYTES)) break;
    pictures.push({ name, file });
  }
  return { pictures, more: pictures.length < entries.length };
}

/**
 * Do some work, but never twice at the same time. People press a button again if nothing happens at once.
 *
 * If the work is cut off, nobody takes the sign away. It then disappears by itself after a minute.
 *
 * @param {() => Promise<void>} work
 * @returns {Promise<boolean>} false if the same work is already going on. Then nothing was done
 */
export async function onlyOnce(work) {
  if (!(await kv.add(WORKING, 1, { ttl: MINUTE }))) return false;
  try {
    await work();
  } finally {
    await kv.delete(WORKING);
  }
  return true;
}
