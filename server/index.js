const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const { WebSocketServer } = require('ws');
const { ConfigStore } = require('./configStore');
const { getSystemFonts } = require('./systemFonts');
const { TwitchConnector } = require('./connectors/twitch');
const { TikTokConnector } = require('./connectors/tiktok');
const { KickConnector } = require('./connectors/kick');
const { YouTubeConnector } = require('./connectors/youtube');
const { StreamElementsConnector } = require('./connectors/streamelements');
let MsEdgeTTS = null;
let EDGE_OUTPUT_FORMAT = null;
try {
  const edgeMod = require('msedge-tts');
  MsEdgeTTS = edgeMod.MsEdgeTTS;
  EDGE_OUTPUT_FORMAT = edgeMod.OUTPUT_FORMAT;
} catch (_) {}

const NEURAL_TTS_VOICES = [
  { id: 'edge:it-IT-IsabellaNeural', label: 'Isabella (IT · Femminile · Naturale)' },
  { id: 'edge:it-IT-DiegoNeural', label: 'Diego (IT · Maschile · Naturale)' },
  { id: 'edge:it-IT-ElsaNeural', label: 'Elsa (IT · Femminile · Chiara)' },
  { id: 'edge:it-IT-DiegoNeural|pitch=-18Hz', label: 'Diego Profondo (IT · Maschile · Voce Bassa)' },
  { id: 'edge:it-IT-DiegoNeural|pitch=+16Hz', label: 'Diego Giovane (IT · Maschile · Vivace)' },
  { id: 'edge:it-IT-IsabellaNeural|pitch=+16Hz', label: 'Isabella Vivace (IT · Femminile · Brillante)' },
  { id: 'edge:it-IT-IsabellaNeural|pitch=-14Hz', label: 'Isabella Calda (IT · Femminile · Morbida)' },
  { id: 'edge:it-IT-ElsaNeural|pitch=-14Hz', label: 'Elsa Radio (IT · Femminile · Profonda)' },
  { id: 'edge:it-IT-ElsaNeural|pitch=+18Hz', label: 'Elsa Allegra (IT · Femminile · Acuta)' },
  { id: 'edge:it-IT-GiuseppeMultilingualNeural', label: 'Giuseppe (Multilingua · Auto-lingua)' },
  { id: 'edge:en-US-AriaNeural', label: 'Aria (EN-US · Femminile)' },
  { id: 'edge:en-US-GuyNeural', label: 'Guy (EN-US · Maschile)' },
  { id: 'edge:en-GB-SoniaNeural', label: 'Sonia (EN-GB · Femminile)' },
  { id: 'edge:en-GB-RyanNeural', label: 'Ryan (EN-GB · Maschile)' }
];

async function synthesizeEdgeTts(text, rawVoice, rawRate) {
  if (!MsEdgeTTS || !EDGE_OUTPUT_FORMAT) {
    throw new Error('Motore Edge Neural TTS non disponibile');
  }
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 260);
  if (!cleanText) throw new Error('Testo vuoto');

  const stripped = String(rawVoice || '').replace(/^edge:/i, '').trim();
  const [rawVoiceId, rawParams] = stripped.split('|');
  const voiceId = /^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+Neural$/.test(rawVoiceId || '')
    ? rawVoiceId
    : 'it-IT-IsabellaNeural';

  let pitchStr = '+0Hz';
  if (rawParams) {
    const m = rawParams.match(/pitch=([+-]?\d+Hz)/i);
    if (m) pitchStr = m[1];
  }

  const rateNum = Math.max(0.7, Math.min(1.6, Number(rawRate) || 1.0));
  const pct = Math.round((rateNum - 1) * 100);
  const rateStr = (pct >= 0 ? '+' : '') + pct + '%';

  const tts = new MsEdgeTTS();
  let timer = null;
  try {
    await tts.setMetadata(voiceId, EDGE_OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(cleanText, { rate: rateStr, pitch: pitchStr });
    const chunks = [];
    await Promise.race([
      (async () => {
        for await (const chunk of audioStream) {
          chunks.push(chunk);
        }
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timeout sintesi vocale')), 10000);
      })
    ]);
    return Buffer.concat(chunks);
  } finally {
    if (timer) clearTimeout(timer);
    try { tts.close(); } catch (_) {}
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm'
};

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.webm']);

function sanitizeSoundFileName(rawName) {
  const base = path.basename(String(rawName || 'suono.mp3')).trim();
  const ext = path.extname(base).toLowerCase();
  if (!AUDIO_EXTS.has(ext)) return null;
  const stem = path
    .basename(base, ext)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._ -]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return `${stem || 'suono-' + Date.now()}${ext}`;
}

function scanCustomSounds(soundsDir) {
  if (!soundsDir || !fs.existsSync(soundsDir)) return [];
  return fs
    .readdirSync(soundsDir)
    .filter((f) => AUDIO_EXTS.has(path.extname(f).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }))
    .map((file) => {
      const ext = path.extname(file).toLowerCase();
      const base = path.basename(file, ext);
      return {
        id: `custom:${file}`,
        name: base,
        file,
        ext: ext.replace('.', '').toUpperCase(),
        url: `/sounds/${encodeURIComponent(file)}`
      };
    });
}

function readBinaryBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(new Error('File troppo grande (max 12 MB)'));
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (tooLarge) return reject(new Error('File troppo grande (max 12 MB)'));
      reject(err);
    });
  });
}

function slugifyThemeId(name) {
  const slug = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return slug || `tema-${Date.now()}`;
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || '#141826').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 20;
  const g = parseInt(full.slice(2, 4), 16) || 24;
  const b = parseInt(full.slice(4, 6), 16) || 38;
  const a = Math.max(0.1, Math.min(1, Number(alpha) || 0.9));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
}

