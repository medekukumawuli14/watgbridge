import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
  isJidGroup,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { EventEmitter } from 'events';
import { mkdirSync, existsSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SESSION_DIR = join(__dirname, '../sessions/whatsapp');

export class WhatsAppManager extends EventEmitter {
  constructor() {
    super();
    this.sock = null;
    this.qr = null;
    this.connected = false;
    this.groups = {};
    this._reconnecting = false;
  }

  async connect() {
    if (!existsSync(SESSION_DIR)) mkdirSync(SESSION_DIR, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    const { version } = await fetchLatestBaileysVersion();

    this.sock = makeWASocket({
      version,
      auth: state,
      printQRInTerminal: false,
      logger: pino({ level: 'silent' }),
      generateHighQualityLinkPreview: false,
      syncFullHistory: false,
    });

    this.sock.ev.on('creds.update', saveCreds);

    this.sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        this.qr = qr;
        this.emit('qr', qr);
      }

      if (connection === 'open') {
        this.connected = true;
        this.qr = null;
        this._reconnecting = false;
        this.emit('connected');
        await this._loadGroups();
      }

      if (connection === 'close') {
        this.connected = false;
        const code = lastDisconnect?.error?.output?.statusCode;
        this.emit('disconnected', code);

        if (code === DisconnectReason.loggedOut) {
          this.emit('logged_out');
        } else if (!this._reconnecting) {
          this._reconnecting = true;
          console.log('[WA] Reconnecting in 5s...');
          setTimeout(() => this.connect(), 5000);
        }
      }
    });

    // Forward all group messages
    this.sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        if (!msg.message) continue;
        if (!isJidGroup(msg.key.remoteJid)) continue;
        this.emit('message', msg);
      }
    });

    // Refresh groups on update
    this.sock.ev.on('groups.update', async () => {
      await this._loadGroups();
      this.emit('groups_updated', this._formatGroups());
    });

    this.sock.ev.on('group-participants.update', async () => {
      await this._loadGroups();
    });
  }

  async _loadGroups() {
    try {
      const groups = await this.sock.groupFetchAllParticipating();
      this.groups = groups;
      this.emit('groups_updated', this._formatGroups());
      return groups;
    } catch (e) {
      console.error('[WA] Failed to load groups:', e.message);
      return {};
    }
  }

  _formatGroups() {
    return Object.values(this.groups).map(g => ({
      id: g.id,
      name: g.subject,
      participantCount: g.participants?.length || 0,
    }));
  }

  async getGroups() {
    if (Object.keys(this.groups).length === 0 && this.connected) {
      await this._loadGroups();
    }
    return this._formatGroups();
  }

  async sendText(jid, text) {
    if (!this.connected) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, { text });
  }

  async sendImage(jid, buffer, caption = '') {
    if (!this.connected) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, { image: buffer, caption });
  }

  async sendVideo(jid, buffer, caption = '') {
    if (!this.connected) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, { video: buffer, caption });
  }

  async sendAudio(jid, buffer) {
    if (!this.connected) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, { audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
  }

  async sendDocument(jid, buffer, fileName, mimetype = 'application/octet-stream') {
    if (!this.connected) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, { document: buffer, fileName, mimetype });
  }

  async downloadMedia(msg) {
    return downloadMediaMessage(msg, 'buffer', {});
  }

  async logout() {
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch {}
    }
    // Clear session
    if (existsSync(SESSION_DIR)) {
      rmSync(SESSION_DIR, { recursive: true, force: true });
      mkdirSync(SESSION_DIR, { recursive: true });
    }
    this.connected = false;
    this.groups = {};
  }
}
