/**
 * Runs when the owner presses one of the two buttons: "Make the PDF" or "Start again".
 *
 * As with messages, the app has already checked that it is the owner.
 */

// `sdk` is provided by the place where the bot runs. `api` talks to Telegram, `InputFile` holds a file that we want to send.
import { api, InputFile } from 'sdk';
import { answeredGroups, forget, forgetAll, forgetAnswered, nextPictures, onlyOnce } from '../lib/collection.js';
import { keyboard } from '../lib/keyboard.js';
import { textsFor } from '../lib/language.js';
import { makePdf } from '../lib/pdf.js';
import { PictureError, readPicture } from '../lib/pictures.js';
import { showCount } from '../lib/status.js';

/** Read a picture, or return null if it can't be used. */
function readOrNull(bytes) {
  try {
    return readPicture(bytes);
  } catch (error) {
    if (error instanceof PictureError) return null;
    throw error;
  }
}

/** Make the PDF from the pictures that are waiting, send it, and forget them. `note` shows a short text for a moment. */
async function sendPdf(chat, note, texts) {
  const { NOTES, PROBLEMS, caption } = texts;
  await forgetAnswered();
  const { pictures, more } = await nextPictures();
  if (pictures.length === 0) {
    await note(NOTES.empty);
    return;
  }
  await note(NOTES.working);

  // Fetch all at the same time. `Promise.all` keeps their order, whichever is ready first.
  const files = await Promise.all(pictures.map(({ file }) => api.getFileContent(file)));
  // Files were checked when they arrived, and photos come from Telegram. If one can't be read all the same, the others must not
  // suffer from it, today and at every later attempt.
  const usable = files.map(readOrNull).filter(Boolean);
  const left = files.length - usable.length;
  const others = more && { reply_markup: keyboard(texts) };
  if (usable.length === 0) await api.sendMessage({ ...chat, text: PROBLEMS.allDamaged, ...others });
  else {
    await api.sendDocument({
      ...chat,
      document: new InputFile(makePdf(usable), 'pictures.pdf', { type: 'application/pdf' }),
      caption: caption({ pages: usable.length, left, more }),
      ...others,
    });
  }
  // Only now, when the PDF has arrived. If something fails before, the owner can press the button again. We forget exactly the
  // pictures that were in it: others may have arrived in the meantime.
  await forget(pictures.map(({ name }) => name));
  // Pictures that arrived in the meantime were counted together with the ones that are now gone. So their answers are corrected.
  for (const group of await answeredGroups()) await showCount(chat, group, texts);
}

/**
 * @param {object} press what Telegram sent: https://core.telegram.org/bots/api#callbackquery
 */
export default async function (press) {
  const chat = { chat_id: press.message.chat.id };
  const texts = textsFor(press.from); // in the language of the person's Telegram app
  /**
   * Answer the press itself. Until then, the button shows that it is waiting. Telegram refuses this if too much time has passed.
   * That is no reason to give up the real work.
   */
  const note = (text) => api.answerCallbackQuery({ callback_query_id: press.id, text }).catch(() => {});

  const work = press.data === 'clear'
    ? async () => {
      await forgetAll();
      await note();
      await api.sendMessage({ ...chat, text: texts.CLEARED });
    }
    : () => sendPdf(chat, note, texts);
  if (!(await onlyOnce('working', work))) await note(texts.NOTES.busy);
}
