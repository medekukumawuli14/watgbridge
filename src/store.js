import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '../data');
const BRIDGES_FILE = join(DATA_DIR, 'bridges.json');
const TG_SESSION_FILE = join(DATA_DIR, 'tg_session.txt');

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

export function loadBridges() {
  ensureDir();
  if (!existsSync(BRIDGES_FILE)) return [];
  try { return JSON.parse(readFileSync(BRIDGES_FILE, 'utf8')); }
  catch { return []; }
}

export function saveBridges(bridges) {
  ensureDir();
  writeFileSync(BRIDGES_FILE, JSON.stringify(bridges, null, 2));
}

export function loadTGSession() {
  ensureDir();
  if (!existsSync(TG_SESSION_FILE)) return '';
  return readFileSync(TG_SESSION_FILE, 'utf8').trim();
}

export function saveTGSession(session) {
  ensureDir();
  writeFileSync(TG_SESSION_FILE, session);
}

export function clearTGSession() {
  ensureDir();
  writeFileSync(TG_SESSION_FILE, '');
}
