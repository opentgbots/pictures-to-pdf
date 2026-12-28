/**
 * A stand-in for `sdk`, so that the bot can be tested on your computer without Telegram.
 *
 * `api` writes down every call instead of making it, and hands out the files that a test has put into `files`. `kv` keeps its
 * values in memory. Every answer comes after a short wait of random length. So when several messages are handled at the same time,
 * they get in each other's way as they would in reality.
 */

/** Every call to Telegram, for example { method: 'sendMessage', parameters: { chat_id: 1, text: 'hi' } }. */
export const calls = [];
/** The files at "Telegram": file_id -> content. An Error in the place of the content is thrown. */
export const files = new Map();
/** What the bot remembers: name -> { value, ttl }. */
export const stored = new Map();
/** Methods that shall fail: name -> error. */
export const failing = new Map();

/** Forget everything. Call this before each test. */
export function reset() {
  for (const memory of [calls, files, stored, failing]) {
    if (Array.isArray(memory)) memory.length = 0;
    else memory.clear();
  }
}

const moment = () => new Promise((done) => { setTimeout(done, Math.random() * 3); });

// A Proxy makes up its properties on request, so api.anything(…) works and is written down.
export const api = new Proxy({}, {
  get: (_, method) => async (parameters) => {
    calls.push({ method, parameters });
    await moment();
    if (failing.has(method)) throw failing.get(method);
    if (method !== 'getFileContent') return {};
    const content = files.get(parameters);
    if (!(content instanceof Uint8Array)) throw content ?? new Error(`there is no file ${parameters}`);
    return content;
  },
});

/** The real one holds the same three things. */
export class InputFile {
  constructor(bytes, name, { type } = {}) {
    Object.assign(this, { bytes, name, type });
  }
}

/** The real storage never changes a value while another message does so too. Here the same is true, because each change is one step. */
const change = async (work) => { await moment(); return work(); };
/** One page of names in alphabetical order. The cursor is the last name of the page before, or null if there are no more. */
const page = (prefix, limit, cursor) => {
  const names = [...stored.keys()].filter((name) => name.startsWith(prefix) && name > (cursor ?? '')).sort();
  const some = names.slice(0, limit);
  return { some, next: names.length > limit ? some.at(-1) : null };
};

export const kv = {
  set: (key, value, { ttl } = {}) => change(() => { stored.set(key, { value, ttl }); }),
  add: (key, value, { ttl } = {}) => change(() => {
    if (stored.has(key)) return false;
    stored.set(key, { value, ttl });
    return true;
  }),
  delete: (key) => change(() => stored.delete(key)),
  list: ({ prefix = '', limit = 100, cursor = null } = {}) => change(() => {
    const { some, next } = page(prefix, limit, cursor);
    return { keys: some, cursor: next };
  }),
  entries: ({ prefix = '', limit = 100, cursor = null } = {}) => change(() => {
    const { some, next } = page(prefix, limit, cursor);
    return { entries: some.map((name) => [name, stored.get(name).value]), cursor: next };
  }),
};
