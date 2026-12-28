/**
 * Runs for every message the owner sends to the bot: it collects pictures.
 *
 * The app has already checked who is writing, so only the owner's messages arrive here. When someone becomes the owner, the
 * first message is "/start".
 */

// `sdk` is provided by the place where the bot runs. `api` talks to Telegram.
import { api } from 'sdk';
import { MOST_BYTES, addPicture, countPictures, isFirstOf } from '../lib/collection.js';
import { keyboard } from '../lib/keyboard.js';
import { PictureError, readPicture } from '../lib/pictures.js';
import { COLLECTED, PROBLEMS, greeting, waiting } from '../lib/texts.js';

/**
 * Find the picture in a message. There are two ways to send one:
 *
 * - as a photo. Telegram turns it into a JPEG, the right way up, and offers it in several sizes. We take the largest.
 * - as a file ("document"). Telegram leaves it as it is, so it can be anything.
 *
 * @returns {{ file: string, size: number, isFile: boolean } | null}
 */
function findPicture({ photo, document }) {
  const largest = photo?.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
  const found = largest ?? document;
  if (!found) return null;
  // Telegram may leave out the size. Then we expect the worst, and the picture gets a PDF of its own.
  return { file: found.file_id, size: found.file_size ?? MOST_BYTES, isFile: !largest };
}

/** Can this file go into a PDF? Returns the name of the problem, or null. For that, the bot has to look into the file. */
async function problemOf({ file, size }) {
  if (size > MOST_BYTES) return 'large';
  try {
    readPicture(await api.getFileContent(file));
    return null;
  } catch (error) {
    if (error instanceof PictureError) return error.problem;
    throw error; // for example a lost connection. The shared code then tells the owner that something went wrong
  }
}

/**
 * @param {object} message what Telegram sent: https://core.telegram.org/bots/api#message
 */
export default async function (message) {
  const chat = { chat_id: message.chat.id };

  // Telegram sends "/start" when someone presses the Start button. Any other command, such as "/help", gets the same answer.
  if (message.text?.startsWith('/')) {
    await api.sendMessage({ ...chat, text: greeting(message.from.first_name) });
    return;
  }

  const picture = findPicture(message);
  if (!picture) {
    const pictures = await countPictures();
    await api.sendMessage({ ...chat, text: waiting(pictures), ...(pictures > 0 && { reply_markup: keyboard }) });
    return;
  }

  // Photos come from Telegram itself and always work. Files are checked at once, so that the owner knows now and not at the end.
  const problem = picture.isFile ? await problemOf(picture) : null;
  if (problem) {
    // The answer refers to the message, so that one can see which picture of an album is meant.
    const reply = { message_id: message.message_id, allow_sending_without_reply: true };
    await api.sendMessage({ ...chat, text: PROBLEMS[problem], reply_parameters: reply });
    return;
  }

  await addPicture(message.message_id, { file: picture.file, size: picture.size });
  // The pictures of an album share a number, and pictures that are sent together without an album share the second in which they
  // were sent. One answer is enough for all of them. This comes after saving the picture, see forgetAnswered in collection.js.
  if (await isFirstOf(message.media_group_id ?? message.date)) {
    await api.sendMessage({ ...chat, text: COLLECTED, reply_markup: keyboard });
  }
}
