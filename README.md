<p align="center">
  <img src="icon.png" width="96" alt="OmniChat" />
</p>

<h1 align="center">OmniChat</h1>

**OmniChat** is a lightweight **Windows Desktop App + OBS Studio Custom Browser Dock & Transparent Overlay** that brings all your live-streaming chats, alerts, viewers, moderation tools, and neural TTS together into one clean interface.

Built for multi-streamers on **Twitch, YouTube, Kick, TikTok**, and **StreamElements** — with **Official Windows Installer & Automatic GitHub Updates**, a **5-Step First-Launch Setup Wizard**, **1-Click OAuth Auto-Refresh**, zero API quota drain on YouTube, and zero bloat.

---

## Key Features

### Windows Installer, Auto-Updates & First-Launch Wizard
- **Official Windows Setup Installer (`OmniChat-Setup-x.x.x.exe`)**: Per-user guided installer with Desktop & Start Menu shortcuts and clean uninstall *(a standalone portable `.exe` is also available in Releases)*.
- **Automatic GitHub Updates**: Installed copies automatically check GitHub Releases on startup and every 2 hours, download updates in the background with a progress banner, and install & restart automatically with one click (or silently on app quit).
- **5-Step Guided Setup Wizard**: Configure language & UI theme, channels (Twitch, YouTube, Kick, TikTok), 1-Click OAuth, and OBS Studio links in under a minute on first launch.

### Multi-Platform Live Chat & Alerts
- **Twitch**: Full chat + moderation (Delete, Timeout, Ban), **Twitch Shared Chat** banner with participating channel avatars, **live Twitch Hype Train banner** (level, progress bar, real-time countdown via EventSub & Helix API), **Channel Points Redemptions**, and animated **7TV, BetterTTV, and FrankerFaceZ** emotes.
- **YouTube**: **Zero-Quota Mode** for reading chat and live viewers (0 YouTube Data API units used), plus OAuth support for sending messages, moderation, and updating live titles.
- **Kick**: Real-time chat via **Kick Centrifugo**, native Kick emotes + 7TV global emotes, live viewer counter, and **OAuth 2.1 PKCE** with automatic token refresh.
- **TikTok**: Live chat, gifts, follows, **subscriber emotes/stickers**, **Q&A questions**, and accurate real-time viewer count.
- **StreamElements**: Unified activity feed for follows, subs, tips, cheers, raids, and redemptions.

### Multi-Stream Chat Composer & Live Controls
- Send messages to **All platforms (TW+YT+KK)**, **single platforms**, or **paired combos** (**YouTube + Twitch**, **YouTube + Kick**, **Twitch + Kick**).
- Update your **Live Title & Game/Category** across Twitch, YouTube, and Kick from one panel (with automatic YouTube 100-character cleanup and parallel `videos` + `liveBroadcasts` updates).
- Built-in **Chatters List** per platform, **Channel Stats Pills** (Twitch Active Subs & Followers, YouTube Subscribers, Kick Followers), and **1-Click Twitch Stream Together** shortcut.

### Modern Windows 11 Fluent UI & OBS Overlays
- **4 Built-in UI Themes** (including **Windows 11 Fluent Mica Dark**, Obsidian Studio, Cyber Glass, and Carbon Minimal) + **Custom Theme Studio**, synced live between the Desktop app and OBS Studio.
- **Microsoft Fluent Color** vector icons, rounded-square platform badges (`TW`, `YT`, `K`, `TT`), collapsible connection status panel, and sleek dark-pill **Live Viewer Counter** with colored platform accents.
- **Dedicated OBS Sources**:
  - **Custom Browser Dock** (full interactive control inside OBS).
  - **Transparent Chat Overlay** (`?overlay=1`) with optional colored-dot mode.
  - **Viewers-Only Overlay** (`?viewers=1`).
  - **Invisible Audio Overlays** (`obs-tts.html` and `obs-sounds.html`) for separate OBS Audio Mixer faders with zero echo.

### Neural TTS, Custom Sounds & 5 Languages
- **Microsoft Edge Neural TTS** with natural voices in Italian, English, French, German, and Spanish.
- Custom MP3/WAV notification sounds per event type.
- Full **5-language interface & quick guide** (`IT`, `EN`, `FR`, `DE`, `ES`), switched live in real time.

---

## Quick Start
1. Download **`OmniChat-Setup-x.x.x.exe`** *(Recommended — includes automatic updates)* from the **[Releases](https://github.com/ZioMame/OmniChat/releases/latest)** page and run the installer. *(Alternatively, you can download the standalone portable `OmniChat.vx.x.x.exe`.)*
2. On first launch, follow the **5-step Setup Wizard** to pick your language, theme, channels, and 1-Click OAuth connections.
3. Copy the local URLs from the wizard (or **Settings (`⚙`) → OBS**) to add OmniChat as an OBS Custom Browser Dock or Browser Source Overlay.
4. Future updates are detected, downloaded, and installed automatically directly from GitHub Releases.
