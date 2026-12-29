# Pictures to PDF

[![Tests](https://github.com/opentgbots/pictures-to-pdf/actions/workflows/tests.yml/badge.svg)](https://github.com/opentgbots/pictures-to-pdf/actions/workflows/tests.yml)

A Telegram bot that turns pictures into one PDF. Send it photos, whole albums or picture files, and press "Make the PDF". Every
picture gets a page of its own, in the order in which you sent them and the right way up.

- **Your own copy.** The bot runs in your own free Cloudflare account and answers only you.
- **It doesn't store your pictures.** They stay in your Telegram chat. Until the PDF is made, or for 7 days, the bot remembers which
  ones you sent and how large they are. After that, it keeps only what every [OpenTgBots](https://github.com/opentgbots) bot needs:
  the Telegram number of its owner, and for two days the numbers of the messages it has handled, but not their content.
- **English and Italian.** The bot answers in Italian if your Telegram app is set to Italian, and otherwise in English.
- **It asks nobody else.** The PDF is made inside the bot. No other website sees your pictures.
- **Nothing gets worse.** The pictures go into the PDF exactly as Telegram delivers them, without being compressed again.

## Install it

Open-Source Bots, the Telegram bot that installs this one, is in development. Until it is public, a command installs the bot from
a computer: see [the steps](https://github.com/opentgbots/app/blob/main/docs/INSTALL.md), and use the folder of this repo.

## What is in here

| File | What it does |
| --- | --- |
| `bot.json` | Describes the bot: what it stores, which websites it contacts, who can use it |
| `tgcloud/handlers/message.js` | Runs for every message, and collects the pictures |
| `tgcloud/handlers/callback_query.js` | Runs when a button is pressed, and sends the PDF |
| `tgcloud/lib/collection.js` | Remembers which pictures are waiting |
| `tgcloud/lib/status.js` | Says how many pictures there are, and corrects the number while an album arrives |
| `tgcloud/lib/pictures.js` | Reads the size, the colours and the direction of a JPEG or PNG file |
| `tgcloud/lib/pdf.js` | Writes the PDF, without any library |
| `tgcloud/lib/keyboard.js` | The two buttons |
| `tgcloud/lib/texts.js` | Everything the bot says |
| `tgcloud/lib/texts-it.js` | The same in Italian |
| `tgcloud/lib/language.js` | Picks the language of the person's Telegram app. Here you add another one |
| `tests/` | Tests that run without Telegram. `read-pdf.mjs` reads the PDF files back |

## Limits

- **Up to 20 pictures at once.** The bot says how many it has, and leaves out the ones after the 20th. After the PDF, you can send the
  next 20. Cloudflare's free plan allows 50 calls and 10 milliseconds of computing for each message, and every picture takes two calls.
- **One PDF holds up to 5 MB.** If your pictures are larger together, you get several PDFs, one for each press of the button.
- **Files must be JPEG or PNG, without see-through parts.** For all others, such as HEIC files from an iPhone, the bot asks you to send
  the picture as a photo. Telegram then turns it into a JPEG.
- **Photos lose some quality on their way through Telegram.** If every detail matters, send the picture as a file.
- Telegram doesn't tell bots when you delete a message, and the bot doesn't look at changes to a message. If a wrong picture is among
  them, press "Start again".

## Change it

You need [Node.js](https://nodejs.org) 22.15 or newer, and nothing else.

    npm test
    node ../app/shared/contract/check.mjs .      # with the app repo next to this one

The rules for bots are in [the bot contract](https://github.com/opentgbots/app/blob/main/shared/contract/CONTRACT.md).

## Licence

AGPL-3.0-or-later. If you change the bot and let other people use it, you must offer them your changed code.
