/** Everything the bot says. Keeping the texts in one file makes them easy to change or translate. */

/** "1 picture", "2 pictures". */
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** The first message, after pressing Start. */
export const greeting = (name, most) => `Hello, ${name}! Send me pictures, and I'll turn them into one PDF.\n\n`
  + 'You can send single pictures or whole albums. When you have sent them all, press the button "Make the PDF".'
  + `\n\nI can take up to ${most} pictures at once.`;

/** The two buttons. */
export const BUTTONS = { pdf: 'Make the PDF', clear: 'Start again' };

/** The answer to a picture or an album. The bot leaves out pictures beyond the most that it can take, so it says that too. */
export const status = (pictures, most) => (pictures < most
  ? `I have ${pictures} of ${most} pictures. Send me more, or press the button.`
  : `I have ${pictures} of ${most} pictures, and I can't take more at once. Press the button to get your PDF.\n\n`
    + `Did you send more than ${most}? Then I left out the last ones. Please send them again after the PDF.`);

/** The answer to a message without a picture, if no pictures are waiting. */
export const ONLY_PICTURES = 'I can only collect pictures. Please send me one.';

/** Short notes that appear for a moment after a button was pressed. Telegram allows 200 letters. */
export const NOTES = {
  working: 'I\'m making your PDF …',
  busy: 'I\'m already working on your PDF. One moment, please.',
  empty: 'I have no pictures from you at the moment. Please send me some.',
};

/** After "Start again". */
export const CLEARED = 'I have forgotten your pictures. Send me new ones whenever you like.';

/** Below the PDF. `left` counts the pictures that didn't work, and `more` says whether some are waiting for the next PDF. */
export const caption = ({ pages, left, more }) => [
  `Here is your PDF with ${count(pages, 'page')}.`,
  left > 0 && `I had to leave out ${count(left, 'picture')} that I couldn't read.`,
  more && 'Not all your pictures fit in: together they are too large for one PDF. Press the button to get the next PDF with the others.',
].filter(Boolean).join('\n\n');

/** What to say about a picture that can't be used. The names come from pictures.js and handlers/message.js. */
export const PROBLEMS = {
  large: 'This picture is too large for me: I can take files of up to 5 MB. Please send it as a photo instead of a file. Telegram then makes it smaller.',
  kind: 'I can\'t use this file. If it is a picture, please send it as a photo instead of a file. Then it works.',
  seeThrough: 'This picture has see-through parts, and I can\'t put those into a PDF. Please send it as a photo instead of a file. Then it works.',
  damaged: 'This picture seems to be damaged. Please send it as a photo instead of a file.',
  allDamaged: 'I couldn\'t read any of these pictures. Please send them again as photos, not as files.',
};
