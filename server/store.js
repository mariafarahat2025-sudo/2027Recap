import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULTS = () => ({
  users: [],
  sessions: {},
  clips: [],
  subs: [],
  recaps: [],
});

let db = load();

function load() {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return { ...DEFAULTS(), ...raw };
  } catch {
    return DEFAULTS();
  }
}

export function save() {
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

export function data() {
  return db;
}

export function userMediaDir(userId) {
  const dir = path.join(MEDIA_DIR, userId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function removeClipFile(clip) {
  try {
    fs.rmSync(path.join(MEDIA_DIR, clip.userId, clip.file), { force: true });
  } catch {
    /* ignore */
  }
}

export function defaultSettings() {
  return {
    started: false,
    year: null,
    revealMode: null, // 'surprise' | 'open'
    reminderTime: '20:00',
    timezoneOffset: 0,
    remindersEnabled: false,
    theme: 'auto', // 'auto' (match device) | 'light' | 'dark'
    createdAt: Date.now(),
  };
}

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    settings: user.settings,
  };
}
