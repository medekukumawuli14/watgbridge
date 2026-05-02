import { loadBridges, saveBridges } from './store.js';

export class BridgeManager {
  constructor(waManager, tgManager, io) {
    this.wa = waManager;
    this.tg = tgManager;
    this.io = io;
    this.bridges = loadBridges();
    this.stats = {}; // bridgeId → { forwarded, errors }
    this._init();
  }

  _init() {
    // Initialize stats for existing bridges
    for (const b of this.bridges) {
      this.stats[b.id] = { forwarded: 0, errors: 0 };
    }

    // ── WhatsApp → Telegram ──────────────────────────────────────
    this.wa.on('message', async (msg) => {
      const jid = msg.key.remoteJid;
      const bridges = this.bridges.filter(
        b => b.waGroupId === jid && (b.direction === 'wa-tg' || b.direction === 'both')
      );
      for (const bridge of bridges) {
        await this._forwardWAtoTG(msg, bridge);
      }
    });

    // ── Telegram → WhatsApp ──────────────────────────────────────
    this.tg.on('message', async (msg) => {
      const chatId = msg.chatId?.valueOf().toString();
      if (!chatId) return;

      const bridges = this.bridges.filter(
        b => b.tgGroupId === chatId && (b.direction === 'tg-wa' || b.direction === 'both')
      );
      for (const bridge of bridges) {
        await this._forwardTGtoWA(msg, bridge);
      }
    });
  }

  // ── WA → TG ───────────────────────────────────────────────────────────────
  async _forwardWAtoTG(msg, bridge) {
    try {
      const sender = msg.pushName || msg.key.participant?.split('@')[0] || 'Unknown';
      const prefix = `👤 *${sender}* · WhatsApp\n`;
      const msgContent = msg.message;
      const type = Object.keys(msgContent || {})[0];

      if (!type) return;

      // Text
      if (type === 'conversation') {
        await this.tg.sendText(bridge.tgGroupId, prefix + msgContent.conversation);

      } else if (type === 'extendedTextMessage') {
        const text = msgContent.extendedTextMessage?.text || '';
        await this.tg.sendText(bridge.tgGroupId, prefix + text);

      // Image
      } else if (type === 'imageMessage') {
        const buffer = await this.wa.downloadMedia(msg);
        const caption = prefix + (msgContent.imageMessage?.caption || '');
        await this.tg.sendFile(bridge.tgGroupId, buffer, caption, 'image.jpg');

      // Video
      } else if (type === 'videoMessage') {
        const buffer = await this.wa.downloadMedia(msg);
        const caption = prefix + (msgContent.videoMessage?.caption || '');
        await this.tg.sendFile(bridge.tgGroupId, buffer, caption, 'video.mp4');

      // Audio / Voice
      } else if (type === 'audioMessage' || type === 'pttMessage') {
        const buffer = await this.wa.downloadMedia(msg);
        const isVoice = type === 'pttMessage' || msgContent.audioMessage?.ptt;
        const label = isVoice ? '🎙 Voice message' : '🎵 Audio';
        await this.tg.sendFile(bridge.tgGroupId, buffer, prefix + label, 'audio.ogg', true);

      // Document
      } else if (type === 'documentMessage') {
        const buffer = await this.wa.downloadMedia(msg);
        const filename = msgContent.documentMessage?.fileName || 'document';
        await this.tg.sendFile(bridge.tgGroupId, buffer, prefix + `📎 ${filename}`, filename, true);

      // Sticker → send as image
      } else if (type === 'stickerMessage') {
        const buffer = await this.wa.downloadMedia(msg);
        await this.tg.sendFile(bridge.tgGroupId, buffer, prefix + '🎭 Sticker', 'sticker.webp', true);

      } else {
        // Unknown type — send a notice
        await this.tg.sendText(bridge.tgGroupId, prefix + `[${type.replace('Message', '')} — not supported]`);
      }

      this._bump(bridge.id, 'forwarded');
      this._emitStats();
    } catch (e) {
      console.error(`[Bridge WA→TG] ${bridge.id}:`, e.message);
      this._bump(bridge.id, 'errors');
      this._emitStats();
    }
  }

  // ── TG → WA ───────────────────────────────────────────────────────────────
  async _forwardTGtoWA(msg, bridge) {
    try {
      const sender = msg.sender?.firstName || msg.sender?.username || 'Unknown';
      const prefix = `👤 *${sender}* · Telegram\n`;

      if (msg.text && !msg.media) {
        await this.wa.sendText(bridge.waGroupId, prefix + msg.text);

      } else if (msg.media) {
        const buffer = await this.tg.downloadMedia(msg);
        if (!buffer) {
          await this.wa.sendText(bridge.waGroupId, prefix + '[Media not supported]');
          return;
        }

        const caption = prefix + (msg.text || '');

        if (msg.photo) {
          await this.wa.sendImage(bridge.waGroupId, buffer, caption);
        } else if (msg.video) {
          await this.wa.sendVideo(bridge.waGroupId, buffer, caption);
        } else if (msg.audio || msg.voice) {
          await this.wa.sendAudio(bridge.waGroupId, buffer);
        } else if (msg.document) {
          const filename = msg.document?.attributes?.find(a => a.fileName)?.fileName || 'document';
          await this.wa.sendDocument(bridge.waGroupId, buffer, filename);
        } else {
          await this.wa.sendDocument(bridge.waGroupId, buffer, 'media');
        }
      }

      this._bump(bridge.id, 'forwarded');
      this._emitStats();
    } catch (e) {
      console.error(`[Bridge TG→WA] ${bridge.id}:`, e.message);
      this._bump(bridge.id, 'errors');
      this._emitStats();
    }
  }

  // ── Bridge CRUD ───────────────────────────────────────────────────────────
  addBridge(config) {
    const id = `bridge_${Date.now()}`;
    const bridge = {
      id,
      waGroupId: config.waGroupId,
      waGroupName: config.waGroupName,
      tgGroupId: config.tgGroupId,
      tgGroupName: config.tgGroupName,
      direction: config.direction || 'wa-tg', // 'wa-tg' | 'tg-wa' | 'both'
      createdAt: new Date().toISOString(),
    };
    this.bridges.push(bridge);
    this.stats[id] = { forwarded: 0, errors: 0 };
    saveBridges(this.bridges);
    return bridge;
  }

  removeBridge(id) {
    this.bridges = this.bridges.filter(b => b.id !== id);
    delete this.stats[id];
    saveBridges(this.bridges);
  }

  getBridges() {
    return this.bridges.map(b => ({ ...b, stats: this.stats[b.id] || { forwarded: 0, errors: 0 } }));
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  _bump(bridgeId, field) {
    if (!this.stats[bridgeId]) this.stats[bridgeId] = { forwarded: 0, errors: 0 };
    this.stats[bridgeId][field]++;
  }

  _emitStats() {
    if (this.io) this.io.emit('bridge:stats', this.stats);
  }
}
