<p align="center">
  <img src="public/icon.png" alt="OmniChat Logo" width="110" />
</p>

<h1 align="center">OmniChat</h1>

<p align="center">
  <strong>All-in-One Windows Desktop App &amp; OBS Studio Dock/Overlays for Multi-Platform Live Chat, Feed, Free Neural TTS &amp; Stream Management</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-5.0.1-7c3aed?style=for-the-badge" alt="Version 5.0.1" />
  <img src="https://img.shields.io/badge/Windows-Portable%20.exe-0ea5e9?style=for-the-badge&logo=windows" alt="Windows Portable" />
  <img src="https://img.shields.io/badge/OBS%20Studio-Dock%20%2B%205%20Overlays-22c55e?style=for-the-badge" alt="OBS Studio" />
  <img src="https://img.shields.io/badge/Languages-IT%20%7C%20EN%20%7C%20FR%20%7C%20DE%20%7C%20ES-ec4899?style=for-the-badge" alt="5 Languages" />
  <img src="https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge" alt="MIT License" />
</p>

---

## What is OmniChat?

**OmniChat** is a lightweight, portable Windows application (no installation required) built for multistreamers broadcasting across **Twitch, YouTube, Kick, and TikTok**.

It combines everything you need during a live stream into one modern, real-time synced interface for both **Desktop** and **OBS Studio**: unified chat &amp; event feed, multistream chat composer, quick moderation, free natural neural Text-to-Speech (TTS), custom MP3/WAV notification sounds, live viewer counter, chatters list, and multi-platform stream title &amp; game management.

> **First-launch note (Windows SmartScreen):** Because this portable `.exe` is an indie open-source release without a paid commercial code-signing certificate, Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway**. All your settings and OAuth tokens are stored **100% locally** on your PC (`%APPDATA%\omnichat-desktop\`).

---

## Key Features

### 1. Multi-Platform Chat &amp; Event Feed
| Platform | Live Chat &amp; Feed | Writing, Moderation &amp; Tools |
| :--- | :--- | :--- |
| **Twitch** | Chat, 7TV / BetterTTV / FrankerFaceZ animated emotes, Badges, Shared Chat (channel avatar on both your channel and partner channels + 1-click Stream Together button), Channel Points Redemptions (EventSub + Highlighted Messages), Live Viewers, Chatters List | Send messages, Delete / Timeout / Ban, Update Stream Title &amp; Game (True 1-Click OAuth Auto-Refresh — no developer app needed!) |
| **YouTube** | Chat, SuperChat, Super Stickers, Memberships, Live Viewers (**Zero-Quota live reading**: 0 API units for reading!) | Send messages, Delete / Timeout / Ban, Update Title (auto-trims after `!!!` for 100-char titles) + Gaming Category + Tags (True 1-Click OAuth Auto-Refresh) |
| **Kick** | Chat (**Centrifugo** real-time protocol), native Kick emotes + 7TV global emotes, Subs, Gifted Subs, Live Viewers | Send messages, Timeout / Ban, Update Title &amp; Game (True 1-Click OAuth 2.1 PKCE Auto-Refresh — no developer app needed!) |
| **TikTok** | Chat, Gifts, Follows, Subs, Likes, Subscriber Emotes/Stickers, Q&amp;A Questions, Live Viewers, Join Tracking | Quick live link button (`TT ↗`) |
| **StreamElements** | Follows, Subs, Gifted Subs, Bits, Raids, Tips, Redemptions | Instant JWT integration |

### 2. OBS Studio Integration (⚡ Auto-Connect)
OmniChat automatically generates **5 local Auto-Connect loader files** that connect and refresh automatically whenever you launch OmniChat — zero errors even if you open OBS first:
- **OBS Custom Browser Dock** (`obs-dock.html`) — 100% live-synced with the Desktop App (same UI skin, language, filters, and chat send target).
- **Transparent Chat Overlay** (`obs-overlay.html`) — 10 built-in themes + **Theme Studio** to design custom themes with any font installed on your PC.
- **Standalone Viewer Counter** (`obs-viewers.html`) — Place your live viewer count anywhere in your OBS scene.
- **Invisible TTS Audio Overlay** (`obs-tts.html`) — Enable *"Control audio via OBS"* to get a dedicated **TTS fader** in the OBS Audio Mixer.
- **Invisible Sounds Audio Overlay** (`obs-sounds.html`) — Dedicated **Sounds fader** in the OBS Audio Mixer for Chat/Feed notification sounds.

### 3. 🗣️ Free Neural Text-to-Speech (TTS)
- Built-in **Microsoft Edge Neural TTS** (free, no API key required) with natural voices in **English, Italian, French, German, and Spanish** + Windows local voice fallback when offline.
- Per-platform toggles (**TW / YT / KK / TT**), Chat and/or Feed toggles, username reading, speed &amp; volume sliders, instant stop (`⏹`), and **12 echo-free audio routing options** separated for Sounds and TTS.

### 4. 🌍 5-Language Live Interface &amp; Built-in Guide
- Switch live between **English, Italian, French, German, and Spanish** in **⚙ Settings → Appearance** — updates both the Desktop App, the OBS Dock, and the entire 5-tab **Quick Guide (`?`)** instantly.

### 5. Live Stream Tools
- **✏ Stream Title &amp; Game**: Update Twitch, YouTube, and Kick titles &amp; categories at once (with game autocomplete and 1-click TikTok title copy).
- **👥 Users in Chat**: Live viewer list by platform with search and 1-click `@mention`.
- **🔊 Custom MP3 / WAV Sounds**: Upload your own sound files for Chat and Feed notifications.
- **🎨 3 Live UI Skins**: *Obsidian Studio*, *Cyber Glass*, and *Carbon Minimal*, with chat font size up to `48px`.

---

## Screenshots

<!-- New v5.0 screenshots coming soon -->

---

## Download &amp; Quick Start

1. Go to **[Releases](../../releases)** and download the latest **`OmniChat v5.0.1.exe`**.
2. Run the portable `.exe` (no installation needed).
3. Click **`⚙`** (top right) → **Appearance** to pick your language, then **Channels** to enter your channel names and click **Connect Twitch / YouTube / Kick (1-Click)** — no Client ID or Client Secret required!
4. Click **`?`** (top right) for the built-in step-by-step guide to 1-Click OAuth Tokens and OBS Auto-Connect setup.

---

## Version History

See the full changelog in **[CHANGELOG.md](CHANGELOG.md)**.

---

## Development (From Source)

```bash
npm install
npm start
# Build portable Windows .exe:
npm run build:portable
```

## License

Released under the **MIT License**. See [LICENSE](LICENSE) for details.
