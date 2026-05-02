# 🌉 WhatsApp ↔ Telegram Bridge

Forward messages between WhatsApp and Telegram groups automatically.  
Built with **Baileys** (WhatsApp) + **GramJS** (Telegram) + a clean web UI.

---

## Features

- ✅ WA → TG forwarding (text, images, video, audio, documents, stickers)
- ✅ TG → WA forwarding (text, images, video, audio, documents)
- ✅ One-way or two-way per bridge
- ✅ Link multiple group pairs
- ✅ Persistent bridges (survive restarts)
- ✅ Session saved (no re-auth on restart)
- ✅ Live forwarding stats per bridge
- ✅ Beautiful web UI at `http://localhost:3000`

---

## Setup

### 1. Get Telegram API credentials

1. Go to https://my.telegram.org
2. Log in with your Telegram account
3. Click **API development tools**
4. Create a new app (any name is fine)
5. Copy your **App api_id** and **App api_hash**

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:
```
TG_API_ID=12345678
TG_API_HASH=abcdef1234567890abcdef1234567890
PORT=3000
```

### 3. Install dependencies

```bash
npm install
```

### 4. Start the app

```bash
npm start
# or for development with auto-restart:
npm run dev
```

### 5. Open the UI

Go to **http://localhost:3000**

---

## Connecting Accounts

### WhatsApp
1. The QR code appears automatically
2. Open WhatsApp on your phone
3. Go to **Settings → Linked Devices → Link a Device**
4. Scan the QR code

### Telegram
1. Enter your phone number with country code (e.g. `+233XXXXXXXXX`)
2. Click **Send Code**
3. Enter the code Telegram sends to your app
4. If you have 2FA enabled, enter your password

---

## Linking Groups

Once both accounts are connected:

1. Select your **WhatsApp group** from the dropdown
2. Choose a **direction**: `WA → TG`, `TG → WA`, or `Both ↔`
3. Select your **Telegram group/channel** from the dropdown
4. Click **Link Groups**

The bridge starts instantly. Messages are forwarded with the sender's name labeled.

---

## Message Format

Messages forwarded to Telegram look like:
```
👤 John (WhatsApp)
Hello everyone!
```

Messages forwarded to WhatsApp look like:
```
👤 John (Telegram)
Hello everyone!
```

---

## Hosting on Render

1. Push this project to GitHub
2. Create a new **Web Service** on Render
3. Set environment variables: `TG_API_ID`, `TG_API_HASH`
4. Build command: `npm install`
5. Start command: `npm start`

> ⚠️ Note: Render free tier spins down after inactivity. Use a paid plan or a persistent VPS for 24/7 operation.

---

## Notes & Risks

- **WhatsApp automation risk**: Since you're only mirroring your own groups (not spamming), the risk is low-medium. Adding random delays is not needed here.
- **Session persistence**: Both WA and TG sessions are saved locally. After a restart, the app reconnects automatically without needing re-auth.
- **Media size**: Large videos may fail due to memory. Files over 50MB may need streaming support.
- **Telegram channels**: To post to a Telegram channel, you must be an admin of that channel.

---

## Project Structure

```
wa-tg-bridge/
├── src/
│   ├── index.js      # Express + Socket.io server
│   ├── whatsapp.js   # Baileys manager
│   ├── telegram.js   # GramJS manager
│   ├── bridge.js     # Forwarding logic
│   └── store.js      # File-based persistence
├── public/
│   └── index.html    # Web UI
├── data/             # Bridges config + TG session (auto-created)
├── sessions/         # WA session files (auto-created)
├── .env              # Your credentials (never commit this)
└── package.json
```
