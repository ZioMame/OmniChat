<p align="center">
  <img src="public/icon.png" alt="OmniChat Logo" width="110" />
</p>

<h1 align="center">OmniChat</h1>

<p align="center">
  <strong>App Desktop &amp; Pannello OBS all-in-one per Multi-Platform Live Chat, Feed, TTS Neurale e Overlay</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Versione-3.9.0-7c3aed?style=for-the-badge" alt="Versione 3.9.0" />
  <img src="https://img.shields.io/badge/Windows-Portable%20.exe-0ea5e9?style=for-the-badge&logo=windows" alt="Windows Portable" />
  <img src="https://img.shields.io/badge/OBS%20Studio-Dock%20%2B%20Overlay-22c55e?style=for-the-badge" alt="OBS Studio" />
  <img src="https://img.shields.io/badge/Licenza-MIT-f59e0b?style=for-the-badge" alt="Licenza MIT" />
</p>

---

## Cos'è OmniChat?

**OmniChat** è un'applicazione Windows portatile (nessuna installazione richiesta) pensata per gli streamer che trasmettono in multistreaming su **Twitch, YouTube, Kick e TikTok**.

Riunisce in un'unica interfaccia moderna e sincronizzata in tempo reale con **OBS Studio** tutto quello che serve in live: chat unificata, feed eventi, scrittura multichat, moderazione rapida, lettore vocale TTS con voci neurali italiane gratuite, suoni personalizzati MP3/WAV, contatore spettatori e cambio titolo/gioco multipiattaforma.

> **Nota al primo avvio (Windows SmartScreen):** poiché l'eseguibile portatile non usa un certificato commerciale a pagamento, Windows potrebbe mostrare l'avviso *"PC protetto da Windows"*. Clicca **Ulteriori informazioni → Esegui comunque**. Tutte le tue impostazioni e token restano salvati **solo in locale** sul tuo PC (`%APPDATA%\omnichat-desktop\`).

---

## Funzionalità principali

### 1. Chat & Feed Multipiattaforma
| Piattaforma | Lettura Chat & Feed | Scrittura, Mod & Strumenti |
| :--- | :--- | :--- |
| **Twitch** | Chat, Emote, Badge, Chat Condivisa (con avatar canale di origine), Ricompense Punti Canale (EventSub + Evidenziati), Spettatori, Persone in Chat | Scrivi in chat, Elimina / Timeout / Ban, Aggiorna Titolo & Gioco (Auto-Refresh OAuth 1-Click) |
| **YouTube** | Chat, SuperChat, Super Sticker, Member, Spettatori (**Modalità Zero-Quota**: 0 unità API!) | Scrivi in chat, Elimina / Timeout / Ban, Aggiorna Titolo + Categoria Gaming + Tag (Auto-Refresh OAuth 1-Click) |
| **Kick** | Chat (nuovo protocollo **Centrifugo**), Sub, Sub Regalate, Spettatori | Scrivi in chat, Timeout / Ban, Aggiorna Titolo & Gioco (Auto-Refresh OAuth 2.1 PKCE 1-Click) |
| **TikTok** | Chat, Regali, Follow, Sub, Like, Spettatori, Utenti entrati in live | Apertura rapida live con pulsante `TT ↗` |
| **StreamElements** | Follow, Sub, Sub Regalo, Bits, Raid, Donazioni, Ricompense | Integrazione JWT immediata |

### 2. Integrazione OBS Studio (⚡ Auto-Connect)
OmniChat genera automaticamente 5 file locali **Auto-Connect** che si collegano e si aggiornano da soli appena apri l'app (zero errori anche se apri OBS prima di OmniChat):
- **Pannello Chat OBS (Dock)** (`obs-dock.html`) — Sincronizzato al 100% con l'App Desktop (stesso tema, filtri, selettore piattaforma di invio).
- **Overlay Chat Trasparente** (`obs-overlay.html`) — Personalizzabile con 10 temi integrati + **Studio Temi** per crearne di nuovi con qualsiasi font del PC.
- **Overlay Solo Contatore Spettatori** (`obs-viewers.html`) — Widget spettatori posizionabile ovunque nella scena.
- **Overlay Audio TTS Invisibile** (`obs-tts.html`) — Aggiungilo con *"Controlla audio tramite OBS"* per avere un **fader dedicato nel Mixer di OBS** solo per la voce TTS.
- **Overlay Solo Suoni Invisibile** (`obs-sounds.html`) — Fader dedicato nel Mixer di OBS solo per i suoni di notifica Chat/Feed.

### 3. 🗣️ Lettore Vocale TTS (Gratis, Voci Neurali)
- **9 voci neurali italiane naturali** (Isabella, Diego, Elsa + 6 varianti di tono) + 4 voci inglesi + voci locali Windows come fallback offline.
- Selezione indipendente per piattaforma (**TW / YT / KK / TT**), Chat e/o Feed, lettura nome utente, velocità, volume e stop istantaneo (`⏹`).
- **12 opzioni di routing audio** indipendenti tra Suoni e TTS per evitare qualsiasi eco tra App, Pannello OBS e Overlay.

### 4. Strumenti Live
- **✏ Stream Title & Game**: aggiorna Titolo e Gioco su Twitch, YouTube e Kick in un solo click, con ricerca giochi e copia rapida per TikTok.
- **👥 Persone in Chat**: elenco spettatori diviso per piattaforma con ricerca e `@menzione` rapida.
- **🔊 Suoni MP3 / WAV**: carica i tuoi file audio personalizzati per Chat e Feed.
- **🎨 3 Stili Interfaccia + Studio Temi**: scegli tra *Obsidian Studio*, *Cyber Glass* e *Carbon Minimal*, con font regolabile fino a `48px`.

---

## Screenshot

> <img width="461" height="792" alt="Omnichat Screen 2" src="https://github.com/user-attachments/assets/7309c099-686c-4a69-9f45-24be61b493d4" />
<img width="466" height="806" alt="Omnichat Screen 1" src="https://github.com/user-attachments/assets/7fa3d186-cf04-4b83-8675-3c581920c173" />
<img width="462" height="1024" alt="Omnichat Screen 3" src="https://github.com/user-attachments/assets/8c217fbd-e283-4c7d-ac0b-0528afd564f2" />


<!--

-->

---

## Download e Avvio Rapido

1. Vai nella sezione **[Releases](../../releases)** e scarica l'ultimo file **`OmniChat v3.9.exe`**.
2. Avvia l'eseguibile (non richiede installazione).
3. Clicca l'icona **`⚙`** in alto a destra → scheda **Canali** → inserisci i nomi dei tuoi canali e clicca **Salva e Connetti**.
4. Apri la guida integrata **`?`** in alto a destra per configurare in 2 minuti i Token gratuiti (Twitch, YouTube, Kick) e i link **⚡ Auto-Connect** su OBS Studio.

---

## Storico delle Versioni

Consulta il changelog completo in **[CHANGELOG.md](CHANGELOG.md)**.

---

## Sviluppo (da sorgente)

```bash
npm install
npm start
# Build eseguibile portatile Windows:
npm run build:portable
```

## Licenza

Distribuito sotto licenza **MIT**. Vedi [LICENSE](LICENSE) per i dettagli.
