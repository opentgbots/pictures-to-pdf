/**
 * The answer to a picture: how many pictures the bot has, with the two buttons.
 *
 * An album arrives as one message for each picture, perhaps all at the same time, and Telegram doesn't say how many there are. So
 * the bot answers the first one and then corrects the number in that answer, instead of writing ten answers.
 */

import { api, kv } from 'sdk';
import { ANSWERED, HOUR, MOST_PICTURES, countPictures, onlyOnce } from './collection.js';
import { keyboard } from './keyboard.js';

/**
 * What the bot says about so many pictures. Without pictures, the buttons would be useless, so they are left out.
 * @param {number} pictures
 * @param {object} texts all texts in the language of the owner, from language.js. The functions below need them only for this one
 */
export const answerFor = (pictures, texts) => (pictures === 0
  ? { text: texts.NOTES.empty }
  : { text: texts.status(pictures, MOST_PICTURES), reply_markup: keyboard(texts) });

/** Write the answer of a group, or correct it if there is one already. Returns the number that was counted. */
async function writeAnswer(chat, group, texts) {
  const name = `${ANSWERED}${group}`;
  const earlier = await kv.get(name);
  const pictures = await countPictures();
  // Nothing to say: either the number is right, or a PDF has just taken all pictures before we could answer.
  if (earlier ? earlier.pictures === pictures : pictures === 0) return pictures;

  let message = earlier?.message;
  if (message) {
    try {
      await api.editMessageText({ ...chat, message_id: message, ...answerFor(pictures, texts) });
    } catch (error) {
      // 429 means "too many calls". Then the number stays as it is until the next picture comes. That is better than an error.
      if (error.code === 429) return pictures;
      message = null; // for example because the owner has deleted the answer. Then they get a new one
    }
  }
  message ??= (await api.sendMessage({ ...chat, ...answerFor(pictures, texts) })).message_id;
  await kv.set(name, { message, pictures }, { ttl: HOUR });
  return pictures;
}

/**
 * Tell the owner how many pictures there are. Call this after a picture was saved.
 *
 * Only one message at a time may write the answer of a group. The others leave at once, because whoever is writing counts again
 * at the end and corrects the number if it has changed. So the last number is always the right one, with as few calls as possible.
 *
 * @param {{ chat_id: number }} chat
 * @param {string | number} group what the pictures that get one common answer share
 * @param {object} texts from language.js
 */
export async function showCount(chat, group, texts) {
  let shown;
  do {
    const wasFree = await onlyOnce(`showing:${group}`, async () => { shown = await writeAnswer(chat, group, texts); });
    if (!wasFree) return;
  } while (shown !== await countPictures());
}