function buildCustomThemeCss(spec) {
  const id = spec.id;
  const name = String(spec.name || id).replace(/\*\//g, '');
  const fontHead = spec.fontHead || "'Inter', sans-serif";
  const fontBody = spec.fontBody || "'Inter', sans-serif";
  const bgHex = spec.bgColor || '#141826';
  const bgOpacity = spec.bgOpacity != null ? Number(spec.bgOpacity) : 0.9;
  const borderColor = spec.borderColor || '#38bdf8';
  const textColor = spec.textColor || '#f8fafc';
  const feedColor = spec.feedColor || '#6366f1';
  const radius = Math.max(0, Math.min(32, Number(spec.radius != null ? spec.radius : 14)));
  const preset = spec.preset || 'neon-bar';

  const cardBg = hexToRgba(bgHex, bgOpacity);
  const feedBg = `linear-gradient(135deg, ${hexToRgba(feedColor, 0.9)}, ${hexToRgba(borderColor, 0.72)})`;

  let extraRules = '';
  let blur = '8px';
  let shadow = `0 8px 22px ${hexToRgba(borderColor, 0.22)}`;
  let borderRule = `1px solid ${borderColor}`;

  if (preset === 'neon-bar') {
    extraRules = `.omni-root[data-theme='${id}'] .omni-item { border-left: 4px solid ${borderColor}; }\n`;
  } else if (preset === 'glass') {
    blur = '16px';
    shadow = '0 10px 28px rgba(0, 0, 0, 0.34)';
    borderRule = `1px solid ${hexToRgba(borderColor, 0.55)}`;
  } else if (preset === 'esports') {
    extraRules = `.omni-root[data-theme='${id}'] .omni-item { clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 10px 100%, 0 calc(100% - 10px)); border-left: 5px solid ${borderColor}; padding-left: 16px; }\n.omni-root[data-theme='${id}'] .omni-username { text-transform: uppercase; letter-spacing: 0.05em; }\n`;
  } else if (preset === 'comic') {
    blur = '0px';
    borderRule = `3px solid ${borderColor}`;
    shadow = `5px 5px 0px ${borderColor}`;
  }

  const metaJson = JSON.stringify({
    name,
    fontHead,
    fontBody,
    bgColor: bgHex,
    bgOpacity,
    borderColor,
    textColor,
    feedColor,
    radius,
    preset
  });

  return `/* Theme Name: ${name} */
/* Theme Meta: ${metaJson} */

.omni-root[data-theme='${id}'] {
  --font-body: ${fontBody};
  --font-head: ${fontHead};
  --card-bg: ${cardBg};
  --card-border: ${borderRule};
  --card-radius: ${radius}px;
  --card-blur: ${blur};
  --card-shadow: ${shadow};
  --text-color: ${textColor};
  --text-muted: ${hexToRgba(textColor, 0.68)};
  --username-color: ${borderColor};
  --feed-bg: ${feedBg};
  --feed-border: ${borderRule};
  --feed-title-color: #ffffff;
}
${extraRules}`;
}

function scanExternalThemes(themesDir) {
  if (!themesDir || !fs.existsSync(themesDir)) return [];
  const files = fs
    .readdirSync(themesDir)
    .filter((f) => f.toLowerCase().endsWith('.css'))
    .sort();

  const usedIds = new Set();
  return files.map((file) => {
    const rawCss = fs.readFileSync(path.join(themesDir, file), 'utf8');
    const idMatch = rawCss.match(/data-theme=['"]([^'"]+)['"]/);
    const nameMatch = rawCss.match(/\/\*\s*Theme Name:\s*(.+?)\s*\*\//i);
    const metaMatch = rawCss.match(/\/\*\s*Theme Meta:\s*(\{.+?\})\s*\*\//);
    const base = path.basename(file, '.css');
    let id = idMatch ? idMatch[1] : base;
    if (usedIds.has(id)) id = `${id}-${slugifyThemeId(base)}`;
    usedIds.add(id);

    // Se il file è stato rinominato a mano in Esplora Risorse rispetto all'ID interno, mostra il nuovo nome del file!
    const baseSlug = slugifyThemeId(base);
    const idClean = idMatch ? slugifyThemeId(idMatch[1]) : baseSlug;
    const wasRenamedManually = Boolean(idMatch) && baseSlug !== idClean && !baseSlug.endsWith(idClean);
    const name = wasRenamedManually
      ? base.replace(/[-_]+/g, ' ')
      : nameMatch
        ? nameMatch[1]
        : base.replace(/[-_]+/g, ' ');
    let meta = null;
    if (metaMatch) {
      try {
        meta = JSON.parse(metaMatch[1]);
      } catch (_) {}
    }

    return {
      id,
      name,
      file,
      meta,
      url: `/themes/${encodeURIComponent(file)}`
    };
  });
}

function buildObsLoaderHtml(port, mode) {
  const isOverlay = mode === true || mode === 'overlay' || mode === 'viewers' || mode === 'tts' || mode === 'sounds';
  const targetBase =
    mode === 'sounds'
      ? `http://127.0.0.1:${port}/?sounds=1`
      : mode === 'tts'
        ? `http://127.0.0.1:${port}/?tts=1`
        : mode === 'viewers'
          ? `http://127.0.0.1:${port}/?viewers=1`
          : isOverlay
            ? `http://127.0.0.1:${port}/?overlay=1`
            : `http://127.0.0.1:${port}/`;
  const healthUrl = `http://127.0.0.1:${port}/api/health`;
  const title =
    mode === 'sounds'
      ? 'OmniChat OBS Solo Suoni (Auto-Connect)'
      : mode === 'tts'
        ? 'OmniChat OBS Audio / TTS (Auto-Connect)'
        : mode === 'viewers'
          ? 'OmniChat OBS Contatore Spect (Auto-Connect)'
          : isOverlay
            ? 'OmniChat OBS Overlay (Auto-Connect)'
            : 'OmniChat OBS Dock (Auto-Connect)';
  const bodyBg = isOverlay ? 'transparent' : '#131620';

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: ${bodyBg};
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    }
    #frame {
      position: fixed;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
      background: ${bodyBg};
      display: none;
    }
    #frame.ready {
      display: block;
    }
    #waiting {
      position: fixed;
      inset: 0;
      display: ${isOverlay ? 'none' : 'flex'};
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 20px;
      text-align: center;
      color: #cbd5e1;
      background: #131620;
    }
    #waiting.hidden {
      display: none;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border-radius: 999px;
      background: rgba(30, 41, 59, 0.9);
      border: 1px solid rgba(148, 163, 184, 0.25);
      font-size: 13px;
      font-weight: 600;
      color: #f8fafc;
    }
    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #f59e0b;
      box-shadow: 0 0 10px rgba(245, 158, 11, 0.8);
      animation: pulse 1.4s ease-in-out infinite;
    }
    .sub {
      font-size: 11px;
      color: #94a3b8;
      max-width: 280px;
      line-height: 1.45;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.85); }
    }
  </style>
</head>
<body>
  <div id="waiting">
    <div class="pill"><span class="dot"></span><span id="wait-title">In attesa di OmniChat...</span></div>
    <div class="sub">Apri <strong>OmniChat</strong> sul Desktop: questo pannello OBS si connetterà e si aggiornerà da solo in tempo reale.</div>
  </div>
  <iframe id="frame" allow="clipboard-read; clipboard-write" allowtransparency="true"></iframe>
  <script>
    (function () {
      var HEALTH_URL = ${JSON.stringify(healthUrl)};
      var TARGET_BASE = ${JSON.stringify(targetBase)};
      var IS_OVERLAY = ${isOverlay ? 'true' : 'false'};
      var frame = document.getElementById('frame');
      var waiting = document.getElementById('waiting');
      var waitTitle = document.getElementById('wait-title');
      var activeBootId = null;
      var consecutiveFails = 0;
      var checking = false;

      function mount(bootId) {
        activeBootId = bootId;
        var sep = TARGET_BASE.indexOf('?') >= 0 ? '&' : '?';
        frame.src = TARGET_BASE + sep + 'v=' + encodeURIComponent(bootId);
        frame.classList.add('ready');
        if (waiting) waiting.classList.add('hidden');
      }

      function unmount() {
        if (activeBootId !== null) {
          activeBootId = null;
          frame.classList.remove('ready');
          frame.src = 'about:blank';
          if (waiting && !IS_OVERLAY) {
            if (waitTitle) waitTitle.textContent = 'OmniChat chiuso — in attesa del riavvio...';
            waiting.classList.remove('hidden');
          }
        }
      }

      function checkNow() {
        if (checking) return;
        checking = true;
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, 900) : null;

        fetch(HEALTH_URL + '?t=' + Date.now(), {
          cache: 'no-store',
          mode: 'cors',
          signal: controller ? controller.signal : undefined
        })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (data) {
            consecutiveFails = 0;
            var bootId = (data && data.bootId) ? String(data.bootId) : 'online';
            if (bootId !== activeBootId) {
              mount(bootId);
            }
          })
          .catch(function () {
            consecutiveFails += 1;
            if (consecutiveFails >= 2) {
              unmount();
            }
          })
          .finally(function () {
            if (timer) clearTimeout(timer);
            checking = false;
            setTimeout(checkNow, activeBootId ? 2500 : 1000);
          });
      }

      checkNow();
    })();
  </script>
