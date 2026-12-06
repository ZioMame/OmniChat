# Storico delle Versioni (Changelog)

Tutte le principali novità e correzioni di **OmniChat**.

---

## [3.9.0] - 2026-12-06
- **Kick — Migrazione a Centrifugo**: aggiornato il connettore Kick dal vecchio Pusher (dismesso da Kick) al nuovo protocollo **Kick Centrifugo** con autenticazione JWT automatica e ping/pong persistente.

## [3.8.0 - 3.8.4] - 2026-12-06
- **Kick OAuth 2.1 PKCE (Auto-Refresh 1-Click)**: aggiunto il collegamento 1-Click in `⚙ → Token` per scrivere, moderare e aggiornare Titolo/Gioco su Kick con rinnovo automatico del token.
- Listener backend dual-stack (IPv4 + IPv6) per callback `localhost` affidabili su Windows 11.

## [3.7.0 - 3.7.1] - 2026-12-05
- **YouTube Modalità Zero-Quota**: chat, SuperChat, Super Sticker, Member e spettatori letti a **0 unità API** (infinito), riservando l'OAuth solo a scrittura, moderazione e cambio titolo.
- **Twitch Ricompense Punti Canale**: supporto completo tramite Twitch EventSub (`channel:read:redemptions`), Messaggi Evidenziati IRC e StreamElements.

## [3.6.0 - 3.6.6] - 2026-12-04 / 2026-12-05
- **Overlay OBS Solo Suoni (`obs-sounds.html`)**: secondo overlay audio invisibile dedicato solo ai suoni Chat/Feed per avere fader separati nel Mixer di OBS.
- **12 opzioni di routing audio** indipendenti per Suoni e TTS.
- **Badge versione auto-aggiornante** nella barra superiore (App + Pannello OBS) e nel titolo finestra.
- Ingrandita la leggibilità del cassetto **✏ Stream Title & Game**.
- Fix definitivo ai messaggi doppi su Twitch e Kick quando si cambia canale al volo senza riavviare l'app.
- URL diretti OBS raccolti nella tendina chiusa *URL Diretti (Avanzati)* e guida `?` aggiornata.

## [3.5.0] - 2026-12-04
- **Overlay OBS Audio / TTS Invisibile (`obs-tts.html`)**: sorgente Browser trasparente dedicata al TTS con fader separato nel Mixer di OBS.

## [3.4.0 - 3.4.1] - 2026-12-04
- **Voci Neurali Italiane (Gratis)**: integrato motore **Microsoft Edge Neural TTS** con 9 voci italiane pure (Isabella, Diego, Elsa + 6 varianti di tono) e 4 voci inglesi.
- **Sync live del selettore di invio Multichat** tra App Desktop e Pannello OBS.

## [3.3.0] - 2026-12-04
- **🗣️ Lettore Vocale (TTS) Multipiattaforma**: lettura automatica di Chat e Feed con interruttori per piattaforma (TW/YT/KK/TT), coda anti-sovrapposizione, velocità, volume e stop istantaneo.

## [3.1.0 - 3.2.0] - 2026-12-04
- **Twitch Shared Chat (Chat Condivisa)**: avatar circolare del canale di origine accanto al logo Twitch e badge esatti del canale di origine (`source-badges`).
- **Guida `?` riorganizzata in 5 schede** (`Inizio | Token | OBS | Strumenti | Stile & Suoni`).
- Fix doppio messaggio all'invio su Twitch.

## [2.8.0 - 3.0.0] - 2026-12-03
- **👥 Persone in Chat**: elenco utenti in live diviso per piattaforma con ricerca e `@menzione` rapida.
- **👁 Contatore Spettatori Live Multipiattaforma** + widget OBS separato (`obs-viewers.html`).
- **Nuova UI con 3 Stili live** (*Obsidian Studio*, *Cyber Glass*, *Carbon Minimal*), impostazioni a tab e slider font fino a `48px`.

## [2.4.0 - 2.7.0] - 2026-12-02
- **✏ Stream Title & Game** multipiattaforma (Twitch, YouTube, Kick + copia TikTok).
- **🔊 Motore Suoni MP3/WAV personalizzati** sincronizzato tra App e OBS.
- **File OBS Auto-Connect** (`obs-dock.html`, `obs-overlay.html`) con riconnessione automatica.

## [1.0.0 - 2.3.0] - 2026-12-01
- Prima release di **OmniChat Desktop & OBS Dock**: chat unificata Twitch, YouTube, Kick, TikTok e StreamElements, scrittura multichat, moderazione rapida e Studio Temi personalizzati.
