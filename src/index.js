import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import qrcode from 'qrcode';
import { WhatsAppManager } from './whatsapp.js';
import { TelegramManager } from './telegram.js';
import { BridgeManager } from './bridge.js';
import { loadTGSession } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── App setup ─────────────────────────────────────────────────────────────
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: '*' } });

app.use(express.json());
app.use(express.static(join(__dirname, '../public')));

// ── Managers ──────────────────────────────────────────────────────────────
if (!process.env.TG_API_ID || !process.env.TG_API_HASH) {
  console.error('\n❌  Missing TG_API_ID or TG_API_HASH in .env file!');
  console.error('   Get them from https://my.telegram.org\n');
  process.exit(1);
}

const wa = new WhatsAppManager();
const tg = new TelegramManager(process.env.TG_API_ID, process.env.TG_API_HASH);
let bridge = null;

function tryInitBridge() {
  if (wa.connected && tg.connected && !bridge) {
    bridge = new BridgeManager(wa, tg, io);
    io.emit('bridge:ready', bridge.getBridges());
    console.log('[Bridge] Ready ✅');
  }
}

// ── WhatsApp events ────────────────────────────────────────────────────────
wa.on('qr', async (qrData) => {
  try {
    const qrImage = await qrcode.toDataURL(qrData);
    io.emit('wa:qr', qrImage);
  } catch {}
});

wa.on('connected', () => {
  console.log('[WA] Connected ✅');
  io.emit('wa:connected');
  tryInitBridge();
});

wa.on('disconnected', (code) => {
  console.log('[WA] Disconnected, code:', code);
  io.emit('wa:disconnected', code);
  bridge = null;
});

wa.on('logged_out', () => {
  io.emit('wa:logged_out');
  bridge = null;
});

wa.on('groups_updated', (groups) => {
  io.emit('wa:groups', groups);
});

// ── Telegram events ────────────────────────────────────────────────────────
tg.on('connected', () => {
  console.log('[TG] Connected ✅');
  io.emit('tg:connected');
  tryInitBridge();
});

// ── Initialize connections ─────────────────────────────────────────────────
(async () => {
  // Start WhatsApp
  wa.connect().catch(e => console.error('[WA] Start error:', e.message));

  // Restore Telegram session if saved
  const savedSession = loadTGSession();
  if (savedSession) {
    console.log('[TG] Restoring session...');
    const ok = await tg.init(savedSession).catch(() => false);
    if (!ok) {
      console.log('[TG] Session expired, needs re-auth');
      io.emit('tg:needs_auth');
    }
  } else {
    // Still init the client so it's ready for auth
    await tg.init('').catch(() => {});
  }
})();

// ══════════════════════════════════════════════════════════════════════════
// REST API
// ══════════════════════════════════════════════════════════════════════════

// ── Status ─────────────────────────────────────────────────────────────────
app.get('/api/status', (req, res) => {
  res.json({
    wa: wa.connected,
    tg: tg.connected,
    bridge: !!bridge,
    bridges: bridge?.getBridges() || [],
  });
});

// ── WhatsApp ───────────────────────────────────────────────────────────────
app.get('/api/whatsapp/groups', async (req, res) => {
  if (!wa.connected) return res.status(400).json({ error: 'WhatsApp not connected' });
  try {
    const groups = await wa.getGroups();
    res.json(groups);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/whatsapp/logout', async (req, res) => {
  try {
    await wa.logout();
    bridge = null;
    io.emit('wa:logged_out');
    res.json({ success: true });
    // Reconnect to show new QR
    setTimeout(() => wa.connect(), 1000);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Telegram Auth ──────────────────────────────────────────────────────────

// Step 1: Request code
app.post('/api/telegram/send-code', async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'Phone number required' });

  try {
    // Re-init client if needed
    if (!tg.client) await tg.init('');
    await tg.sendCode(phone);
    res.json({ success: true, message: `Code sent to ${phone}` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Step 2: Verify code
app.post('/api/telegram/verify-code', async (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ error: 'Code required' });

  try {
    const result = await tg.verifyCode(code);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Step 3: 2FA password (if needed)
app.post('/api/telegram/verify-password', async (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ error: 'Password required' });

  try {
    const result = await tg.verifyPassword(password);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/telegram/logout', async (req, res) => {
  try {
    await tg.logout();
    bridge = null;
    io.emit('tg:disconnected');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Telegram Groups ────────────────────────────────────────────────────────
app.get('/api/telegram/groups', async (req, res) => {
  if (!tg.connected) return res.status(400).json({ error: 'Telegram not connected' });
  try {
    const groups = await tg.getChats();
    res.json(groups);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Bridges ────────────────────────────────────────────────────────────────
app.get('/api/bridges', (req, res) => {
  res.json(bridge?.getBridges() || []);
});

app.post('/api/bridges', (req, res) => {
  if (!bridge) return res.status(400).json({ error: 'Bridge not ready — connect both apps first' });
  const { waGroupId, waGroupName, tgGroupId, tgGroupName, direction } = req.body;

  if (!waGroupId || !tgGroupId) {
    return res.status(400).json({ error: 'waGroupId and tgGroupId required' });
  }

  const newBridge = bridge.addBridge({ waGroupId, waGroupName, tgGroupId, tgGroupName, direction });
  io.emit('bridge:updated', bridge.getBridges());
  res.json(newBridge);
});

app.delete('/api/bridges/:id', (req, res) => {
  if (!bridge) return res.status(400).json({ error: 'Bridge not ready' });
  bridge.removeBridge(req.params.id);
  io.emit('bridge:updated', bridge.getBridges());
  res.json({ success: true });
});

// ── Socket.io ──────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  // Send current state to newly connected client
  socket.emit('wa:status', wa.connected);
  socket.emit('tg:status', tg.connected);
  if (bridge) {
    socket.emit('bridge:ready', bridge.getBridges());
  }
});

// ── Start ──────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`\n🌉 WA ↔ TG Bridge running at http://localhost:${PORT}\n`);
});