</body>
</html>
`;
}

function ensureObsLoaderFiles(dataDir, port) {
  const obsDir = path.join(dataDir, 'obs');
  const dockFile = path.join(obsDir, 'obs-dock.html');
  const overlayFile = path.join(obsDir, 'obs-overlay.html');
  const viewersFile = path.join(obsDir, 'obs-viewers.html');
  const ttsFile = path.join(obsDir, 'obs-tts.html');
  const soundsFile = path.join(obsDir, 'obs-sounds.html');
  try {
    fs.mkdirSync(obsDir, { recursive: true });
    fs.writeFileSync(dockFile, buildObsLoaderHtml(port, 'dock'), 'utf8');
    fs.writeFileSync(overlayFile, buildObsLoaderHtml(port, 'overlay'), 'utf8');
    fs.writeFileSync(viewersFile, buildObsLoaderHtml(port, 'viewers'), 'utf8');
    fs.writeFileSync(ttsFile, buildObsLoaderHtml(port, 'tts'), 'utf8');
    fs.writeFileSync(soundsFile, buildObsLoaderHtml(port, 'sounds'), 'utf8');
  } catch (err) {
    console.warn('[OmniChat] Errore creazione file OBS Auto-Connect:', err.message);
  }
  return {
    obsDir,
    dockFile,
    overlayFile,
    viewersFile,
    ttsFile,
    soundsFile,
    dockAutoUrl: pathToFileURL(dockFile).href,
    overlayAutoUrl: pathToFileURL(overlayFile).href,
    viewersAutoUrl: pathToFileURL(viewersFile).href,
    ttsAutoUrl: pathToFileURL(ttsFile).href,
    soundsAutoUrl: pathToFileURL(soundsFile).href
  };
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (body.length > 512000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (_) {
        resolve({});
      }
    });
  });
}

async function startBackendServer(options = {}) {
  const port = options.port || 17420;
  const dataDir = options.dataDir || path.join(__dirname, '..', 'data');
  const themesDir = options.themesDir || path.join(__dirname, '..', 'themes');
  const soundsDir = options.soundsDir || path.join(dataDir, 'sounds');
  const publicDir = options.publicDir || path.join(__dirname, '..', 'public');
  const bootId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const obsLoaders = ensureObsLoaderFiles(dataDir, port);
  try {
    fs.mkdirSync(soundsDir, { recursive: true });
  } catch (_) {}

  const configStore = new ConfigStore(dataDir);
  const statusMap = {};
  const viewersMap = { twitch: null, youtube: null, kick: null, tiktok: null };
  const activeChatters = {
    twitch: new Map(),
    youtube: new Map(),
    kick: new Map(),
    tiktok: new Map()
  };
  const history = [];
  const clients = new Set();

  function trackChatter(platform, info = {}) {
    const p = String(platform || '').toLowerCase();
    const map = activeChatters[p];
    if (!map) return;
    const rawUser = String(info.username || info.displayName || '').trim().replace(/^@/, '');
    if (!rawUser) return;
    const key = rawUser.toLowerCase();
    const prev = map.get(key) || {};
    const roles = Array.isArray(info.roles) && info.roles.length ? info.roles : prev.roles || [];
    const source = info.source === 'active' || prev.source === 'active' ? 'active' : info.source || 'active';
    map.set(key, {
      username: rawUser,
      displayName: String(info.displayName || prev.displayName || rawUser),
      userId: info.userId ? String(info.userId) : prev.userId || '',
      roles,
      source,
      lastSeen: Date.now()
    });
    if (map.size > 500) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
  }

  function removeChatter(platform, identifier) {
    const id = String(identifier || '').trim().replace(/^@/, '').toLowerCase();
    if (!id) return;
    const targets = platform && activeChatters[platform] ? [activeChatters[platform]] : Object.values(activeChatters);
    targets.forEach((map) => {
      map.delete(id);
      for (const [k, v] of map.entries()) {
        if ((v.userId && String(v.userId).toLowerCase() === id) || String(v.username || '').toLowerCase() === id) {
          map.delete(k);
        }
      }
    });
  }

  function buildViewersPayload() {
    let total = 0;
    let liveCount = 0;
    ['twitch', 'youtube', 'kick', 'tiktok'].forEach((k) => {
      const v = viewersMap[k];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        total += v;
        liveCount += 1;
      }
    });
    return {
      twitch: viewersMap.twitch,
      youtube: viewersMap.youtube,
      kick: viewersMap.kick,
      tiktok: viewersMap.tiktok,
      total,
      liveCount
    };
  }

  function setViewerCount(platform, count) {
    if (!Object.prototype.hasOwnProperty.call(viewersMap, platform)) return;
    const normalized =
      count != null && Number.isFinite(Number(count)) && Number(count) >= 0 ? Math.floor(Number(count)) : null;
    if (viewersMap[platform] === normalized) return;
    viewersMap[platform] = normalized;
    broadcast({ type: 'viewers', payload: buildViewersPayload() });
  }

  function broadcast(packet) {
    const payload = JSON.stringify(packet);
    for (const client of clients) {
      if (client.readyState === 1) {
        client.send(payload);
      }
    }
  }

  function emitEvent(eventObj) {
    if (!eventObj) return;
    if (eventObj.kind === 'chat' || eventObj.kind === 'feed') {
      history.push(eventObj);
      if (history.length > 50) history.shift();
      if (eventObj.platform && (eventObj.username || eventObj.displayName)) {
        trackChatter(eventObj.platform, {
          username: eventObj.username || eventObj.displayName,
          displayName: eventObj.displayName || eventObj.username,
          userId: eventObj.userId || '',
          roles: eventObj.roles || [],
          source: 'active'
        });
      }
    } else if (eventObj.kind === 'delete-messages' && eventObj.userId) {
      // Rimuove subito dalla lista chi viene bannato o messo in timeout (da te o dai mod!)
      removeChatter(eventObj.platform || null, eventObj.userId);
    } else if (eventObj.kind === 'clear-chat') {
      history.length = 0;
    }
    broadcast({ type: 'event', payload: eventObj });
  }

  function setStatus(key, label, status) {
    if (!status) {
      delete statusMap[key];
    } else {
      statusMap[key] = { label, status };
    }
    broadcast({ type: 'status', payload: statusMap });
  }

  const twitch = new TwitchConnector(emitEvent, setStatus);
  const tiktok = new TikTokConnector(
    emitEvent,
    setStatus,
    (n) => setViewerCount('tiktok', n),
    (u) => trackChatter('tiktok', Object.assign({}, u, { source: 'joined' }))
  );
  const kick = new KickConnector(emitEvent, setStatus);
  const youtube = new YouTubeConnector(emitEvent, setStatus);
  const streamelements = new StreamElementsConnector(emitEvent, setStatus);

  async function pollViewerCounts() {
    const [tw, yt, kk] = await Promise.all([
      twitch.getViewerCount().catch(() => null),
      youtube.getViewerCount().catch(() => null),
      kick.getViewerCount().catch(() => null)
    ]);
    setViewerCount('twitch', tw);
    setViewerCount('youtube', yt);
    setViewerCount('kick', kk);
  }

  function connectTwitchWithConfig(cfg) {
    twitch.connect(cfg.twitchChannel, {
      oauthToken: cfg.twitchOAuthToken,
      clientId: cfg.twitchClientId,
      clientSecret: cfg.twitchClientSecret,
      refreshToken: cfg.twitchRefreshToken,
      tokenExpiresAt: cfg.twitchTokenExpiresAt,
      onTokenRefreshed: (tokenPatch) => {
        const updated = configStore.update(tokenPatch);
        broadcast({ type: 'config', payload: updated });
      }
    });
  }

  function connectYoutubeWithConfig(cfg) {
    youtube.connect(cfg.ytApiKey, cfg.ytTarget, {
      oauthToken: cfg.youtubeOAuthToken,
      clientId: cfg.ytClientId,
      clientSecret: cfg.ytClientSecret,
      refreshToken: cfg.ytRefreshToken,
      tokenExpiresAt: cfg.ytTokenExpiresAt,
      onTokenRefreshed: (tokenPatch) => {
        const updated = configStore.update(tokenPatch);
        broadcast({ type: 'config', payload: updated });
      }
    });
  }

  function connectKickWithConfig(cfg) {
    kick.connect(cfg.kickChannel, {
      oauthToken: cfg.kickOAuthToken,
      clientId: cfg.kickClientId,
      clientSecret: cfg.kickClientSecret,
      refreshToken: cfg.kickRefreshToken,
      tokenExpiresAt: cfg.kickTokenExpiresAt,
      onTokenRefreshed: (tokenPatch) => {
        const updated = configStore.update(tokenPatch);
        broadcast({ type: 'config', payload: updated });
      }
    });
  }

  let pendingKickPkce = null;

  function reconnectAll(cfg) {
    connectTwitchWithConfig(cfg);
    tiktok.connect(cfg.tiktokUsername, cfg.tiktokSignApiKey);
    connectKickWithConfig(cfg);
    connectYoutubeWithConfig(cfg);
    streamelements.connect(cfg.seJwt);
  }

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://127.0.0.1:${port}`);
    const pathname = parsedUrl.pathname;

    // CORS locale + Private Network Access (permette ai file OBS file:/// di collegarsi a 127.0.0.1)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, bootId, port }));
      return;
    }

    if (pathname === '/api/open-obs-folder' && req.method === 'POST') {
      try {
        ensureObsLoaderFiles(dataDir, port);
        if (typeof options.openFolder === 'function') {
          await options.openFolder(obsLoaders.obsDir);
        } else if (process.platform === 'win32') {
          execFile('explorer.exe', [obsLoaders.obsDir]);
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, obsDir: obsLoaders.obsDir }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/config' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          bootId,
          appVersion: require('../package.json').version,
          config: configStore.get(),
          status: statusMap,
          viewers: buildViewersPayload(),
          themes: scanExternalThemes(themesDir),
          sounds: scanCustomSounds(soundsDir),
          urls: {
            dock: `http://127.0.0.1:${port}/`,
            overlay: `http://127.0.0.1:${port}/?overlay=1`,
            viewers: `http://127.0.0.1:${port}/?viewers=1`,
            tts: `http://127.0.0.1:${port}/?tts=1`,
            sounds: `http://127.0.0.1:${port}/?sounds=1`,
            dockAuto: obsLoaders.dockAutoUrl,
            overlayAuto: obsLoaders.overlayAutoUrl,
            viewersAuto: obsLoaders.viewersAutoUrl,
            ttsAuto: obsLoaders.ttsAutoUrl,
            soundsAuto: obsLoaders.soundsAutoUrl,
            dockFile: obsLoaders.dockFile,
            overlayFile: obsLoaders.overlayFile,
            viewersFile: obsLoaders.viewersFile,
            ttsFile: obsLoaders.ttsFile,
            soundsFile: obsLoaders.soundsFile
          },
          themesDir,
          soundsDir
        })
      );
      return;
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      const patch = await readJsonBody(req);
      const prev = configStore.get();
      const next = configStore.update(patch);

      // Riconnetti solo i connettori effettivamente modificati
      if (
        prev.twitchChannel !== next.twitchChannel ||
        prev.twitchOAuthToken !== next.twitchOAuthToken ||
        prev.twitchClientId !== next.twitchClientId ||
        prev.twitchClientSecret !== next.twitchClientSecret ||
        prev.twitchRefreshToken !== next.twitchRefreshToken
      ) {
        connectTwitchWithConfig(next);
      }
      if (prev.tiktokUsername !== next.tiktokUsername || prev.tiktokSignApiKey !== next.tiktokSignApiKey) {
        tiktok.connect(next.tiktokUsername, next.tiktokSignApiKey);
      }
      if (
        prev.kickChannel !== next.kickChannel ||
        prev.kickOAuthToken !== next.kickOAuthToken ||
        prev.kickClientId !== next.kickClientId ||
        prev.kickClientSecret !== next.kickClientSecret ||
        prev.kickRefreshToken !== next.kickRefreshToken
      ) {
        connectKickWithConfig(next);
      }
      if (
        prev.ytApiKey !== next.ytApiKey ||
        prev.ytTarget !== next.ytTarget ||
        prev.youtubeOAuthToken !== next.youtubeOAuthToken ||
        prev.ytClientId !== next.ytClientId ||
        prev.ytClientSecret !== next.ytClientSecret ||
        prev.ytRefreshToken !== next.ytRefreshToken
      ) {
        connectYoutubeWithConfig(next);
      }
      if (prev.seJwt !== next.seJwt) streamelements.connect(next.seJwt);

      broadcast({ type: 'config', payload: next });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, config: next }));
      return;
    }

    if (pathname === '/api/themes' && req.method === 'GET') {
      const themes = scanExternalThemes(themesDir);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ themes, themesDir }));
      return;
    }

    if (pathname === '/api/sounds' && req.method === 'GET') {
      const sounds = scanCustomSounds(soundsDir);
      broadcast({ type: 'sounds', payload: sounds });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ sounds, soundsDir }));
      return;
    }

    if (pathname === '/api/open-sounds-folder' && req.method === 'POST') {
      try {
        fs.mkdirSync(soundsDir, { recursive: true });
        if (typeof options.openFolder === 'function') {
          await options.openFolder(soundsDir);
        } else if (process.platform === 'win32') {
          execFile('explorer.exe', [soundsDir]);
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, soundsDir }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/upload-sound' && req.method === 'POST') {
      try {
        fs.mkdirSync(soundsDir, { recursive: true });
        const rawName = parsedUrl.searchParams.get('name') || '';
        const safeName = sanitizeSoundFileName(rawName);
        if (!safeName) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Formato non supportato (usa .mp3, .wav, .ogg, .m4a)' }));
          return;
        }
        const buf = await readBinaryBody(req, 12 * 1024 * 1024);
        if (!buf || buf.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'File vuoto' }));
          return;
        }
        const fullPath = path.resolve(soundsDir, safeName);
        if (!fullPath.startsWith(path.resolve(soundsDir))) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Nome file non valido' }));
          return;
        }
        fs.writeFileSync(fullPath, buf);
        const sounds = scanCustomSounds(soundsDir);
        broadcast({ type: 'sounds', payload: sounds });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, id: `custom:${safeName}`, file: safeName, sounds }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/delete-sound' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const fileName = body.file ? path.basename(String(body.file)) : '';
        if (!fileName) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'File mancante' }));
          return;
        }
        const fullPath = path.resolve(soundsDir, fileName);
        if (fullPath.startsWith(path.resolve(soundsDir)) && fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }
        const targetId = `custom:${fileName}`;
        const curCfg = configStore.get();
        const cfgPatch = {};
        if (curCfg.soundChat === targetId) cfgPatch.soundChat = 'none';
        if (curCfg.soundFeed === targetId) cfgPatch.soundFeed = 'none';
        if (Object.keys(cfgPatch).length > 0) {
          const nextCfg = configStore.update(cfgPatch);
          broadcast({ type: 'config', payload: nextCfg });
        }
        const sounds = scanCustomSounds(soundsDir);
        broadcast({ type: 'sounds', payload: sounds });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, sounds }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/fonts' && req.method === 'GET') {
      const fonts = await getSystemFonts();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ fonts }));
      return;
    }

    if (pathname === '/api/open-themes-folder' && req.method === 'POST') {
      try {
        fs.mkdirSync(themesDir, { recursive: true });
        if (typeof options.openFolder === 'function') {
          await options.openFolder(themesDir);
        } else if (process.platform === 'win32') {
          execFile('explorer.exe', [themesDir]);
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, themesDir }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/create-theme' && req.method === 'POST') {
      try {
        fs.mkdirSync(themesDir, { recursive: true });
        const body = await readJsonBody(req);
        const existing = scanExternalThemes(themesDir);
        const rawName = String(body.name || '').trim() || `${11 + existing.length} - Nuovo Tema`;

        // Se stiamo modificando un tema esistente, riusa ID e file (o aggiorna nome file pulito)
        const editFile = body.editFile ? path.basename(String(body.editFile)) : '';
        let id = body.editId ? slugifyThemeId(body.editId) : slugifyThemeId(rawName);
        if (!body.editId && existing.some((t) => t.id === id)) {
          id = `${id}-${Date.now().toString().slice(-3)}`;
        }
        const fileName = `${id}.css`;
        const fullPath = path.join(themesDir, fileName);

        // Se in modifica il nome file è cambiato, rimuove il vecchio file per evitare duplicati
        if (editFile && editFile !== fileName) {
          const oldPath = path.resolve(themesDir, editFile);
          if (oldPath.startsWith(path.resolve(themesDir)) && fs.existsSync(oldPath)) {
            fs.unlinkSync(oldPath);
          }
        }

        const cssText = buildCustomThemeCss(Object.assign({}, body, { id, name: rawName }));
        fs.writeFileSync(fullPath, cssText, 'utf8');

        const updatedThemes = scanExternalThemes(themesDir);
        broadcast({ type: 'themes', payload: updatedThemes });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, id, fileName, themes: updatedThemes }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/delete-theme' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const targetId = String(body.id || '').trim();
        const targetFile = body.file ? path.basename(String(body.file)) : '';
        const existing = scanExternalThemes(themesDir);
        const found = existing.find((t) => (targetFile && t.file === targetFile) || (targetId && t.id === targetId));

        if (!found) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Tema esterno non trovato' }));
          return;
        }

        const fullPath = path.resolve(themesDir, found.file);
        if (fullPath.startsWith(path.resolve(themesDir)) && fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }

        const updatedThemes = scanExternalThemes(themesDir);
        // Se il tema eliminato era attivo, torna a neon-cyber
        const cur = configStore.get();
        if (cur.theme === found.id) {
          const next = configStore.update({ theme: 'neon-cyber' });
          broadcast({ type: 'config', payload: next });
        }
        broadcast({ type: 'themes', payload: updatedThemes });

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, deleted: found.id, themes: updatedThemes }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/test-burst' && req.method === 'POST') {
      emitEvent({
        kind: 'chat',
        platform: 'twitch',
        displayName: 'KuroStream',
        color: '#c084fc',
        roles: ['mod'],
        text: 'OmniChat App Desktop + Pannello OBS sincronizzati in tempo reale! 🔥'
      });
      emitEvent({
        kind: 'feed',
        platform: 'kick',
        feedType: 'follow',
        username: 'VerdeKick99',
        actionText: 'ha iniziato a seguirti su Kick!'
      });
      emitEvent({
        kind: 'feed',
        platform: 'youtube',
        feedType: 'superchat',
        tag: 'SuperChat',
        username: 'MarcoTech',
        actionText: 'ha inviato una SuperChat',
        amountLabel: '10 €',
        message: 'App pazzesca, 100% elastica su OBS!'
      });
      emitEvent({
        kind: 'feed',
        platform: 'tiktok',
        feedType: 'gift',
        tag: 'TikTok Gift',
        username: 'SofiaTok',
        actionText: 'ha inviato Galassia',
        amountLabel: 'x1 (1000 💎)'
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (pathname === '/api/clear' && req.method === 'POST') {
      emitEvent({ kind: 'clear-chat' });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Invio messaggi multistream (Tutte: Twitch + YouTube + Kick, escluso TikTok) o singola piattaforma
    if (pathname === '/api/chat/send' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const text = String(body.text || '').trim();
      const target = String(body.target || 'all').toLowerCase();
      if (!text) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Messaggio vuoto' }));
        return;
      }

      const targets =
        target === 'all'
          ? ['twitch', 'youtube', 'kick'].filter((p) => {
              if (p === 'twitch') return twitch.canWrite();
              if (p === 'youtube') return youtube.canWrite();
              if (p === 'kick') return kick.canWrite();
              return false;
            })
          : [target];

      if (targets.length === 0) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: false,
            sent: [],
            errors: ['Nessuna piattaforma abilitata alla scrittura: inserisci almeno un Token OAuth in ⚙ (Twitch/YouTube/Kick).']
          })
        );
        return;
      }

      const sent = [];
      const errors = [];
      await Promise.all(
        targets.map(async (plat) => {
          let r = { ok: false, error: 'Piattaforma non supportata' };
          if (plat === 'twitch') r = await twitch.sendMessage(text);
          else if (plat === 'youtube') r = await youtube.sendMessage(text);
          else if (plat === 'kick') r = await kick.sendMessage(text);

          if (r.ok) sent.push(plat);
          else errors.push(`${plat.toUpperCase()}: ${r.error}`);
        })
      );

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: sent.length > 0, sent, errors }));
      return;
    }

    // Moderazione rapida (Elimina messaggio / Timeout 10m / Ban) su Twitch, YouTube, Kick
    if (pathname === '/api/chat/moderate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const plat = String(body.platform || '').toLowerCase();
      const action = String(body.action || '').toLowerCase();
      let result = { ok: false, error: 'Moderazione non disponibile per questa piattaforma' };

      if (plat === 'twitch') result = await twitch.moderate(action, body);
      else if (plat === 'youtube') result = await youtube.moderate(action, body);
      else if (plat === 'kick') result = await kick.moderate(action, body);

      if (result && result.ok && (action === 'ban' || action === 'timeout')) {
        removeChatter(plat, body.userId || body.username);
        if (body.username) removeChatter(plat, body.username);
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(result));
      return;
    }

    // Avvia flusso OAuth 2.1 PKCE Kick 1-Click per ottenere Access Token + Refresh Token automatico
    if (pathname === '/api/auth/kick/start' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const cur = configStore.get();
      const clientId = String(body.kickClientId || cur.kickClientId || '').trim();
      const clientSecret = String(body.kickClientSecret || cur.kickClientSecret || '').trim();
      if (!clientId || !clientSecret) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: false,
            error: 'Inserisci prima Kick OAuth Client ID e Client Secret (da kick.com/settings/developer).'
          })
        );
        return;
      }

      configStore.update({ kickClientId: clientId, kickClientSecret: clientSecret });
      const codeVerifier = crypto.randomBytes(32).toString('base64url');
      const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
      const state = crypto.randomBytes(16).toString('hex');
      const redirectUri = `http://localhost:${port}/api/auth/kick/callback`;
      pendingKickPkce = { codeVerifier, state, redirectUri };

      const authUrl =
        'https://id.kick.com/oauth/authorize?' +
        new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: redirectUri,
          scope: 'user:read channel:read channel:write chat:write moderation:ban',
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          state
        })
          .toString()
          .replace(/\+/g, '%20');

      if (typeof options.openExternal === 'function') {
        await options.openExternal(authUrl);
      } else if (process.platform === 'win32') {
        execFile('cmd.exe', ['/c', 'start', '', authUrl]);
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, authUrl }));
      return;
    }

    // Callback OAuth 2.1 PKCE Kick
    if (pathname === '/api/auth/kick/callback' && req.method === 'GET') {
      const code = parsedUrl.searchParams.get('code') || '';
      const errMsg = parsedUrl.searchParams.get('error_description') || parsedUrl.searchParams.get('error') || '';
      const renderHtml = (title, msg, ok) =>
        `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>${title}</title>` +
        `<style>body{font-family:Segoe UI,sans-serif;background:#0e121b;color:#f8fafc;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}` +
        `.card{max-width:460px;padding:24px 28px;border-radius:14px;background:#161c2c;border:1px solid ${ok ? '#22c55e' : '#ef4444'};text-align:center}` +
        `h2{margin:0 0 10px;color:${ok ? '#4ade80' : '#f87171'}}p{margin:0;color:#cbd5e1;line-height:1.5}</style></head>` +
        `<body><div class="card"><h2>${title}</h2><p>${msg}</p></div></body></html>`;

      if (errMsg || !code || !pendingKickPkce) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml('Autorizzazione Kick annullata', errMsg || 'Codice OAuth mancante o sessione scaduta.', false));
        return;
      }

      const cur = configStore.get();
      const { codeVerifier, redirectUri } = pendingKickPkce;
      pendingKickPkce = null;
      try {
        const tokenParams = new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: cur.kickClientId,
          client_secret: cur.kickClientSecret,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
          code
        });
        const tRes = await fetch('https://id.kick.com/oauth/token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
            'User-Agent': 'OmniChat/3.8'
          },
          body: tokenParams.toString(),
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined
        });
        const rawText = await tRes.text();
        let tData = {};
        try {
          tData = rawText ? JSON.parse(rawText) : {};
        } catch (_) {
          throw new Error(`Risposta non valida da Kick (HTTP ${tRes.status}): ${rawText.slice(0, 120)}`);
        }
        if (!tRes.ok || !tData.access_token) {
          throw new Error(tData.error_description || tData.message || tData.error || `HTTP ${tRes.status}`);
        }

        const expiresIn = Number(tData.expires_in) || 7200;
        const next = configStore.update({
          kickOAuthToken: String(tData.access_token).trim(),
          kickRefreshToken: String(tData.refresh_token || cur.kickRefreshToken || '').trim(),
          kickTokenExpiresAt: Date.now() + expiresIn * 1000
        });
        connectKickWithConfig(next);
        broadcast({ type: 'config', payload: next });

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          renderHtml(
            '✓ Kick collegato!',
            'Rinnovo automatico del token Kick attivato per OmniChat (Scrittura in chat, Timeout/Ban e Titolo/Gioco). Puoi chiudere questa scheda e tornare su OmniChat!',
            true
          )
        );
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml('Errore collegamento Kick', `Dettaglio: ${err.message}`, false));
      }
      return;
    }

    // Avvia flusso OAuth Twitch 1-Click per ottenere Access Token + Refresh Token automatico
    if (pathname === '/api/auth/twitch/start' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const cur = configStore.get();
      const clientId = String(body.twitchClientId || cur.twitchClientId || '').trim();
      const clientSecret = String(body.twitchClientSecret || cur.twitchClientSecret || '').trim();
      if (!clientId || !clientSecret) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: false,
            error: 'Inserisci prima Twitch Client ID e Client Secret (da dev.twitch.tv/console/apps).'
          })
        );
        return;
      }

      configStore.update({ twitchClientId: clientId, twitchClientSecret: clientSecret });
      const redirectUri = `http://localhost:${port}/api/auth/twitch/callback`;
      const authUrl =
        'https://id.twitch.tv/oauth2/authorize?' +
        new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope:
            'chat:read chat:edit user:write:chat moderator:manage:chat_messages moderator:manage:banned_users channel:manage:broadcast moderator:read:chatters channel:read:redemptions'
        }).toString();

      if (typeof options.openExternal === 'function') {
        await options.openExternal(authUrl);
      } else if (process.platform === 'win32') {
        execFile('cmd.exe', ['/c', 'start', '', authUrl]);
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, authUrl }));
      return;
    }

    // Callback OAuth Twitch -> scambia code con access_token + refresh_token e salva!
    if (pathname === '/api/auth/twitch/callback' && req.method === 'GET') {
      const code = parsedUrl.searchParams.get('code');
      const errParam = parsedUrl.searchParams.get('error_description') || parsedUrl.searchParams.get('error');
      const renderHtml = (title, msg, ok) =>
        `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>${title}</title>` +
        `<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0e111b;color:#f8fafc;font-family:Inter,Segoe UI,sans-serif;text-align:center;padding:20px}` +
        `.box{max-width:440px;padding:28px;border-radius:16px;background:#161b2c;border:1px solid ${ok ? '#9146ff' : '#ef4444'}}h2{margin:0 0 10px;color:${ok ? '#c084fc' : '#f87171'}}p{margin:0;color:#cbd5e1;font-size:14px;line-height:1.5}</style></head>` +
        `<body><div class="box"><h2>${title}</h2><p>${msg}</p></div></body></html>`;

      if (errParam || !code) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml('Autorizzazione Twitch annullata', `Twitch ha restituito: ${errParam || 'nessun codice'}. Puoi chiudere questa scheda.`, false));
        return;
      }

      const cur = configStore.get();
      const redirectUri = `http://localhost:${port}/api/auth/twitch/callback`;
      try {
        const tokenRes = await fetch('https://id.twitch.tv/oauth2/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: cur.twitchClientId,
            client_secret: cur.twitchClientSecret,
            code,
            grant_type: 'authorization_code',
            redirect_uri: redirectUri
          }).toString()
        });
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok || !tokenData.access_token) {
          throw new Error(tokenData.message || tokenData.error || `HTTP ${tokenRes.status}`);
        }

        const expiresAt = Date.now() + (Number(tokenData.expires_in) || 14000) * 1000;
        const patch = {
          twitchOAuthToken: tokenData.access_token,
          twitchTokenExpiresAt: expiresAt
        };
        if (tokenData.refresh_token) {
          patch.twitchRefreshToken = tokenData.refresh_token;
        }
        const next = configStore.update(patch);
        connectTwitchWithConfig(next);
        broadcast({ type: 'config', payload: next });

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          renderHtml(
            '✓ Twitch collegato!',
            'Rinnovo automatico del token Twitch attivato per OmniChat (inclusi invio Helix con message_id, Elimina, Timeout e Ban). Puoi chiudere questa scheda e tornare su OmniChat!',
            true
          )
        );
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml('Errore collegamento Twitch', `Dettaglio: ${err.message}`, false));
      }
      return;
    }

    // Avvia flusso OAuth Google 1-Click per ottenere Access Token + Refresh Token automatico YouTube
    if (pathname === '/api/auth/youtube/start' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const cur = configStore.get();
      const clientId = String(body.ytClientId || cur.ytClientId || '').trim();
      const clientSecret = String(body.ytClientSecret || cur.ytClientSecret || '').trim();
      if (!clientId || !clientSecret) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: false,
            error: 'Inserisci prima YouTube OAuth Client ID e Client Secret (da Google Cloud Console).'
          })
        );
        return;
      }

      // Salva subito Client ID e Secret
      configStore.update({ ytClientId: clientId, ytClientSecret: clientSecret });
      const redirectUri = `http://127.0.0.1:${port}/api/auth/youtube/callback`;
      const authUrl =
        'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: 'https://www.googleapis.com/auth/youtube.force-ssl',
          access_type: 'offline',
          prompt: 'consent'
        }).toString();

      if (typeof options.openExternal === 'function') {
        await options.openExternal(authUrl);
      } else if (process.platform === 'win32') {
        execFile('cmd.exe', ['/c', 'start', '', authUrl]);
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, authUrl }));
      return;
    }

    // Callback OAuth Google -> scambia code con access_token + refresh_token e salva!
    if (pathname === '/api/auth/youtube/callback' && req.method === 'GET') {
      const code = parsedUrl.searchParams.get('code');
      const errParam = parsedUrl.searchParams.get('error');
      const renderHtml = (title, msg, ok) =>
        `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>${title}</title>` +
        `<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0e111b;color:#f8fafc;font-family:Inter,Segoe UI,sans-serif;text-align:center;padding:20px}` +
        `.box{max-width:440px;padding:28px;border-radius:16px;background:#161b2c;border:1px solid ${ok ? '#22c55e' : '#ef4444'}}h2{margin:0 0 10px;color:${ok ? '#4ade80' : '#f87171'}}p{margin:0;color:#cbd5e1;font-size:14px;line-height:1.5}</style></head>` +
        `<body><div class="box"><h2>${title}</h2><p>${msg}</p></div></body></html>`;

      if (errParam || !code) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml('Autorizzazione annullata', `Google ha restituito: ${errParam || 'nessun codice'}. Puoi chiudere questa scheda.`, false));
        return;
      }

      const cur = configStore.get();
      const redirectUri = `http://127.0.0.1:${port}/api/auth/youtube/callback`;
      try {
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: cur.ytClientId,
            client_secret: cur.ytClientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code'
          }).toString()
        });
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || tokenData.error || `HTTP ${tokenRes.status}`);
        }

        const expiresAt = Date.now() + (Number(tokenData.expires_in) || 3500) * 1000;
        const patch = {
          youtubeOAuthToken: tokenData.access_token,
          ytTokenExpiresAt: expiresAt
        };
        if (tokenData.refresh_token) {
          patch.ytRefreshToken = tokenData.refresh_token;
        }
        const next = configStore.update(patch);
        connectYoutubeWithConfig(next);
        broadcast({ type: 'config', payload: next });

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          renderHtml(
            '✓ YouTube collegato!',
            'Rinnovo automatico del token attivato per OmniChat (si aggiornerà da solo ogni ~50 minuti). Puoi chiudere questa scheda e tornare su OmniChat!',
            true
          )
        );
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml('Errore collegamento YouTube', `Dettaglio: ${err.message}`, false));
      }
      return;
    }

    // Elenco Persone in Chat multipiattaforma (Twitch connessi in tempo reale, TikTok entrati+attivi, YT/Kick attivi recenti)
    if (pathname === '/api/chatters' && req.method === 'GET') {
      const twRes = await twitch.getChatters().catch(() => ({ ok: false, users: [], total: 0 }));
      const now = Date.now();
      const STALE_MS = 20 * 60 * 1000; // Rimuove utenti inattivi da >20 min su YT/Kick/TikTok

      ['youtube', 'kick', 'tiktok'].forEach((p) => {
        const m = activeChatters[p];
        for (const [k, v] of m.entries()) {
          if (v.lastSeen && now - v.lastSeen > STALE_MS) m.delete(k);
        }
      });

      // Su Twitch, se Helix getChatters risponde ok, è la fonte autoritativa: chi è uscito o è stato bannato sparisce subito!
      const twMerged = new Map();
      if (twRes && twRes.ok && Array.isArray(twRes.users)) {
        const liveKeys = new Set();
        twRes.users.forEach((u) => {
          const key = String(u.username || u.displayName || '').toLowerCase();
          if (!key) return;
          liveKeys.add(key);
          const prev = activeChatters.twitch.get(key);
          twMerged.set(key, {
            platform: 'twitch',
            username: u.username,
            displayName: u.displayName || (prev && prev.displayName) || u.username,
            userId: u.userId || (prev && prev.userId) || '',
            roles: (prev && prev.roles) || [],
            source: prev ? prev.source : 'connected',
            lastSeen: (prev && prev.lastSeen) || 0
          });
        });
        // Pulisce da activeChatters.twitch chi non è più nella live
        for (const k of Array.from(activeChatters.twitch.keys())) {
          if (!liveKeys.has(k)) activeChatters.twitch.delete(k);
        }
      } else {
        for (const [k, v] of activeChatters.twitch.entries()) {
          if (!v.lastSeen || now - v.lastSeen <= STALE_MS) {
            twMerged.set(k, Object.assign({ platform: 'twitch' }, v));
          }
        }
      }

      const sortUsers = (arr) =>
        arr.sort((a, b) => {
          // Prima chi ha scritto di recente, poi alfabetico
          if ((b.lastSeen || 0) !== (a.lastSeen || 0)) return (b.lastSeen || 0) - (a.lastSeen || 0);
          return String(a.displayName || a.username).localeCompare(String(b.displayName || b.username), 'it', {
            sensitivity: 'base'
          });
        });

      const platforms = {
        twitch: sortUsers(Array.from(twMerged.values())),
        youtube: sortUsers(Array.from(activeChatters.youtube.values()).map((v) => Object.assign({ platform: 'youtube' }, v))),
        kick: sortUsers(Array.from(activeChatters.kick.values()).map((v) => Object.assign({ platform: 'kick' }, v))),
        tiktok: sortUsers(Array.from(activeChatters.tiktok.values()).map((v) => Object.assign({ platform: 'tiktok' }, v)))
      };

      const counts = {
        twitch: Math.max(platforms.twitch.length, (twRes && twRes.total) || 0),
        youtube: platforms.youtube.length,
        kick: platforms.kick.length,
        tiktok: platforms.tiktok.length
      };
      counts.total = counts.twitch + counts.youtube + counts.kick + counts.tiktok;

      let twitchNote = '';
      if (twRes && twRes.needScope) {
        twitchNote = 'Per vedere anche i lurker silenziosi su Twitch, riclicca una volta "🔑 Collega Twitch" in ⚙ → Token.';
      } else if (twRes && twRes.needAuth && configStore.get().twitchChannel) {
        twitchNote = 'Collega Twitch OAuth in ⚙ → Token per vedere anche i lurker silenziosi (ora mostra solo chi scrive).';
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, platforms, counts, twitchNote }));
      return;
    }

    if (pathname === '/api/chatters/clear' && req.method === 'POST') {
      Object.values(activeChatters).forEach((m) => m.clear());
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Lettura Titolo Live & Gioco correnti da Twitch, YouTube e Kick
    if (pathname === '/api/stream-info' && req.method === 'GET') {
      const [twInfo, ytInfo, kkInfo] = await Promise.all([
        twitch.getStreamInfo().catch((e) => ({ ok: false, error: e.message })),
        youtube.getStreamInfo().catch((e) => ({ ok: false, error: e.message })),
        kick.getStreamInfo().catch((e) => ({ ok: false, error: e.message }))
      ]);

      const title =
        (twInfo && twInfo.ok && twInfo.title) ||
        (ytInfo && ytInfo.ok && ytInfo.title) ||
        (kkInfo && kkInfo.ok && kkInfo.title) ||
        '';
      const gameName =
        (twInfo && twInfo.ok && twInfo.gameName) ||
        (kkInfo && kkInfo.ok && kkInfo.gameName) ||
        '';
      const twitchGameId = (twInfo && twInfo.ok && twInfo.gameId) || '';
      const ytStudioUrl =
        (ytInfo && ytInfo.ok && ytInfo.studioUrl) || 'https://studio.youtube.com/channel/UC/livestreaming';

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          title,
          gameName,
          twitchGameId,
          ytStudioUrl,
          platforms: {
            twitch: Object.assign({ canUpdate: twitch.canWrite() }, twInfo),
            youtube: Object.assign({ canUpdate: youtube.canWrite() }, ytInfo),
            kick: Object.assign({ canUpdate: kick.canWrite() }, kkInfo)
          }
        })
      );
      return;
    }

    // Ricerca giochi / categorie (Twitch Helix prioritario, fallback Kick API)
    if (pathname === '/api/stream-info/search-games' && req.method === 'GET') {
      const q = parsedUrl.searchParams.get('q') || '';
      let games = [];
      if (q.trim().length >= 2) {
        games = await twitch.searchGames(q);
        if (!games.length) {
          games = await kick.searchGames(q);
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, games }));
      return;
    }

    // Aggiornamento Titolo Live & Gioco su Twitch, YouTube e Kick in parallelo
    if (pathname === '/api/stream-info/update' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      const gameName = String(body.gameName || '').trim();
      const twitchGameId = String(body.twitchGameId || '').trim();
      const ytAppendGame = Boolean(body.ytAppendGame);
      const requested = Array.isArray(body.targets)
        ? body.targets.map((t) => String(t).toLowerCase())
        : ['twitch', 'youtube', 'kick'];

      if (!title && !gameName) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, updated: [], errors: ['Inserisci almeno un Titolo o un Gioco'] }));
        return;
      }

      const updated = [];
      const errors = [];
      let ytStudioUrl = '';

      await Promise.all(
        requested.map(async (plat) => {
          let r = { ok: false, error: 'Piattaforma non supportata' };
          if (plat === 'twitch') {
            r = await twitch.updateStreamInfo({ title, gameName, gameId: twitchGameId });
          } else if (plat === 'youtube') {
            r = await youtube.updateStreamInfo({ title, gameName, appendGameToTitle: ytAppendGame });
            if (r && r.studioUrl) ytStudioUrl = r.studioUrl;
          } else if (plat === 'kick') {
            r = await kick.updateStreamInfo({ title, gameName });
          }
          if (r.ok) updated.push(plat);
          else errors.push(`${plat.toUpperCase()}: ${r.error}`);
        })
      );

      if (updated.length > 0) {
        broadcast({
          type: 'stream-info',
          payload: { title, gameName, twitchGameId, ytStudioUrl }
        });
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: updated.length > 0, updated, errors, ytStudioUrl }));
      return;
    }

    // Pulsante 1-click per aprire YouTube Studio (scheda esatta della live attiva)
    if (pathname === '/api/open-yt-studio' && req.method === 'POST') {
      const body = await readJsonBody(req);
      let url = String(body.url || '').trim();
      if (!/^https:\/\/studio\.youtube\.com\//i.test(url)) {
        const info = await youtube.getStreamInfo().catch(() => null);
        url = (info && info.ok && info.studioUrl) || 'https://studio.youtube.com/';
      }
      if (typeof options.openExternal === 'function') {
        await options.openExternal(url);
      } else if (process.platform === 'win32') {
        execFile('cmd.exe', ['/c', 'start', '', url]);
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, url }));
      return;
    }

    // Pulsante 1-click per aprire la pagina Live ufficiale TikTok nel browser
    if (pathname === '/api/open-tiktok-live' && req.method === 'POST') {
      const cfg = configStore.get();
      const user = String(cfg.tiktokUsername || '').trim().replace(/^@/, '');
      const url = user ? `https://www.tiktok.com/@${encodeURIComponent(user)}/live` : 'https://www.tiktok.com/live';
      if (typeof options.openExternal === 'function') {
        await options.openExternal(url);
      } else if (process.platform === 'win32') {
        execFile('cmd.exe', ['/c', 'start', '', url]);
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, url }));
      return;
    }

    // Serve temi CSS esterni dalla cartella themesDir
    if (pathname.startsWith('/themes/')) {
      const fileName = decodeURIComponent(pathname.slice('/themes/'.length));
      const fullPath = path.resolve(themesDir, fileName);
      if (fullPath.startsWith(path.resolve(themesDir)) && fs.existsSync(fullPath)) {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        res.end(fs.readFileSync(fullPath));
        return;
      }
      res.writeHead(404);
      res.end('Theme not found');
      return;
    }

    if (pathname === '/api/tts/voices' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, voices: NEURAL_TTS_VOICES }));
      return;
    }

    if (pathname === '/api/tts' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const buf = await synthesizeEdgeTts(body.text, body.voice, body.rate);
        res.writeHead(200, {
          'Content-Type': 'audio/mpeg',
          'Content-Length': buf.length,
          'Cache-Control': 'no-store'
        });
        res.end(buf);
      } catch (err) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err && err.message ? err.message : 'Errore TTS' }));
      }
      return;
    }

    // Serve suoni personalizzati (MP3 / WAV / OGG / M4A) dalla cartella soundsDir
    if (pathname.startsWith('/sounds/')) {
      const fileName = decodeURIComponent(pathname.slice('/sounds/'.length));
      const fullPath = path.resolve(soundsDir, fileName);
      if (fullPath.startsWith(path.resolve(soundsDir)) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        const buf = fs.readFileSync(fullPath);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': buf.length,
          'Accept-Ranges': 'bytes'
        });
        res.end(buf);
        return;
      }
      res.writeHead(404);
      res.end('Sound not found');
      return;
    }

    // Serve file statici da publicDir
    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safeFile = path.resolve(publicDir, relPath);
    if (safeFile.startsWith(path.resolve(publicDir)) && fs.existsSync(safeFile) && fs.statSync(safeFile).isFile()) {
      const ext = path.extname(safeFile).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(fs.readFileSync(safeFile));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  // Precarica le font del PC all'avvio del backend (in background, una sola volta)
  getSystemFonts().catch(() => {});

  // Keepalive ping ogni 15s per tenere sempre viva la connessione con OBS
  const wsKeepalive = setInterval(() => {
    for (const client of clients) {
      if (client.readyState === 1) {
        try {
          client.ping();
        } catch (_) {}
      }
    }
  }, 15000);

  wss.on('connection', async (ws) => {
    clients.add(ws);
    const systemFonts = await getSystemFonts().catch(() => []);
    if (ws.readyState !== 1) return;
    ws.send(
      JSON.stringify({
        type: 'init',
        payload: {
          bootId,
          appVersion: require('../package.json').version,
          config: configStore.get(),
          status: statusMap,
          viewers: buildViewersPayload(),
          themes: scanExternalThemes(themesDir),
          sounds: scanCustomSounds(soundsDir),
          ttsVoices: NEURAL_TTS_VOICES,
          systemFonts,
          history,
          urls: {
            dock: `http://127.0.0.1:${port}/`,
            overlay: `http://127.0.0.1:${port}/?overlay=1`,
            viewers: `http://127.0.0.1:${port}/?viewers=1`,
            tts: `http://127.0.0.1:${port}/?tts=1`,
            sounds: `http://127.0.0.1:${port}/?sounds=1`,
            dockAuto: obsLoaders.dockAutoUrl,
            overlayAuto: obsLoaders.overlayAutoUrl,
            viewersAuto: obsLoaders.viewersAutoUrl,
            ttsAuto: obsLoaders.ttsAutoUrl,
            soundsAuto: obsLoaders.soundsAutoUrl,
            dockFile: obsLoaders.dockFile,
            overlayFile: obsLoaders.overlayFile,
            viewersFile: obsLoaders.viewersFile,
            ttsFile: obsLoaders.ttsFile,
            soundsFile: obsLoaders.soundsFile
          },
          themesDir,
          soundsDir
        }
      })
    );

    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, resolve);
  });

  // Avvia connessioni salvate all'apertura
  reconnectAll(configStore.get());
  const initialViewerPoll = setTimeout(() => {
    pollViewerCounts().catch(() => {});
  }, 3000);
  const viewerPollInterval = setInterval(() => {
    pollViewerCounts().catch(() => {});
  }, 20000);

  console.log(`[OmniChat] Backend attivo su http://127.0.0.1:${port}/`);

  return {
    port,
    stop: async () => {
      clearTimeout(initialViewerPoll);
      clearInterval(viewerPollInterval);
      clearInterval(wsKeepalive);
      twitch.disconnect();
      tiktok.disconnect();
      kick.disconnect();
      youtube.disconnect();
      streamelements.disconnect();
      wss.close();
      await new Promise((r) => server.close(r));
    }
  };
}

if (require.main === module) {
  startBackendServer({ port: Number(process.env.PORT) || 17420 }).catch((err) => {
    console.error('[OmniChat] Errore avvio server:', err);
    process.exit(1);
  });
}

module.exports = { startBackendServer };
