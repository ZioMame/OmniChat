(function (global) {
  'use strict';

  const CHAT_SOUNDS = [
    { id: 'none', label: '🔇 Disattivato (Silenzioso)' },
    { id: 'mechanical', label: '🎹 Tastiera Meccanica (Thock)' },
    { id: 'mech-clicky', label: '🖱️ Tastiera Meccanica Clicky (Blue)' },
    { id: 'mech-burst', label: '⌨️ Tastiera Meccanica (Raffica 3 tasti)' },
    { id: 'typewriter', label: '🖨️ Macchina da Scrivere (1 tasto)' },
    { id: 'typewriter-burst', label: '📝 Macchina da Scrivere (Raffica)' },
    { id: 'bubble', label: '🫧 Bolla / Pop morbido' },
    { id: 'chime', label: '✨ Cristallo / Nota morbida' },
    { id: 'retro', label: '👾 Retro 8-Bit (Blip)' }
  ];

  const FEED_SOUNDS = [
    { id: 'none', label: '🔇 Disattivato (Silenzioso)' },
    { id: 'typewriter-bell', label: '🔔 Campanello Macchina da Scrivere (Ding!)' },
    { id: 'fanfare', label: '🎉 Arpeggio Celebrativo (Feed)' },
    { id: 'chime', label: '✨ Cristallo / Nota morbida' },
    { id: 'retro-levelup', label: '🏆 Retro 8-Bit Level Up' },
    { id: 'typewriter', label: '🖨️ Macchina da Scrivere (1 tasto)' },
    { id: 'typewriter-burst', label: '📝 Macchina da Scrivere (Raffica)' },
    { id: 'mechanical', label: '🎹 Tastiera Meccanica (Thock)' },
    { id: 'mech-clicky', label: '🖱️ Tastiera Meccanica Clicky (Blue)' },
    { id: 'bubble', label: '🫧 Bolla / Pop morbido' }
  ];

  let audioCtx = null;
  let noiseBuffer = null;
  let lastPlayAt = { chat: 0, feed: 0 };
  let customSoundsMap = {}; // id ('custom:file.mp3') -> { id, name, file, url }
  let decodedBufferCache = {}; // url -> AudioBuffer
  let decodingPromises = {}; // url -> Promise<AudioBuffer|null>

  function setCustomSounds(list) {
    const nextMap = {};
    const validUrls = new Set();
    if (Array.isArray(list)) {
      list.forEach(function (item) {
        if (item && item.id && item.url) {
          nextMap[item.id] = item;
          validUrls.add(item.url);
        }
      });
    }
    customSoundsMap = nextMap;
    // Rimuove dalla cache eventuali file eliminati
    Object.keys(decodedBufferCache).forEach(function (u) {
      if (!validUrls.has(u)) {
        delete decodedBufferCache[u];
        delete decodingPromises[u];
      }
    });
  }

  function loadCustomBuffer(url) {
    if (decodedBufferCache[url]) {
      return Promise.resolve(decodedBufferCache[url]);
    }
    if (decodingPromises[url]) {
      return decodingPromises[url];
    }
    const ctx = getAudioContext();
    if (!ctx || typeof global.fetch !== 'function') {
      return Promise.resolve(null);
    }
    const p = global
      .fetch(url + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
      })
      .then(function (arrBuf) {
        return ctx.decodeAudioData(arrBuf);
      })
      .then(function (audioBuf) {
        decodedBufferCache[url] = audioBuf;
        return audioBuf;
      })
      .catch(function (err) {
        console.warn('[OmniSound] Errore decodifica file audio:', err && err.message);
        delete decodingPromises[url];
        return null;
      });
    decodingPromises[url] = p;
    return p;
  }

  function playHtmlAudioFallback(url, vol) {
    try {
      if (typeof global.Audio !== 'function') return;
      const el = new global.Audio(url);
      el.volume = Math.max(0, Math.min(1, vol));
      const pr = el.play();
      if (pr && typeof pr.catch === 'function') pr.catch(function () {});
    } catch (_) {}
  }

  function playCustomSound(presetId, vol) {
    const entry = customSoundsMap[presetId];
    const file = entry ? entry.file : presetId.slice('custom:'.length);
    if (!file) return;
    const url = entry ? entry.url : '/sounds/' + encodeURIComponent(file);

    const ctx = getAudioContext();
    if (!ctx) {
      playHtmlAudioFallback(url, vol);
      return;
    }

    const cached = decodedBufferCache[url];
    if (cached) {
      const src = ctx.createBufferSource();
      src.buffer = cached;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0.0001, vol), ctx.currentTime);
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      return;
    }

    loadCustomBuffer(url).then(function (buf) {
      if (buf && ctx) {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(function () {});
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(Math.max(0.0001, vol), ctx.currentTime);
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
      } else {
        playHtmlAudioFallback(url, vol);
      }
    });
  }

  function preloadCustomSound(presetId) {
    const id = String(presetId || '');
    if (!id.startsWith('custom:')) return;
    const entry = customSoundsMap[id];
    const file = entry ? entry.file : id.slice('custom:'.length);
    if (!file) return;
    const url = entry ? entry.url : '/sounds/' + encodeURIComponent(file);
    loadCustomBuffer(url);
  }

  function getAudioContext() {
    if (!audioCtx) {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function getNoiseBuffer(ctx) {
    if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
      return noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buf;
    return buf;
  }

  function jitter(base, pct) {
    const spread = pct || 0.06;
    return base * (1 + (Math.random() * 2 - 1) * spread);
  }

  function playNoiseBurst(ctx, dest, when, duration, filterType, freq, q, gainVal) {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, when);
    if (q) filter.Q.setValueAtTime(q, when);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, gainVal), when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    src.start(when);
    src.stop(when + duration + 0.01);
  }

  function playTone(ctx, dest, when, duration, type, freqStart, freqEnd, gainVal, attack) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, when);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), when + duration);
    }

    const gain = ctx.createGain();
    const atk = attack || 0.002;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, gainVal), when + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc.connect(gain);
    gain.connect(dest);

    osc.start(when);
    osc.stop(when + duration + 0.015);
  }

  function triggerTypewriterKey(ctx, dest, when, vol) {
    // Battuta secca del martelletto + risonanza metallica + rilascio
    playNoiseBurst(ctx, dest, when, 0.016, 'bandpass', jitter(2750, 0.09), 1.9, 0.72 * vol);
    playNoiseBurst(ctx, dest, when, 0.009, 'highpass', jitter(4800, 0.08), 0.9, 0.36 * vol);
    playTone(ctx, dest, when, 0.032, 'triangle', jitter(210, 0.08), jitter(68, 0.08), 0.55 * vol, 0.001);
    playTone(ctx, dest, when + 0.002, 0.04, 'sine', jitter(4350, 0.05), jitter(4100, 0.05), 0.1 * vol, 0.001);
    // Micro-scatto di ritorno
    playNoiseBurst(ctx, dest, when + 0.034, 0.01, 'bandpass', jitter(3200, 0.1), 2.0, 0.22 * vol);
  }

  function triggerMechanicalThock(ctx, dest, when, vol) {
    // Switch tattile / thocky profondo in PBT
    playTone(ctx, dest, when, 0.046, 'triangle', jitter(165, 0.08), jitter(58, 0.08), 0.65 * vol, 0.0015);
    playNoiseBurst(ctx, dest, when, 0.022, 'bandpass', jitter(1150, 0.1), 1.3, 0.52 * vol);
    playNoiseBurst(ctx, dest, when + 0.003, 0.012, 'bandpass', jitter(2800, 0.1), 1.8, 0.2 * vol);
    // Upstroke morbido
    playNoiseBurst(ctx, dest, when + 0.052, 0.012, 'bandpass', jitter(2000, 0.1), 1.5, 0.18 * vol);
  }

  function triggerMechanicalClicky(ctx, dest, when, vol) {
    // Blue switch nitido (click jacket + bottom-out)
    playNoiseBurst(ctx, dest, when, 0.01, 'bandpass', jitter(4600, 0.08), 3.4, 0.65 * vol);
    playTone(ctx, dest, when, 0.014, 'square', jitter(3100, 0.07), jitter(1900, 0.07), 0.12 * vol, 0.001);
    playNoiseBurst(ctx, dest, when + 0.009, 0.015, 'bandpass', jitter(1950, 0.08), 1.7, 0.45 * vol);
    playTone(ctx, dest, when + 0.009, 0.032, 'triangle', jitter(215, 0.07), jitter(78, 0.07), 0.48 * vol, 0.001);
  }

  function triggerBubble(ctx, dest, when, vol) {
    playTone(ctx, dest, when, 0.075, 'sine', jitter(430, 0.05), jitter(820, 0.05), 0.42 * vol, 0.004);
    playTone(ctx, dest, when + 0.018, 0.055, 'sine', jitter(860, 0.04), jitter(1180, 0.04), 0.18 * vol, 0.003);
  }

  function triggerChime(ctx, dest, when, vol) {
    const base = jitter(880, 0.025);
    playTone(ctx, dest, when, 0.28, 'sine', base, base, 0.34 * vol, 0.004);
    playTone(ctx, dest, when, 0.22, 'sine', base * 1.5, base * 1.5, 0.16 * vol, 0.004);
    playTone(ctx, dest, when, 0.12, 'triangle', base * 2, base * 2, 0.08 * vol, 0.002);
  }

  function triggerRetroBlip(ctx, dest, when, vol) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3400, when);
    filter.connect(dest);
    playTone(ctx, filter, when, 0.055, 'square', jitter(523.25, 0.03), jitter(783.99, 0.03), 0.22 * vol, 0.002);
  }

  function triggerTypewriterBell(ctx, dest, when, vol) {
    // Classico "DING!" fine riga della macchina da scrivere
    playNoiseBurst(ctx, dest, when, 0.008, 'highpass', 5200, 1.2, 0.35 * vol);
    playTone(ctx, dest, when, 0.68, 'sine', 2093, 2088, 0.38 * vol, 0.002);
    playTone(ctx, dest, when, 0.46, 'sine', 4194, 4186, 0.18 * vol, 0.002);
    playTone(ctx, dest, when, 0.3, 'sine', 5588, 5575, 0.09 * vol, 0.002);
  }

  function triggerFanfare(ctx, dest, when, vol) {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach(function (freq, idx) {
      const t = when + idx * 0.068;
      const dur = idx === notes.length - 1 ? 0.38 : 0.16;
      playTone(ctx, dest, t, dur, 'triangle', freq, freq, 0.3 * vol, 0.005);
      playTone(ctx, dest, t, dur * 0.85, 'sine', freq * 2, freq * 2, 0.12 * vol, 0.005);
    });
  }

  function triggerRetroLevelUp(ctx, dest, when, vol) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3800, when);
    filter.connect(dest);
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach(function (freq, idx) {
      const t = when + idx * 0.055;
      const dur = idx === notes.length - 1 ? 0.24 : 0.075;
      playTone(ctx, filter, t, dur, 'square', freq, freq, 0.2 * vol, 0.002);
    });
  }

  function playPreset(presetId, volumePct, category, bypassCooldown) {
    const id = String(presetId || 'none');
    if (id === 'none') return;

    const vol = Math.max(0, Math.min(1, Number(volumePct == null ? 65 : volumePct) / 100));
    if (vol <= 0.001) return;

    const cat = category === 'feed' ? 'feed' : 'chat';
    const nowMs = Date.now();
    const minGap = cat === 'feed' ? 220 : 100;
    if (!bypassCooldown && nowMs - lastPlayAt[cat] < minGap) {
      return;
    }
    lastPlayAt[cat] = nowMs;

    if (id.startsWith('custom:')) {
      playCustomSound(id, vol);
      return;
    }

    const ctx = getAudioContext();
    if (!ctx) return;

    const t0 = ctx.currentTime + 0.004;
    const dest = ctx.destination;

    switch (id) {
      case 'typewriter':
        triggerTypewriterKey(ctx, dest, t0, vol);
        break;
      case 'typewriter-burst':
        triggerTypewriterKey(ctx, dest, t0, vol * 0.9);
        triggerTypewriterKey(ctx, dest, t0 + 0.05 + Math.random() * 0.015, vol * 0.8);
        triggerTypewriterKey(ctx, dest, t0 + 0.105 + Math.random() * 0.02, vol);
        break;
      case 'mechanical':
        triggerMechanicalThock(ctx, dest, t0, vol);
        break;
      case 'mech-clicky':
        triggerMechanicalClicky(ctx, dest, t0, vol);
        break;
      case 'mech-burst':
        triggerMechanicalThock(ctx, dest, t0, vol * 0.88);
        triggerMechanicalThock(ctx, dest, t0 + 0.048 + Math.random() * 0.014, vol * 0.78);
        triggerMechanicalThock(ctx, dest, t0 + 0.1 + Math.random() * 0.018, vol);
        break;
      case 'bubble':
        triggerBubble(ctx, dest, t0, vol);
        break;
      case 'chime':
        triggerChime(ctx, dest, t0, vol);
        break;
      case 'retro':
        triggerRetroBlip(ctx, dest, t0, vol);
        break;
      case 'typewriter-bell':
        triggerTypewriterBell(ctx, dest, t0, vol);
        break;
      case 'fanfare':
        triggerFanfare(ctx, dest, t0, vol);
        break;
      case 'retro-levelup':
        triggerRetroLevelUp(ctx, dest, t0, vol);
        break;
      default:
        break;
    }
  }

  // Sblocca automaticamente AudioContext al primo gesto utente
  function unlock() {
    getAudioContext();
  }
  ['pointerdown', 'keydown'].forEach(function (ev) {
    global.addEventListener(ev, unlock, { passive: true, once: true });
  });

  global.OmniSound = {
    CHAT_SOUNDS: CHAT_SOUNDS,
    FEED_SOUNDS: FEED_SOUNDS,
    setCustomSounds: setCustomSounds,
    preload: preloadCustomSound,
    play: playPreset,
    unlock: unlock
  };

  /* ========================================================================
     LETTORE VOCALE TTS MULTIPIATTAFORMA (Web Speech API — v3.3)
     ======================================================================== */
  const ttsQueue = [];
  let ttsSpeaking = false;
  let ttsVoiceChangeListeners = [];

  function getVoicesSorted() {
    if (!global.speechSynthesis || typeof global.speechSynthesis.getVoices !== 'function') {
      return [];
    }
    const raw = global.speechSynthesis.getVoices() || [];
    return raw.slice().sort(function (a, b) {
      const aIt = /^it\b/i.test(a.lang || '') ? 0 : 1;
      const bIt = /^it\b/i.test(b.lang || '') ? 0 : 1;
      if (aIt !== bIt) return aIt - bIt;
      return String(a.name || '').localeCompare(String(b.name || ''), 'it');
    });
  }

  function cleanTtsText(raw) {
    let s = String(raw || '');
    // Rimuove URL e tag emote Kick [emote:123:NAME]
    s = s.replace(/https?:\/\/\S+/gi, ' link ');
    s = s.replace(/\[emote:\d+:[^\]]+\]/gi, ' ');
    // Comprime caratteri ripetuti esagerati (es. "aaaaaaaaa" -> "aaa")
    s = s.replace(/(.)\1{4,}/g, '$1$1$1');
    s = s.replace(/\s+/g, ' ').trim();
    if (s.length > 220) s = s.slice(0, 217) + '...';
    return s;
  }

  function pickVoice(voiceName) {
    const list = getVoicesSorted();
    if (!list.length) return null;
    if (voiceName) {
      const exact = list.find(function (v) { return v.name === voiceName; });
      if (exact) return exact;
    }
    const italian = list.find(function (v) { return /^it\b/i.test(v.lang || ''); });
    return italian || list[0];
  }

  let currentTtsAudio = null;
  let currentTtsAudioUrl = null;
  let currentTtsAbort = null;

  function cleanupTtsAudio() {
    if (currentTtsAbort) {
      try { currentTtsAbort.abort(); } catch (_) {}
      currentTtsAbort = null;
    }
    if (currentTtsAudio) {
      try {
        currentTtsAudio.onended = null;
        currentTtsAudio.onerror = null;
        currentTtsAudio.pause();
        currentTtsAudio.src = '';
      } catch (_) {}
      currentTtsAudio = null;
    }
    if (currentTtsAudioUrl) {
      try { URL.revokeObjectURL(currentTtsAudioUrl); } catch (_) {}
      currentTtsAudioUrl = null;
    }
  }

  function speakWithPcVoice(item, finish) {
    if (!global.speechSynthesis || typeof global.SpeechSynthesisUtterance !== 'function') {
      finish();
      return;
    }
    const utt = new global.SpeechSynthesisUtterance(item.text);
    const voice = pickVoice(item.voice && item.voice.indexOf('edge:') === 0 ? '' : item.voice);
    if (voice) {
      utt.voice = voice;
      utt.lang = voice.lang || 'it-IT';
    } else {
      utt.lang = 'it-IT';
    }
    utt.rate = Math.max(0.6, Math.min(1.8, Number(item.rate) || 1.0));
    utt.volume = Math.max(0, Math.min(1, Number(item.volume == null ? 85 : item.volume) / 100));
    utt.onend = finish;
    utt.onerror = finish;
    try {
      global.speechSynthesis.speak(utt);
    } catch (_) {
      finish();
    }
  }

  function pumpTtsQueue() {
    if (ttsSpeaking || !ttsQueue.length) return;
    const item = ttsQueue.shift();
    if (!item || !item.text) {
      pumpTtsQueue();
      return;
    }

    ttsSpeaking = true;
    let done = false;
    const finish = function () {
      if (done) return;
      done = true;
      cleanupTtsAudio();
      ttsSpeaking = false;
      setTimeout(pumpTtsQueue, 80);
    };

    const isEdgeVoice = typeof item.voice === 'string' && item.voice.indexOf('edge:') === 0;
    if (isEdgeVoice && typeof global.fetch === 'function') {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      currentTtsAbort = ctrl;
      global.fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: item.text,
          voice: item.voice,
          rate: Math.max(0.7, Math.min(1.6, Number(item.rate) || 1.0))
        }),
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.blob();
        })
        .then(function (blob) {
          if (done) return;
          const url = URL.createObjectURL(blob);
          currentTtsAudioUrl = url;
          const audio = new Audio(url);
          currentTtsAudio = audio;
          audio.volume = Math.max(0, Math.min(1, Number(item.volume == null ? 85 : item.volume) / 100));
          audio.onended = finish;
          audio.onerror = finish;
          const p = audio.play();
          if (p && typeof p.catch === 'function') {
            p.catch(function () {
              // Se autoplay/audio fallisce, fallback su voce PC
              cleanupTtsAudio();
              speakWithPcVoice(item, finish);
            });
          }
        })
        .catch(function (err) {
          if (done || (err && err.name === 'AbortError')) return;
          // Offline o errore temporaneo: fallback automatico su voce PC
          cleanupTtsAudio();
          speakWithPcVoice(item, finish);
        });
      return;
    }

    speakWithPcVoice(item, finish);
  }

  function speakTts(text, opts) {
    const clean = cleanTtsText(text);
    if (!clean) return;
    const o = opts || {};
    if (o.interrupt) {
      ttsQueue.length = 0;
      ttsSpeaking = false;
      cleanupTtsAudio();
      if (global.speechSynthesis) {
        try {
          global.speechSynthesis.cancel();
        } catch (_) {}
      }
    }
    // Limita la coda a 5 messaggi per non restare indietro se la chat è molto veloce
    if (ttsQueue.length >= 5) {
      ttsQueue.shift();
    }
    ttsQueue.push({
      text: clean,
      voice: o.voice || '',
      rate: o.rate != null ? o.rate : 1.0,
      volume: o.volume != null ? o.volume : 85
    });
    pumpTtsQueue();
  }

  function stopTts() {
    ttsQueue.length = 0;
    ttsSpeaking = false;
    cleanupTtsAudio();
    if (global.speechSynthesis) {
      try {
        global.speechSynthesis.cancel();
      } catch (_) {}
    }
  }

  if (global.speechSynthesis && typeof global.speechSynthesis.addEventListener === 'function') {
    global.speechSynthesis.addEventListener('voiceschanged', function () {
      const list = getVoicesSorted();
      ttsVoiceChangeListeners.forEach(function (fn) {
        try {
          fn(list);
        } catch (_) {}
      });
    });
  }

  global.OmniTTS = {
    getVoices: getVoicesSorted,
    onVoicesChanged: function (fn) {
      if (typeof fn === 'function') ttsVoiceChangeListeners.push(fn);
    },
    speak: speakTts,
    stop: stopTts
  };
})(window);
