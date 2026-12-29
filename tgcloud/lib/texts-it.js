/** Everything the bot says, in Italian. The names are the same as in texts.js, and language.js picks the right file. */

/** "1 immagine", "2 immagini". */
const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;

/** The first message, after pressing Start. */
export const greeting = (name, most) => `Ciao, ${name}! Mandami delle immagini e le trasformo in un unico PDF.\n\n`
  + 'Puoi mandare immagini singole o album interi. Quando le hai mandate tutte, premi il pulsante "Crea il PDF".'
  + `\n\nPosso prendere fino a ${most} immagini alla volta.`;

/** The two buttons. */
export const BUTTONS = { pdf: 'Crea il PDF', clear: 'Ricomincia' };

/** The answer to a picture or an album. The bot leaves out pictures beyond the most that it can take, so it says that too. */
export const status = (pictures, most) => (pictures < most
  ? `Ho ${count(pictures, 'immagine', 'immagini')} su ${most}. Mandamene altre o premi il pulsante.`
  : `Ho ${count(pictures, 'immagine', 'immagini')} su ${most} e per ora non posso prenderne altre. Premi il pulsante per avere il tuo PDF.\n\n`
    + `Ne hai mandate più di ${most}? Allora ho lasciato fuori le ultime. Mandale di nuovo dopo il PDF.`);

/** The answer to a message without a picture, if no pictures are waiting. */
export const ONLY_PICTURES = 'Posso raccogliere solo immagini. Mandamene una.';

/** Short notes that appear for a moment after a button was pressed. Telegram allows 200 letters. */
export const NOTES = {
  working: 'Sto creando il tuo PDF …',
  busy: 'Sto già lavorando al tuo PDF. Un momento, per favore.',
  empty: 'Al momento non ho immagini tue. Mandamene qualcuna.',
};

/** After "Ricomincia". */
export const CLEARED = 'Ho dimenticato le tue immagini. Mandamene di nuove quando vuoi.';

/** Below the PDF. `left` counts the pictures that didn't work, and `more` says whether some are waiting for the next PDF. */
export const caption = ({ pages, left, more }) => [
  `Ecco il tuo PDF con ${count(pages, 'pagina', 'pagine')}.`,
  left > 0 && `Ho dovuto lasciare fuori ${count(left, 'immagine', 'immagini')} che non sono riuscito a leggere.`,
  more && 'Non ci stanno tutte: insieme, le tue immagini sono troppo grandi per un solo PDF. Premi il pulsante per avere il prossimo PDF con le altre.',
].filter(Boolean).join('\n\n');

/** What to say about a picture that can't be used. The names come from pictures.js and handlers/message.js. */
export const PROBLEMS = {
  large: 'Questa immagine è troppo grande per me: posso prendere file fino a 5 MB. Mandala come foto invece che come file: così Telegram la rimpicciolisce.',
  kind: 'Non posso usare questo file. Se è un\'immagine, mandala come foto invece che come file: così funziona.',
  seeThrough: 'Questa immagine ha parti trasparenti, e non posso metterle in un PDF. Mandala come foto invece che come file: così funziona.',
  damaged: 'Questa immagine sembra danneggiata. Mandala come foto invece che come file.',
  allDamaged: 'Non sono riuscito a leggere nessuna di queste immagini. Mandale di nuovo come foto, non come file.',
};
