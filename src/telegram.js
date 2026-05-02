import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { NewMessage } from 'telegram/events/index.js';
import { EventEmitter } from 'events';
import { saveTGSession, clearTGSession } from './store.js';

export class TelegramManager extends EventEmitter {
  constructor(apiId, apiHash) {
    super();
    this.apiId = parseInt(apiId);
    this.apiHash = apiHash;
    this.client = null;
    this.connected = false;
    this._phone = null;
    this._phoneCodeHash = null;
    this._dialogMap = {}; // id string → entity
  }

  async init(sessionString = '') {
    const session = new StringSession(sessionString);
    this.client = new TelegramClient(session, this.apiId, this.apiHash, {
      connectionRetries: 5,
    });

    await this.client.connect();

    if (await this.client.isUserAuthorized()) {
      this.connected = true;
      this._setupListeners();
      this.emit('connected');
      return true;
    }
    return false;
  }

  // Step 1: Send code to phone
  async sendCode(phone) {
    if (!this.client) {
      await this.init('');
    }
    this._phone = phone;
    const result = await this.client.sendCode(
      { apiId: this.apiId, apiHash: this.apiHash },
      phone
    );
    this._phoneCodeHash = result.phoneCodeHash;
    return result;
  }

  // Step 2: Verify code (returns {success, needs2FA})
  async verifyCode(code) {
    try {
      await this.client.invoke(
        new Api.auth.SignIn({
          phoneNumber: this._phone,
          phoneCodeHash: this._phoneCodeHash,
          phoneCode: code.trim(),
        })
      );
      await this._onAuthSuccess();
      return { success: true };
    } catch (e) {
      if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') {
        return { success: false, needs2FA: true };
      }
      throw e;
    }
  }

  // Step 3 (if 2FA): Verify password
  async verifyPassword(password) {
    await this.client.signInWithPassword(
      { apiId: this.apiId, apiHash: this.apiHash },
      {
        password: async () => password,
        onError: async (e) => { throw e; },
      }
    );
    await this._onAuthSuccess();
    return { success: true };
  }

  async _onAuthSuccess() {
    const sessionStr = this.client.session.save();
    saveTGSession(sessionStr);
    this.connected = true;
    this._setupListeners();
    this.emit('connected');
  }

  _setupListeners() {
    this.client.addEventHandler(async (event) => {
      const msg = event.message;
      if (!msg) return;
      this.emit('message', msg);
    }, new NewMessage({}));
  }

  async getChats() {
    if (!this.connected) throw new Error('Telegram not connected');
    const dialogs = await this.client.getDialogs({ limit: 200 });
    this._dialogMap = {};
    const result = [];

    for (const d of dialogs) {
      if (!d.isGroup && !d.isChannel) continue;
      const id = d.id.valueOf().toString();
      this._dialogMap[id] = d.entity;
      result.push({
        id,
        name: d.title || 'Unnamed',
        type: d.isChannel ? 'channel' : 'group',
      });
    }
    return result;
  }

  _getEntity(chatId) {
    return this._dialogMap[chatId] || chatId;
  }

  async sendText(chatId, text) {
    const entity = this._getEntity(chatId);
    await this.client.sendMessage(entity, { message: text });
  }

  async sendFile(chatId, buffer, caption = '', filename = 'file', forceDocument = false) {
    const entity = this._getEntity(chatId);
    await this.client.sendFile(entity, {
      file: buffer,
      caption,
      forceDocument,
      attributes: forceDocument ? [new Api.DocumentAttributeFilename({ fileName: filename })] : [],
    });
  }

  async downloadMedia(message) {
    try {
      return await this.client.downloadMedia(message);
    } catch (e) {
      console.error('[TG] Media download failed:', e.message);
      return null;
    }
  }

  async logout() {
    if (this.client) {
      try { await this.client.invoke(new Api.auth.LogOut()); } catch {}
    }
    clearTGSession();
    this.connected = false;
    this._dialogMap = {};
  }

  getSession() {
    return this.client?.session?.save() || '';
  }
}
