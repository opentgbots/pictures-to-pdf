/** The two buttons below the bot's answers. */

/**
 * Telegram sends `callback_data` back when somebody presses the button, see handlers/callback_query.js.
 * https://core.telegram.org/bots/api#inlinekeyboardbutton
 *
 * @param {object} texts from language.js
 */
export const keyboard = ({ BUTTONS }) => ({
  inline_keyboard: Object.entries(BUTTONS).map(([name, text]) => [{ text, callback_data: name }]), // one button in each row
});
