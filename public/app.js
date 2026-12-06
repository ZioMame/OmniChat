(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const isViewersOnlyMode = params.get('viewers') === '1';
  const isTtsOverlayMode = params.get('tts') === '1';
  const isSoundsOverlayMode = params.get('sounds') === '1';
  const isAudioOnlyOverlay = isTtsOverlayMode || isSoundsOverlayMode;
  const isChatOverlayMode = params.get('overlay') === '1' && !isViewersOnlyMode && !isAudioOnlyOverlay;
  const isOverlayMode = isChatOverlayMode || isViewersOnlyMode || isAudioOnlyOverlay;
  const isDesktopApp = params.get('client') === 'desktop';
  const isObsDock = !isOverlayMode && !isDesktopApp;

  if (isAudioOnlyOverlay) {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const rootEl = document.getElementById('omni-root');
    if (rootEl) rootEl.style.display = 'none';
  }

  let currentConfig = {};
  let externalThemes = [];
  let customSounds = [];
  let pendingSoundUploadTarget = 'chat';
  let systemFonts = [];
  let ws = null;
  let wsReconnectTimer = null;
  let connectedBootId = null;
  let editingTheme = null; // { id, file } se stiamo modificando un tema esistente

  const BUNDLED_FONTS = [
    { label: 'Inter (Moderno)', value: "'Inter', sans-serif" },
    { label: 'Orbitron (Sci-Fi)', value: "'Orbitron', sans-serif" },
    { label: 'Rajdhani (Esports)', value: "'Rajdhani', sans-serif" },
    { label: 'Fredoka (Morbido)', value: "'Fredoka', sans-serif" },
    { label: 'JetBrains Mono (Tech)', value: "'JetBrains Mono', monospace" },
    { label: 'Playfair Display (Elegante)', value: "'Playfair Display', Georgia, serif" },
    { label: 'Press Start 2P (8-Bit)', value: "'Press Start 2P', monospace" }
  ];

  const drawer = document.getElementById('omni-settings-drawer');
  const btnSettings = document.getElementById('omni-btn-settings');
  const helpDrawer = document.getElementById('omni-help-drawer');
  const btnHelp = document.getElementById('omni-btn-help');
  const themeStudio = document.getElementById('omni-theme-studio');
  const btnThemes = document.getElementById('omni-btn-themes');
  const streamInfoDrawer = document.getElementById('omni-streaminfo-drawer');
  const btnStreamInfo = document.getElementById('omni-btn-streaminfo');
  const chattersDrawer = document.getElementById('omni-chatters-drawer');
  const btnChatters = document.getElementById('omni-btn-chatters');

  let selectedTwitchGameId = '';
  let lastYtStudioUrl = '';
  let chattersData = { platforms: { twitch: [], youtube: [], kick: [], tiktok: [] }, counts: { total: 0 } };
  let activeChattersPlat = 'all';

  function closeAllDrawers() {
    [
      [drawer, btnSettings],
      [helpDrawer, btnHelp],
      [themeStudio, btnThemes],
      [streamInfoDrawer, btnStreamInfo],
      [chattersDrawer, btnChatters]
    ].forEach(function (pair) {
      if (pair[0]) pair[0].classList.remove('open');
      if (pair[1]) pair[1].classList.remove('active');
    });
  }

  function toggleDrawer(targetDrawer, targetBtn) {
    if (!targetDrawer) return;
    const wasOpen = targetDrawer.classList.contains('open');
    closeAllDrawers();
    if (!wasOpen) {
      targetDrawer.classList.add('open');
      if (targetBtn) targetBtn.classList.add('active');
    }
  }

  /* ------------------------------------------------------------------------
     GESTIONE & SINCRONIZZAZIONE TEMI ESTERNI (ZERO FANTASMI O DUPLICATI)
     ------------------------------------------------------------------------ */
  function loadExternalThemes(themes, forceBust) {
    externalThemes = Array.isArray(themes) ? themes : [];

    // Rimuove tutti i <link> CSS esterni precedenti e li ricarica in modo pulito
    document.querySelectorAll('link[data-omni-ext-theme]').forEach(function (el) {
      el.remove();
    });

    const bust = forceBust ? '?v=' + Date.now() : '';
    externalThemes.forEach(function (t) {
      if (!t || !t.id || !t.url) return;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = t.url + bust;
      link.setAttribute('data-omni-ext-theme', t.id);
      document.head.appendChild(link);
    });

    if (typeof window.OmniWidget.syncExternalThemes === 'function') {
      window.OmniWidget.syncExternalThemes(externalThemes);
    } else {
      externalThemes.forEach(function (t) {
        window.OmniWidget.registerTheme(t.id, { name: t.name || t.id });
      });
    }

    renderSavedThemesList();
  }

  function renderSavedThemesList() {
    const listEl = document.getElementById('ts-saved-list');
    if (!listEl) return;

    if (!externalThemes.length) {
      listEl.innerHTML =
        '<div class="omni-set-hint">Nessun tema personalizzato ancora salvato. Crea il tuo qui sopra!</div>';
      return;
    }

    listEl.innerHTML = '';
    externalThemes.forEach(function (t) {
      const row = document.createElement('div');
      row.className = 'omni-custom-theme-row';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'omni-custom-theme-name';
      nameSpan.textContent = t.name || t.id;
      nameSpan.title = 'Clicca per applicare (' + t.file + ')';
      nameSpan.addEventListener('click', function () {
        savePatch({ theme: t.id });
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'omni-mini-btn';
      editBtn.textContent = '✎';
      editBtn.title = 'Modifica stile e colori';
      editBtn.addEventListener('click', function () {
        openThemeForEdit(t);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'omni-mini-btn danger';
      delBtn.textContent = '🗑';
      delBtn.title = 'Elimina tema';
      delBtn.addEventListener('click', async function () {
        await deleteExternalTheme(t);
      });

      row.appendChild(nameSpan);
      row.appendChild(editBtn);
      row.appendChild(delBtn);
      listEl.appendChild(row);
    });
  }

  function populateFontSelects(filterText) {
    const headSel = document.getElementById('ts-font-head');
    const bodySel = document.getElementById('ts-font-body');
    const countEl = document.getElementById('ts-fonts-count');
    if (!headSel || !bodySel) return;

    const prevHead = headSel.value || "'Inter', sans-serif";
    const prevBody = bodySel.value || "'Inter', sans-serif";
    const q = String(filterText || '').trim().toLowerCase();

    const filteredSystem = systemFonts.filter(function (f) {
      return !q || f.toLowerCase().includes(q);
    });
    const filteredBundled = BUNDLED_FONTS.filter(function (b) {
      return !q || b.label.toLowerCase().includes(q);
    });

    if (countEl) {
      countEl.textContent =
        systemFonts.length > 0
          ? filteredSystem.length + ' di ' + systemFonts.length + ' font PC'
          : 'font inclusi';
    }

    function fillSelect(sel, currentVal) {
      sel.innerHTML = '';
      let hasCurrent = false;

      if (filteredBundled.length) {
        const grp1 = document.createElement('optgroup');
        grp1.label = 'Font Inclusi (Consigliati)';
        filteredBundled.forEach(function (b) {
          const opt = document.createElement('option');
          opt.value = b.value;
          opt.textContent = b.label;
          if (b.value === currentVal) hasCurrent = true;
          grp1.appendChild(opt);
        });
        sel.appendChild(grp1);
      }

      if (filteredSystem.length) {
        const grp2 = document.createElement('optgroup');
        grp2.label = 'Font del PC (' + filteredSystem.length + ')';
        filteredSystem.forEach(function (fontName) {
          const safeCss = "'" + fontName.replace(/'/g, "\\'") + "', sans-serif";
          const opt = document.createElement('option');
          opt.value = safeCss;
          opt.textContent = fontName;
          if (safeCss === currentVal) hasCurrent = true;
          grp2.appendChild(opt);
        });
        sel.appendChild(grp2);
      }

      if (hasCurrent) {
        sel.value = currentVal;
      } else if (sel.options.length > 0) {
        // Se la font corrente non matcha il filtro ma esiste, aggiungila in testa solo quando filtro vuoto
        if (!q && currentVal) {
          const customOpt = document.createElement('option');
          customOpt.value = currentVal;
          customOpt.textContent = currentVal.replace(/['"]/g, '').split(',')[0];
          sel.insertBefore(customOpt, sel.firstChild);
          sel.value = currentVal;
        }
      }
    }

    fillSelect(headSel, prevHead);
    fillSelect(bodySel, prevBody);
    updateThemePreview();
  }

  function hexToRgbaPreview(hex, alpha) {
    const c = String(hex || '#141826').replace('#', '');
    const r = parseInt(c.slice(0, 2), 16) || 20;
    const g = parseInt(c.slice(2, 4), 16) || 24;
    const b = parseInt(c.slice(4, 6), 16) || 38;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function updateThemePreview() {
    const card = document.getElementById('ts-preview-card');
    const user = document.getElementById('ts-preview-user');
    const msg = document.getElementById('ts-preview-msg');
    const feedCard = document.getElementById('ts-preview-feed');
    const feedIcon = document.getElementById('ts-preview-feed-icon');
    const feedTag = document.getElementById('ts-preview-feed-tag');
    const feedTitle = document.getElementById('ts-preview-feed-title');
    const feedSub = document.getElementById('ts-preview-feed-sub');
    if (!card || !user || !msg) return;

    const fontHead = document.getElementById('ts-font-head').value || "'Inter', sans-serif";
    const fontBody = document.getElementById('ts-font-body').value || "'Inter', sans-serif";
    const preset = document.getElementById('ts-preset').value || 'neon-bar';
    const bgHex = document.getElementById('ts-bg').value || '#141826';
    const borderCol = document.getElementById('ts-border').value || '#a855f7';
    const textCol = document.getElementById('ts-text').value || '#f8fafc';
    const feedCol = document.getElementById('ts-feed').value || '#ec4899';
    const op = Number(document.getElementById('ts-opacity').value || 90) / 100;
    const rad = Number(document.getElementById('ts-radius').value || 14);

    const borderStyle = preset === 'comic' ? '3px solid ' + borderCol : '1px solid ' + borderCol;
    const borderLeftStyle =
      preset === 'neon-bar' || preset === 'esports' ? '4px solid ' + borderCol : borderStyle;
    const shadowStyle =
      preset === 'comic'
        ? '4px 4px 0px ' + borderCol
        : '0 6px 18px ' + hexToRgbaPreview(borderCol, 0.25);
    const clipStyle =
      preset === 'esports'
        ? 'polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 8px 100%, 0 calc(100% - 8px))'
        : 'none';

    card.style.background = hexToRgbaPreview(bgHex, op);
    card.style.borderRadius = rad + 'px';
    card.style.border = borderStyle;
    card.style.borderLeft = borderLeftStyle;
    card.style.boxShadow = shadowStyle;
    card.style.clipPath = clipStyle;

    user.style.fontFamily = fontHead;
    user.style.color = borderCol;
    user.style.textTransform = preset === 'esports' ? 'uppercase' : 'none';
    msg.style.fontFamily = fontBody;
    msg.style.color = textCol;

    if (feedCard) {
      feedCard.style.background =
        'linear-gradient(135deg, ' +
        hexToRgbaPreview(feedCol, 0.9) +
        ', ' +
        hexToRgbaPreview(borderCol, 0.72) +
        ')';
      feedCard.style.borderRadius = rad + 'px';
      feedCard.style.border = borderStyle;
      feedCard.style.borderLeft = borderLeftStyle;
      feedCard.style.boxShadow = shadowStyle;
      feedCard.style.clipPath = clipStyle;
    }
    if (feedIcon) feedIcon.style.background = feedCol;
    if (feedTag) {
      feedTag.style.background = feedCol;
      feedTag.style.fontFamily = fontHead;
    }
    if (feedTitle) {
      feedTitle.style.fontFamily = fontHead;
      feedTitle.style.textTransform = preset === 'esports' ? 'uppercase' : 'none';
    }
    if (feedSub) {
      feedSub.style.fontFamily = fontBody;
      feedSub.style.color = textCol;
    }
  }

  function resetThemeStudioForm() {
    editingTheme = null;
    const titleEl = document.getElementById('ts-title');
    if (titleEl) titleEl.textContent = '🎨 Crea Nuovo Tema';
    const nextNum = 11 + externalThemes.length;
    document.getElementById('ts-name').value = nextNum + ' - Mio Tema';
    const searchEl = document.getElementById('ts-font-search');
    if (searchEl) searchEl.value = '';
    populateFontSelects('');
    document.getElementById('ts-font-head').value = "'Inter', sans-serif";
    document.getElementById('ts-font-body').value = "'Inter', sans-serif";
    document.getElementById('ts-preset').value = 'neon-bar';
    document.getElementById('ts-bg').value = '#141826';
    document.getElementById('ts-border').value = '#a855f7';
    document.getElementById('ts-text').value = '#f8fafc';
    document.getElementById('ts-feed').value = '#ec4899';
    document.getElementById('ts-opacity').value = 90;
    document.getElementById('ts-opacity-lbl').textContent = '90%';
    document.getElementById('ts-radius').value = 14;
    document.getElementById('ts-radius-lbl').textContent = '14px';
    updateThemePreview();
  }

  function openThemeForEdit(themeObj) {
    editingTheme = { id: themeObj.id, file: themeObj.file };
    const titleEl = document.getElementById('ts-title');
    if (titleEl) titleEl.textContent = '✎ Modifica: ' + (themeObj.name || themeObj.id);
    const m = themeObj.meta || {};
    const searchEl = document.getElementById('ts-font-search');
    if (searchEl) searchEl.value = '';
    document.getElementById('ts-name').value = m.name || themeObj.name || themeObj.id;
    document.getElementById('ts-font-head').value = m.fontHead || "'Inter', sans-serif";
    document.getElementById('ts-font-body').value = m.fontBody || "'Inter', sans-serif";
    populateFontSelects('');
    if (m.fontHead) document.getElementById('ts-font-head').value = m.fontHead;
    if (m.fontBody) document.getElementById('ts-font-body').value = m.fontBody;
    document.getElementById('ts-preset').value = m.preset || 'neon-bar';
    document.getElementById('ts-bg').value = m.bgColor || '#141826';
    document.getElementById('ts-border').value = m.borderColor || '#a855f7';
    document.getElementById('ts-text').value = m.textColor || '#f8fafc';
    document.getElementById('ts-feed').value = m.feedColor || '#ec4899';
    const opPct = Math.round((m.bgOpacity != null ? Number(m.bgOpacity) : 0.9) * 100);
    document.getElementById('ts-opacity').value = opPct;
    document.getElementById('ts-opacity-lbl').textContent = opPct + '%';
    const rad = m.radius != null ? Number(m.radius) : 14;
    document.getElementById('ts-radius').value = rad;
    document.getElementById('ts-radius-lbl').textContent = rad + 'px';
    updateThemePreview();
  }

  async function deleteExternalTheme(themeObj) {
    try {
      const res = await fetch('/api/delete-theme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: themeObj.id, file: themeObj.file })
      });
      const data = await res.json();
      if (data && data.ok) {
        if (editingTheme && editingTheme.id === themeObj.id) {
          resetThemeStudioForm();
        }
        loadExternalThemes(data.themes, true);
        window.OmniWidget.applyConfig({ theme: currentConfig.theme });
      }
    } catch (err) {
      console.warn('[OmniChat UI] Errore eliminazione tema:', err);
    }
  }

  async function reloadThemesFromDisk() {
    try {
      const res = await fetch('/api/themes');
      const data = await res.json();
      if (data && Array.isArray(data.themes)) {
        loadExternalThemes(data.themes, true);
        window.OmniWidget.applyConfig({ theme: currentConfig.theme });
      }
    } catch (_) {}
  }

  /* ------------------------------------------------------------------------
     STATO CONNESSIONI & CONFIGURAZIONE
     ------------------------------------------------------------------------ */
  function renderStatus(statusMap) {
    const strip = document.getElementById('omni-conn-strip');
    if (!strip) return;
    const keys = Object.keys(statusMap || {});
    if (keys.length === 0) {
      strip.innerHTML =
        '<span class="omni-conn-badge"><span class="omni-conn-dot"></span>Clicca ⚙ per inserire i tuoi canali</span>';
      return;
    }
    strip.innerHTML = keys
      .map(function (k) {
        const s = statusMap[k];
        return (
          '<span class="omni-conn-badge"><span class="omni-conn-dot ' +
          s.status +
          '"></span>' +
          s.label +
          '</span>'
        );
      })
      .join('');
  }

  function renderViewers(data) {
    const totalEl = document.getElementById('omni-viewer-total-num');
    const dotEl = document.getElementById('omni-viewer-live-dot');
    const brkEl = document.getElementById('omni-viewer-breakdown');
    if (!totalEl || !brkEl) return;

    const v = data || {};
    const total = Number(v.total) || 0;
    const liveCount = Number(v.liveCount) || 0;
    totalEl.textContent = total.toLocaleString('it-IT');
    if (dotEl) dotEl.classList.toggle('live', liveCount > 0 || total > 0);

    const plats = [
      { key: 'twitch', label: 'TW', cls: 'tw', name: 'Twitch' },
      { key: 'youtube', label: 'YT', cls: 'yt', name: 'YouTube' },
      { key: 'kick', label: 'KK', cls: 'kk', name: 'Kick' },
      { key: 'tiktok', label: 'TT', cls: 'tt', name: 'TikTok' }
    ];

    const pills = [];
    plats.forEach(function (p) {
      if (typeof v[p.key] === 'number' && Number.isFinite(v[p.key])) {
        pills.push(
          '<span class="omni-viewer-pill" title="' +
            p.name +
            ': ' +
            v[p.key] +
            ' spettatori"><span class="omni-viewer-dot ' +
            p.cls +
            '"></span>' +
            p.label +
            ' ' +
            v[p.key].toLocaleString('it-IT') +
            '</span>'
        );
      }
    });

    brkEl.innerHTML = pills.length ? pills.join('') : '<span class="omni-viewer-offline">Offline</span>';
  }

  function applyAppConfig(cfg) {
    currentConfig = Object.assign({}, currentConfig, cfg || {});
    const visualCfg = Object.assign({}, currentConfig, {
      dockMode: !isOverlayMode,
      showDockControls: !isOverlayMode
    });
    window.OmniWidget.applyConfig(visualCfg);
    const rootEl = document.getElementById('omni-root');
    if (rootEl) {
      const uiStyle = currentConfig.uiStyle || 'obsidian';
      rootEl.setAttribute('data-ui', uiStyle);
      rootEl.setAttribute('data-viewers-only', isViewersOnlyMode ? 'true' : 'false');
      rootEl.setAttribute('data-show-viewers', currentConfig.showViewerBar !== false ? 'true' : 'false');
      rootEl.setAttribute('data-show-overlay-viewers', currentConfig.showViewersInOverlay ? 'true' : 'false');
      rootEl.setAttribute('data-viewer-breakdown', currentConfig.showViewerBreakdown !== false ? 'true' : 'false');
      const showComp = currentConfig.showChatComposer !== false;
      rootEl.setAttribute('data-composer', !isOverlayMode && showComp ? 'true' : 'false');
      const useOverlayDots = currentConfig.overlayDotOnly !== false;
      rootEl.setAttribute('data-overlay-dots', useOverlayDots ? 'true' : 'false');
    }
    populateForm(currentConfig);
  }

  function populateForm(cfg) {
    if (!cfg) return;
    const setVal = function (id, val) {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) el.value = val == null ? '' : val;
    };
    const setChk = function (id, val) {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(val);
    };

    setVal('set-twitch', cfg.twitchChannel);
    setVal('set-tiktok', cfg.tiktokUsername);
    setVal('set-tiktok-sign-key', cfg.tiktokSignApiKey);
    setVal('set-kick', cfg.kickChannel);
    setVal('set-yt-target', cfg.ytTarget);
    setVal('set-yt-key', cfg.ytApiKey);
    setVal('set-se-jwt', cfg.seJwt);
    setVal('set-twitch-client-id', cfg.twitchClientId);
    setVal('set-twitch-client-secret', cfg.twitchClientSecret);
    setVal('set-twitch-oauth', cfg.twitchOAuthToken);
    setVal('set-yt-client-id', cfg.ytClientId);
    setVal('set-yt-client-secret', cfg.ytClientSecret);
    setVal('set-yt-oauth', cfg.youtubeOAuthToken);
    setVal('set-kick-client-id', cfg.kickClientId);
    setVal('set-kick-client-secret', cfg.kickClientSecret);
    setVal('set-kick-oauth', cfg.kickOAuthToken);
    setChk('set-composer', cfg.showChatComposer !== false);
    setVal('omni-send-target', cfg.sendTarget || 'all');

    const twStatusEl = document.getElementById('twitch-refresh-status');
    if (twStatusEl) {
      if (cfg.twitchRefreshToken && cfg.twitchClientId && cfg.twitchClientSecret) {
        twStatusEl.textContent = '✓ Rinnovo automatico Twitch ATTIVO (si rinnova da solo senza scadere mai)!';
        twStatusEl.style.color = '#4ade80';
      } else {
        twStatusEl.textContent =
          'Rinnovo automatico Twitch: non configurato (Redirect URL: http://localhost:17420/api/auth/twitch/callback).';
        twStatusEl.style.color = '#94a3b8';
      }
    }

    const ytStatusEl = document.getElementById('yt-refresh-status');
    if (ytStatusEl) {
      if (cfg.ytRefreshToken && cfg.ytClientId && cfg.ytClientSecret) {
        ytStatusEl.textContent = '✓ Rinnovo automatico YouTube ATTIVO (si rinnova da solo ogni ~50 min)!';
        ytStatusEl.style.color = '#4ade80';
      } else {
        ytStatusEl.textContent =
          'Rinnovo automatico YouTube: non configurato (inserisci Client ID + Secret e clicca Collega).';
        ytStatusEl.style.color = '#94a3b8';
      }
    }
    const kickStatusEl = document.getElementById('kick-refresh-status');
    if (kickStatusEl) {
      if (cfg.kickRefreshToken && cfg.kickClientId && cfg.kickClientSecret) {
        kickStatusEl.textContent = '✓ Rinnovo automatico Kick ATTIVO (si rinnova da solo senza scadere mai)!';
        kickStatusEl.style.color = '#4ade80';
      } else {
        kickStatusEl.textContent =
          'Rinnovo automatico Kick: non configurato (Redirect URL: http://localhost:17420/api/auth/kick/callback).';
        kickStatusEl.style.color = '#94a3b8';
      }
    }
    setVal('set-ui-style', cfg.uiStyle || 'obsidian');
    setVal('set-fontsize', cfg.fontSize || 14);
    const lbl = document.getElementById('set-fontsize-lbl');
    if (lbl) lbl.textContent = (cfg.fontSize || 14) + 'px';
    setVal('set-density', cfg.density || 'normal');
    setVal('set-layout', cfg.layoutDirection || 'bottom-up');
    setVal('set-anim', cfg.animationStyle || 'slide');
    setChk('set-timestamp', cfg.showTimestamp);
    setChk('set-badges', cfg.showRoleBadges);
    setChk('set-hidecmd', cfg.hideCommands);
    setChk('set-ttlikes', cfg.feedTiktokLikes);
    setChk('set-overlay-dots', cfg.overlayDotOnly !== false);
    setChk('set-show-viewers', cfg.showViewerBar !== false);
    setChk('set-overlay-viewers', Boolean(cfg.showViewersInOverlay));
    setChk('set-viewer-breakdown', cfg.showViewerBreakdown !== false);
    setVal('set-ignored', cfg.ignoredUsers);
    setVal('set-sound-chat', cfg.soundChat != null ? cfg.soundChat : 'none');
    setVal('set-sound-feed', cfg.soundFeed != null ? cfg.soundFeed : 'none');
    const sVol = cfg.soundVolume != null ? Number(cfg.soundVolume) : 75;
    setVal('set-sound-vol', sVol);
    const volLbl = document.getElementById('set-sound-vol-lbl');
    if (volLbl) volLbl.textContent = sVol + '%';
    setVal('set-sound-output', cfg.soundOutput || 'desktop');

    // Lettore Vocale TTS (v3.3)
    setChk('set-tts-enabled', Boolean(cfg.ttsEnabled));
    setChk('set-tts-chat', cfg.ttsReadChat !== false);
    setChk('set-tts-feed', cfg.ttsReadFeed !== false);
    setChk('set-tts-user', cfg.ttsReadUsername !== false);
    setChk('set-tts-twitch', cfg.ttsTwitch !== false);
    setChk('set-tts-youtube', cfg.ttsYoutube !== false);
    setChk('set-tts-kick', cfg.ttsKick !== false);
    setChk('set-tts-tiktok', cfg.ttsTiktok !== false);
    setVal('set-tts-voice', cfg.ttsVoice || '');
    const tRate = cfg.ttsRate != null ? Number(cfg.ttsRate) : 1.0;
    setVal('set-tts-rate', Math.round(tRate * 100));
    const rateLbl = document.getElementById('set-tts-rate-lbl');
    if (rateLbl) rateLbl.textContent = tRate.toFixed(1) + 'x';
    const tVol = cfg.ttsVolume != null ? Number(cfg.ttsVolume) : 85;
    setVal('set-tts-vol', tVol);
    const ttsVolLbl = document.getElementById('set-tts-vol-lbl');
    if (ttsVolLbl) ttsVolLbl.textContent = tVol + '%';
    setVal('set-tts-output', cfg.ttsOutput || 'desktop');

    if (window.OmniSound && typeof window.OmniSound.preload === 'function') {
      window.OmniSound.preload(cfg.soundChat);
      window.OmniSound.preload(cfg.soundFeed);
    }
  }

  function loadCustomSounds(list) {
    customSounds = Array.isArray(list) ? list : [];
    if (window.OmniSound && typeof window.OmniSound.setCustomSounds === 'function') {
      window.OmniSound.setCustomSounds(customSounds);
    }
    populateSoundSelects();
    renderCustomSoundsList();
    if (window.OmniSound && typeof window.OmniSound.preload === 'function') {
      window.OmniSound.preload(currentConfig.soundChat);
      window.OmniSound.preload(currentConfig.soundFeed);
    }
  }

  function populateSoundSelects() {
    if (!window.OmniSound) return;
    const fill = function (id, builtinItems, currentVal) {
      const sel = document.getElementById(id);
      if (!sel || !Array.isArray(builtinItems)) return;
      sel.innerHTML = '';

      // Prima opzione sempre: Disattivato
      const offItem = builtinItems.find(function (b) { return b.id === 'none'; });
      if (offItem) {
        const opt = document.createElement('option');
        opt.value = offItem.id;
        opt.textContent = offItem.label;
        sel.appendChild(opt);
      }

      // Gruppo prioritario: file MP3 / WAV caricati dall'utente
      if (customSounds.length > 0) {
        const grpCustom = document.createElement('optgroup');
        grpCustom.label = '🎵 I tuoi Suoni (MP3 / WAV)';
        customSounds.forEach(function (s) {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = '🎵 ' + s.name + ' (' + s.ext + ')';
          grpCustom.appendChild(opt);
        });
        sel.appendChild(grpCustom);
      }

      // Gruppo secondario: suoni sintetizzati integrati
      const grpBuiltin = document.createElement('optgroup');
      grpBuiltin.label = 'Suoni base integrati';
      builtinItems
        .filter(function (b) { return b.id !== 'none'; })
        .forEach(function (item) {
          const opt = document.createElement('option');
          opt.value = item.id;
          opt.textContent = item.label;
          grpBuiltin.appendChild(opt);
        });
      sel.appendChild(grpBuiltin);

      if (currentVal != null) {
        sel.value = currentVal;
      }
    };

    fill('set-sound-chat', window.OmniSound.CHAT_SOUNDS, currentConfig.soundChat != null ? currentConfig.soundChat : 'none');
    fill('set-sound-feed', window.OmniSound.FEED_SOUNDS, currentConfig.soundFeed != null ? currentConfig.soundFeed : 'none');
  }
  populateSoundSelects();

  function renderCustomSoundsList() {
    const listEl = document.getElementById('custom-sounds-list');
    if (!listEl) return;
    if (!customSounds.length) {
      listEl.innerHTML = '';
      return;
    }
    listEl.innerHTML = '';
    customSounds.forEach(function (s) {
      const row = document.createElement('div');
      row.className = 'omni-custom-theme-row';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'omni-custom-theme-name';
      nameSpan.textContent = '🎵 ' + s.file;
      nameSpan.title = 'Clicca per ascoltare';
      nameSpan.addEventListener('click', function () {
        if (window.OmniSound) {
          const volEl = document.getElementById('set-sound-vol');
          window.OmniSound.play(s.id, volEl ? Number(volEl.value) : 75, 'chat', true);
        }
      });

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'omni-mini-btn';
      playBtn.textContent = '▶';
      playBtn.title = 'Ascolta';
      playBtn.addEventListener('click', function () {
        if (window.OmniSound) {
          const volEl = document.getElementById('set-sound-vol');
          window.OmniSound.play(s.id, volEl ? Number(volEl.value) : 75, 'chat', true);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'omni-mini-btn danger';
      delBtn.textContent = '🗑';
      delBtn.title = 'Elimina file audio';
      delBtn.addEventListener('click', async function () {
        try {
          const res = await fetch('/api/delete-sound', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ file: s.file })
          });
          const data = await res.json();
          if (data && data.ok && Array.isArray(data.sounds)) {
            loadCustomSounds(data.sounds);
            showToast('Suono eliminato: ' + s.file, 'ok');
          }
        } catch (_) {}
      });

      row.appendChild(nameSpan);
      row.appendChild(playBtn);
      row.appendChild(delBtn);
      listEl.appendChild(row);
    });
  }

  function shouldPlayOnClient(mode) {
    const m = mode || 'desktop';
    if (m === 'all') return !isViewersOnlyMode;
    if (m === 'desktop') return isDesktopApp;
    if (m === 'dock') return isObsDock;
    if (m === 'overlay') return isChatOverlayMode;
    if (m === 'tts-overlay') return isTtsOverlayMode;
    if (m === 'sounds-overlay') return isSoundsOverlayMode;
    if (m === 'desktop-tts') return isDesktopApp || isTtsOverlayMode;
    if (m === 'dock-tts') return isObsDock || isTtsOverlayMode;
    if (m === 'desktop-sounds') return isDesktopApp || isSoundsOverlayMode;
    if (m === 'dock-sounds') return isObsDock || isSoundsOverlayMode;
    if (m === 'desktop-overlay') return isDesktopApp || isChatOverlayMode;
    if (m === 'dock-overlay') return isObsDock || isChatOverlayMode;
    return isDesktopApp;
  }

  function shouldPlaySoundHere() {
    return shouldPlayOnClient(currentConfig && currentConfig.soundOutput);
  }

  function shouldPlayTtsHere() {
    return shouldPlayOnClient(currentConfig && currentConfig.ttsOutput);
  }

  async function savePatch(patch) {
    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
    } catch (err) {
      console.warn('[OmniChat UI] Errore salvataggio:', err);
    }
  }

  function shouldSpeakPlatform(platform) {
    const p = String(platform || '').toLowerCase();
    if (p === 'twitch') return currentConfig.ttsTwitch !== false;
    if (p === 'youtube') return currentConfig.ttsYoutube !== false;
    if (p === 'kick') return currentConfig.ttsKick !== false;
    if (p === 'tiktok') return currentConfig.ttsTiktok !== false;
    return true;
  }

  let neuralTtsVoices = [
    { id: 'edge:it-IT-IsabellaNeural', label: 'Isabella (IT · Femminile · Naturale)' },
    { id: 'edge:it-IT-DiegoNeural', label: 'Diego (IT · Maschile · Naturale)' },
    { id: 'edge:it-IT-ElsaNeural', label: 'Elsa (IT · Femminile · Chiara)' },
    { id: 'edge:it-IT-GiuseppeMultilingualNeural', label: 'Giuseppe (IT · Maschile · Multilingua)' }
  ];

  function populateTtsVoices() {
    const sel = document.getElementById('set-tts-voice');
    if (!sel || !window.OmniTTS) return;
    const pcVoices = window.OmniTTS.getVoices();
    const curVal = currentConfig.ttsVoice != null ? currentConfig.ttsVoice : 'edge:it-IT-IsabellaNeural';
    sel.innerHTML = '';

    if (neuralTtsVoices.length) {
      const grpNeural = document.createElement('optgroup');
      grpNeural.label = '🌟 Voci Neurali Naturali (Gratis · Online)';
      neuralTtsVoices.forEach(function (v) {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = v.label;
        grpNeural.appendChild(opt);
      });
      sel.appendChild(grpNeural);
    }

    const grpPc = document.createElement('optgroup');
    grpPc.label = '💻 Voci locali del PC (Offline)';
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = 'Automatica (Italiano PC)';
    grpPc.appendChild(autoOpt);
    pcVoices.forEach(function (v) {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = v.name + (v.lang ? ' (' + v.lang + ')' : '');
      grpPc.appendChild(opt);
    });
    sel.appendChild(grpPc);

    sel.value = curVal;
  }
  if (window.OmniTTS) {
    populateTtsVoices();
    window.OmniTTS.onVoicesChanged(populateTtsVoices);
  }

  function handleIncomingEvent(ev, allowSound) {
    if (!ev) return;
    if (ev.kind === 'chat') {
      const rendered = window.OmniWidget.pushChat(ev);
      if (allowSound && rendered) {
        if (window.OmniSound && shouldPlaySoundHere()) {
          const preset = currentConfig.soundChat != null ? currentConfig.soundChat : 'none';
          window.OmniSound.play(preset, currentConfig.soundVolume, 'chat', false);
        }
        if (window.OmniTTS && shouldPlayTtsHere() && currentConfig.ttsEnabled && currentConfig.ttsReadChat !== false && shouldSpeakPlatform(ev.platform)) {
          const who = ev.displayName || ev.username || '';
          const phrase = currentConfig.ttsReadUsername !== false && who ? who + ' dice: ' + (ev.text || '') : (ev.text || '');
          window.OmniTTS.speak(phrase, {
            voice: currentConfig.ttsVoice || '',
            rate: currentConfig.ttsRate != null ? Number(currentConfig.ttsRate) : 1.0,
            volume: currentConfig.ttsVolume != null ? Number(currentConfig.ttsVolume) : 85
          });
        }
      }
    } else if (ev.kind === 'feed') {
      const rendered = window.OmniWidget.pushFeed(ev);
      if (allowSound && rendered) {
        if (window.OmniSound && shouldPlaySoundHere()) {
          const preset = currentConfig.soundFeed != null ? currentConfig.soundFeed : 'none';
          window.OmniSound.play(preset, currentConfig.soundVolume, 'feed', false);
        }
        if (window.OmniTTS && shouldPlayTtsHere() && currentConfig.ttsEnabled && currentConfig.ttsReadFeed !== false && shouldSpeakPlatform(ev.platform)) {
          const parts = [ev.username || '', ev.actionText || '', ev.amountLabel || '', ev.message || '']
            .map(function (s) { return String(s || '').trim(); })
            .filter(Boolean);
          window.OmniTTS.speak(parts.join(' '), {
            voice: currentConfig.ttsVoice || '',
            rate: currentConfig.ttsRate != null ? Number(currentConfig.ttsRate) : 1.0,
            volume: currentConfig.ttsVolume != null ? Number(currentConfig.ttsVolume) : 85
          });
        }
      }
    } else if (ev.kind === 'delete-message') {
      window.OmniWidget.deleteMessage(ev.msgId);
    } else if (ev.kind === 'delete-messages') {
      if (typeof window.OmniWidget.deleteMessagesByUser === 'function') {
        window.OmniWidget.deleteMessagesByUser(ev.userId);
      }
    } else if (ev.kind === 'clear-chat') {
      window.OmniWidget.clear();
    }
  }

  function connectHub() {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    if (ws) {
      try {
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      } catch (_) {}
      ws = null;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = proto + '//' + window.location.host + '/ws';
    const sock = new WebSocket(wsUrl);
    ws = sock;

    sock.onmessage = function (msg) {
      if (ws !== sock) return;
      try {
        const packet = JSON.parse(msg.data);
        if (packet.type === 'init' && packet.payload) {
          const p = packet.payload;
          // Se l'app Desktop è stata riavviata/aggiornata mentre OBS era aperto, ricarica la pagina per prendere subito tutto fresco
          if (p.bootId && connectedBootId && p.bootId !== connectedBootId) {
            window.location.reload();
            return;
          }
          if (p.bootId) connectedBootId = p.bootId;
          if (p.appVersion) {
            document.title = 'OmniChat v' + p.appVersion + ' — Multi-Platform Chat & Feed';
            const verEl = document.getElementById('omni-app-ver');
            if (verEl) verEl.textContent = 'v' + p.appVersion;
          }

          if (Array.isArray(p.systemFonts)) {
            systemFonts = p.systemFonts;
            populateFontSelects('');
          }
          loadExternalThemes(p.themes, true);
          loadCustomSounds(p.sounds);
          if (Array.isArray(p.ttsVoices) && p.ttsVoices.length) {
            neuralTtsVoices = p.ttsVoices;
            populateTtsVoices();
          }
          applyAppConfig(p.config);
          renderStatus(p.status);
          if (p.viewers) renderViewers(p.viewers);
          if (p.urls) {
            const dEl = document.getElementById('obs-dock-url');
            const oEl = document.getElementById('obs-overlay-url');
            const vEl = document.getElementById('obs-viewers-url');
            const tEl = document.getElementById('obs-tts-url');
            const sEl = document.getElementById('obs-sounds-url');
            const dAutoEl = document.getElementById('obs-dock-auto-url');
            const oAutoEl = document.getElementById('obs-overlay-auto-url');
            const vAutoEl = document.getElementById('obs-viewers-auto-url');
            const tAutoEl = document.getElementById('obs-tts-auto-url');
            const sAutoEl = document.getElementById('obs-sounds-auto-url');
            if (dEl) dEl.textContent = p.urls.dock;
            if (oEl) oEl.textContent = p.urls.overlay;
            if (vEl && p.urls.viewers) vEl.textContent = p.urls.viewers;
            if (tEl && p.urls.tts) tEl.textContent = p.urls.tts;
            if (sEl && p.urls.sounds) sEl.textContent = p.urls.sounds;
            if (dAutoEl && p.urls.dockAuto) dAutoEl.textContent = p.urls.dockAuto;
            if (oAutoEl && p.urls.overlayAuto) oAutoEl.textContent = p.urls.overlayAuto;
            if (vAutoEl && p.urls.viewersAuto) vAutoEl.textContent = p.urls.viewersAuto;
            if (tAutoEl && p.urls.ttsAuto) tAutoEl.textContent = p.urls.ttsAuto;
            if (sAutoEl && p.urls.soundsAuto) sAutoEl.textContent = p.urls.soundsAuto;
          }
          if (p.themesDir) {
            const tEl = document.getElementById('themes-dir-label');
            if (tEl) tEl.textContent = p.themesDir;
          }
          window.OmniWidget.clear();
          if (Array.isArray(p.history)) {
            p.history.forEach(function (ev) {
              handleIncomingEvent(ev, false);
            });
          }

          // Al primo avvio (nessun canale ancora configurato) apre la Guida Rapida (?)
          const cfg0 = p.config || {};
          const hasAnySource = Boolean(
            cfg0.twitchChannel || cfg0.tiktokUsername || cfg0.kickChannel || cfg0.ytTarget || cfg0.seJwt
          );
          if (!isOverlayMode && !hasAnySource && helpDrawer && !helpDrawer.dataset.autoShown) {
            helpDrawer.dataset.autoShown = '1';
            closeAllDrawers();
            helpDrawer.classList.add('open');
            if (btnHelp) btnHelp.classList.add('active');
          }
        } else if (packet.type === 'event') {
          handleIncomingEvent(packet.payload, true);
        } else if (packet.type === 'status') {
          renderStatus(packet.payload);
        } else if (packet.type === 'viewers') {
          renderViewers(packet.payload);
        } else if (packet.type === 'config') {
          applyAppConfig(packet.payload);
        } else if (packet.type === 'themes') {
          loadExternalThemes(packet.payload, true);
          window.OmniWidget.applyConfig({ theme: currentConfig.theme });
        } else if (packet.type === 'sounds') {
          loadCustomSounds(packet.payload);
        } else if (packet.type === 'stream-info' && packet.payload) {
          const siTitle = document.getElementById('si-title');
          const siGame = document.getElementById('si-game');
          if (siTitle && document.activeElement !== siTitle && packet.payload.title != null) {
            siTitle.value = packet.payload.title;
            updateStreamTitleCounter();
          }
          if (siGame && document.activeElement !== siGame && packet.payload.gameName != null) {
            siGame.value = packet.payload.gameName;
          }
          if (packet.payload.twitchGameId) selectedTwitchGameId = packet.payload.twitchGameId;
          if (packet.payload.ytStudioUrl) lastYtStudioUrl = packet.payload.ytStudioUrl;
        }
      } catch (err) {
        console.warn('[OmniChat UI] Errore messaggio WS:', err);
      }
    };

    sock.onerror = function () {
      try {
        sock.close();
      } catch (_) {}
    };

    sock.onclose = function () {
      if (ws !== sock) return;
      ws = null;
      renderStatus({ hub: { label: 'In attesa di OmniChat...', status: 'wait' } });
      wsReconnectTimer = setTimeout(connectHub, 1000);
    };
  }

  /* ------------------------------------------------------------------------
     BINDING CONTROLLI UI
     ------------------------------------------------------------------------ */
  if (btnSettings) {
    btnSettings.addEventListener('click', function () {
      toggleDrawer(drawer, btnSettings);
    });
  }

  if (btnHelp) {
    btnHelp.addEventListener('click', function () {
      toggleDrawer(helpDrawer, btnHelp);
    });
  }

  if (btnThemes) {
    btnThemes.addEventListener('click', function () {
      const opening = !themeStudio.classList.contains('open');
      toggleDrawer(themeStudio, btnThemes);
      if (opening && !editingTheme) {
        resetThemeStudioForm();
      }
    });
  }

  /* ------------------------------------------------------------------------
     PANNELLO STREAM TITLE & GAME MULTISTREAM (✏ — v2.7)
     ------------------------------------------------------------------------ */
  function updateStreamTitleCounter() {
    const inp = document.getElementById('si-title');
    const cnt = document.getElementById('si-title-count');
    if (inp && cnt) cnt.textContent = String((inp.value || '').length);
  }

  async function loadCurrentStreamInfo(showFeedback) {
    const hint = document.getElementById('si-status-hint');
    if (hint) hint.textContent = 'Lettura Titolo e Gioco attuali in corso...';
    try {
      const res = await fetch('/api/stream-info');
      const data = await res.json();
      if (data && data.ok) {
        const titleEl = document.getElementById('si-title');
        const gameEl = document.getElementById('si-game');
        if (titleEl && data.title) {
          titleEl.value = data.title;
          updateStreamTitleCounter();
        }
        if (gameEl && data.gameName) {
          gameEl.value = data.gameName;
        }
        selectedTwitchGameId = data.twitchGameId || '';
        if (data.ytStudioUrl) lastYtStudioUrl = data.ytStudioUrl;

        const p = data.platforms || {};
        const twChk = document.getElementById('si-plat-twitch');
        const ytChk = document.getElementById('si-plat-youtube');
        const kkChk = document.getElementById('si-plat-kick');
        if (twChk && p.twitch) twChk.checked = Boolean(p.twitch.canUpdate);
        if (ytChk && p.youtube) ytChk.checked = Boolean(p.youtube.canUpdate);
        if (kkChk && p.kick) kkChk.checked = Boolean(p.kick.canUpdate);

        const readyList = ['twitch', 'youtube', 'kick']
          .filter(function (k) { return p[k] && p[k].canUpdate; })
          .map(function (k) { return k.toUpperCase(); });
        if (hint) {
          hint.textContent = readyList.length
            ? 'Pronte per aggiornamento: ' + readyList.join(', ') + '. (TikTok: usa 📋 Copia Titolo)'
            : 'Collega almeno un Token OAuth in ⚙ (Twitch / YouTube / Kick) per aggiornare la live.';
        }
        if (showFeedback) showToast('✓ Titolo e Gioco letti dalle piattaforme', 'ok');
      }
    } catch (err) {
      if (hint) hint.textContent = 'Impossibile leggere lo stato attuale: ' + err.message;
    }
  }

  if (btnStreamInfo) {
    btnStreamInfo.addEventListener('click', function () {
      const opening = streamInfoDrawer && !streamInfoDrawer.classList.contains('open');
      toggleDrawer(streamInfoDrawer, btnStreamInfo);
      if (opening) {
        loadCurrentStreamInfo(false);
      }
    });
  }

  /* ------------------------------------------------------------------------
     PANNELLO PERSONE IN CHAT PER PIATTAFORMA (👥 — v3.0)
     ------------------------------------------------------------------------ */
  function renderChattersList() {
    const listEl = document.getElementById('ch-list');
    const searchEl = document.getElementById('ch-search');
    if (!listEl) return;

    const q = (searchEl ? searchEl.value : '').trim().toLowerCase();
    const plats = (chattersData && chattersData.platforms) || {};
    let items = [];
    if (activeChattersPlat === 'all') {
      items = []
        .concat(plats.twitch || [])
        .concat(plats.youtube || [])
        .concat(plats.kick || [])
        .concat(plats.tiktok || []);
    } else {
      items = (plats[activeChattersPlat] || []).slice();
    }

    if (q) {
      items = items.filter(function (u) {
        return (
          String(u.displayName || '').toLowerCase().includes(q) ||
          String(u.username || '').toLowerCase().includes(q)
        );
      });
    }

    if (!items.length) {
      listEl.innerHTML =
        '<div class="omni-set-hint">Nessun utente trovato in questa vista. (Twitch mostra anche i lurker se ricollegato; TikTok mostra chi entra; YouTube/Kick chi scrive in chat)</div>';
      return;
    }

    const dotMap = { twitch: 'tw', youtube: 'yt', kick: 'kk', tiktok: 'tt' };
    const srcLabelMap = { connected: 'In chat', joined: 'Entrato', active: 'Attivo' };

    listEl.innerHTML = '';
    items.slice(0, 250).forEach(function (u) {
      const row = document.createElement('div');
      row.className = 'omni-chatter-row';
      row.title = 'Clicca per inserire @' + (u.displayName || u.username) + ' nella barra chat';

      const dot = document.createElement('span');
      dot.className = 'omni-viewer-dot ' + (dotMap[u.platform] || 'tw');
      row.appendChild(dot);

      const name = document.createElement('span');
      name.className = 'omni-chatter-name';
      name.textContent = u.displayName || u.username || 'Utente';
      row.appendChild(name);

      if (Array.isArray(u.roles) && u.roles.length) {
        const topRole = String(u.roles[0]).toUpperCase().slice(0, 4);
        const rSpan = document.createElement('span');
        rSpan.className = 'omni-chatter-tag';
        rSpan.textContent = topRole === 'BROA' ? 'HOST' : topRole;
        row.appendChild(rSpan);
      }

      const tag = document.createElement('span');
      tag.className = 'omni-chatter-tag ' + (u.source || 'active');
      tag.textContent = srcLabelMap[u.source] || 'Attivo';
      row.appendChild(tag);

      row.addEventListener('click', function () {
        const compInput = document.getElementById('omni-send-input');
        if (compInput) {
          const handle = '@' + (u.username || u.displayName) + ' ';
          compInput.value = compInput.value ? compInput.value.trimEnd() + ' ' + handle : handle;
          closeAllDrawers();
          compInput.focus();
        }
      });

      listEl.appendChild(row);
    });
  }

  async function loadChatters(showFeedback) {
    const listEl = document.getElementById('ch-list');
    if (listEl && !chattersData.counts.total) {
      listEl.innerHTML = '<div class="omni-set-hint">Lettura utenti in chat...</div>';
    }
    try {
      const res = await fetch('/api/chatters');
      const data = await res.json();
      if (data && data.ok) {
        chattersData = data;
        const c = data.counts || {};
        const setTxt = function (id, val) {
          const el = document.getElementById(id);
          if (el) el.textContent = String(val || 0);
        };
        setTxt('ch-total-count', c.total);
        setTxt('ch-cnt-twitch', c.twitch);
        setTxt('ch-cnt-youtube', c.youtube);
        setTxt('ch-cnt-kick', c.kick);
        setTxt('ch-cnt-tiktok', c.tiktok);

        const noteEl = document.getElementById('ch-twitch-note');
        if (noteEl) {
          if (data.twitchNote) {
            noteEl.textContent = data.twitchNote;
            noteEl.style.display = 'block';
          } else {
            noteEl.style.display = 'none';
          }
        }
        renderChattersList();
        if (showFeedback) showToast('✓ Elenco utenti aggiornato (' + (c.total || 0) + ')', 'ok');
      }
    } catch (err) {
      if (listEl) listEl.innerHTML = '<div class="omni-set-hint">Errore lettura utenti: ' + err.message + '</div>';
    }
  }

  let chattersRefreshTimer = null;

  function stopChattersAutoRefresh() {
    if (chattersRefreshTimer) {
      clearInterval(chattersRefreshTimer);
      chattersRefreshTimer = null;
    }
  }

  function openChattersPanel() {
    const opening = chattersDrawer && !chattersDrawer.classList.contains('open');
    stopChattersAutoRefresh();
    toggleDrawer(chattersDrawer, btnChatters);
    if (opening) {
      loadChatters(false);
      // Aggiorna automaticamente la lista ogni 8s finché il pannello resta aperto
      chattersRefreshTimer = setInterval(function () {
        if (!chattersDrawer || !chattersDrawer.classList.contains('open')) {
          stopChattersAutoRefresh();
          return;
        }
        loadChatters(false);
      }, 8000);
    }
  }

  if (btnChatters) {
    btnChatters.addEventListener('click', openChattersPanel);
  }

  const viewerBarEl = document.getElementById('omni-viewer-bar');
  if (viewerBarEl && !isOverlayMode) {
    viewerBarEl.title = 'Clicca per vedere le persone in chat';
    viewerBarEl.addEventListener('click', openChattersPanel);
  }

  document.querySelectorAll('[data-ch-plat]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      activeChattersPlat = tab.getAttribute('data-ch-plat') || 'all';
      document.querySelectorAll('[data-ch-plat]').forEach(function (b) {
        b.classList.toggle('active', b === tab);
      });
      renderChattersList();
    });
  });

  const chSearchInput = document.getElementById('ch-search');
  if (chSearchInput) {
    chSearchInput.addEventListener('input', renderChattersList);
  }

  const btnChRefresh = document.getElementById('btn-ch-refresh');
  if (btnChRefresh) {
    btnChRefresh.addEventListener('click', function () {
      loadChatters(true);
    });
  }

  const btnChClear = document.getElementById('btn-ch-clear');
  if (btnChClear) {
    btnChClear.addEventListener('click', async function () {
      await fetch('/api/chatters/clear', { method: 'POST' }).catch(function () {});
      loadChatters(false);
      showToast('Lista utenti sessione azzerata', 'ok');
    });
  }

  const siTitleInput = document.getElementById('si-title');
  if (siTitleInput) {
    siTitleInput.addEventListener('input', updateStreamTitleCounter);
  }

  const siGameInput = document.getElementById('si-game');
  const siGameResults = document.getElementById('si-game-results');
  let siGameSearchTimer = null;

  function hideGameResults() {
    if (siGameResults) {
      siGameResults.classList.remove('open');
      siGameResults.innerHTML = '';
    }
  }

  if (siGameInput && siGameResults) {
    siGameInput.addEventListener('input', function () {
      selectedTwitchGameId = '';
      const q = siGameInput.value.trim();
      if (siGameSearchTimer) clearTimeout(siGameSearchTimer);
      if (q.length < 2) {
        hideGameResults();
        return;
      }
      siGameSearchTimer = setTimeout(async function () {
        try {
          const res = await fetch('/api/stream-info/search-games?q=' + encodeURIComponent(q));
          const data = await res.json();
          const games = (data && Array.isArray(data.games)) ? data.games : [];
          if (!games.length) {
            hideGameResults();
            return;
          }
          siGameResults.innerHTML = '';
          games.forEach(function (g) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'omni-game-opt';
            if (g.boxArtUrl) {
              const img = document.createElement('img');
              img.className = 'omni-game-thumb';
              img.src = g.boxArtUrl.replace('{width}', '40').replace('{height}', '52');
              img.alt = '';
              btn.appendChild(img);
            }
            const span = document.createElement('span');
            span.textContent = g.name;
            btn.appendChild(span);
            btn.addEventListener('mousedown', function (e) {
              e.preventDefault();
              siGameInput.value = g.name;
              selectedTwitchGameId = g.id || '';
              hideGameResults();
            });
            siGameResults.appendChild(btn);
          });
          siGameResults.classList.add('open');
        } catch (_) {
          hideGameResults();
        }
      }, 220);
    });

    siGameInput.addEventListener('blur', function () {
      setTimeout(hideGameResults, 180);
    });
  }

  const btnSiUpdate = document.getElementById('btn-si-update');
  if (btnSiUpdate) {
    btnSiUpdate.addEventListener('click', async function () {
      const title = (document.getElementById('si-title').value || '').trim();
      const gameName = (document.getElementById('si-game').value || '').trim();
      const ytAppendGame = Boolean(document.getElementById('si-yt-append-game').checked);
      const targets = [];
      if (document.getElementById('si-plat-twitch').checked) targets.push('twitch');
      if (document.getElementById('si-plat-youtube').checked) targets.push('youtube');
      if (document.getElementById('si-plat-kick').checked) targets.push('kick');

      if (!targets.length) {
        showToast('⚠ Seleziona almeno una piattaforma', 'err');
        return;
      }
      if (!title && !gameName) {
        showToast('⚠ Inserisci almeno il Titolo o il Gioco', 'err');
        return;
      }

      const prevLbl = btnSiUpdate.textContent;
      btnSiUpdate.disabled = true;
      btnSiUpdate.textContent = 'Aggiornamento...';
      try {
        const res = await fetch('/api/stream-info/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title,
            gameName: gameName,
            twitchGameId: selectedTwitchGameId,
            targets: targets,
            ytAppendGame: ytAppendGame
          })
        });
        const data = await res.json();
        if (data && data.ytStudioUrl) lastYtStudioUrl = data.ytStudioUrl;
        if (data && data.ok) {
          const okList = (data.updated || []).map(function (p) { return p.toUpperCase(); }).join(', ');
          if (data.errors && data.errors.length) {
            showToast('✓ Aggiornato ' + okList + ' | Avviso: ' + data.errors.join('; '), 'ok');
          } else {
            showToast('✓ Live aggiornata su ' + okList + '!', 'ok');
          }
        } else {
          const errMsg = (data && data.errors && data.errors.join(' | ')) || 'Aggiornamento non riuscito';
          showToast('⚠ ' + errMsg, 'err');
        }
      } catch (err) {
        showToast('⚠ Errore aggiornamento: ' + err.message, 'err');
      } finally {
        btnSiUpdate.disabled = false;
        btnSiUpdate.textContent = prevLbl;
      }
    });
  }

  const btnSiRefresh = document.getElementById('btn-si-refresh');
  if (btnSiRefresh) {
    btnSiRefresh.addEventListener('click', function () {
      loadCurrentStreamInfo(true);
    });
  }

  const btnSiYtStudio = document.getElementById('btn-si-yt-studio');
  if (btnSiYtStudio) {
    btnSiYtStudio.addEventListener('click', function () {
      fetch('/api/open-yt-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: lastYtStudioUrl })
      }).catch(function () {});
    });
  }

  const btnSiCopyTt = document.getElementById('btn-si-copy-tt');
  if (btnSiCopyTt) {
    btnSiCopyTt.addEventListener('click', function () {
      const title = (document.getElementById('si-title').value || '').trim();
      if (!title) {
        showToast('⚠ Scrivi prima un titolo da copiare', 'err');
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(title).then(function () {
          showToast('✓ Titolo copiato! Incollalo su TikTok LIVE Studio', 'ok');
        });
      }
    });
  }

  const btnHelpToSettings = document.getElementById('btn-help-open-settings');
  if (btnHelpToSettings) {
    btnHelpToSettings.addEventListener('click', function () {
      closeAllDrawers();
      if (drawer) drawer.classList.add('open');
      if (btnSettings) btnSettings.classList.add('active');
    });
  }

  const btnHelpClose = document.getElementById('btn-help-close');
  if (btnHelpClose) {
    btnHelpClose.addEventListener('click', closeAllDrawers);
  }

  // Dropdown temi & filtri barra superiore
  const themeSelect = document.getElementById('omni-dock-theme');
  if (themeSelect) {
    themeSelect.addEventListener('change', function () {
      savePatch({ theme: themeSelect.value });
    });
  }

  document.querySelectorAll('[data-dock-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const key = btn.getAttribute('data-dock-toggle');
      const nextVal = !Boolean(currentConfig[key]);
      const patch = {};
      patch[key] = nextVal;
      savePatch(patch);
    });
  });

  const clearBtn = document.getElementById('omni-dock-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      fetch('/api/clear', { method: 'POST' }).catch(function () {});
    });
  }

  // Controlli Studio Temi (🎨)
  const tsFontSearch = document.getElementById('ts-font-search');
  if (tsFontSearch) {
    tsFontSearch.addEventListener('input', function () {
      populateFontSelects(tsFontSearch.value);
    });
  }

  ['ts-font-head', 'ts-font-body', 'ts-preset', 'ts-bg', 'ts-border', 'ts-text', 'ts-feed'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', updateThemePreview);
      el.addEventListener('change', updateThemePreview);
    }
  });

  const tsOpacity = document.getElementById('ts-opacity');
  if (tsOpacity) {
    tsOpacity.addEventListener('input', function () {
      document.getElementById('ts-opacity-lbl').textContent = tsOpacity.value + '%';
      updateThemePreview();
    });
  }

  const tsRadius = document.getElementById('ts-radius');
  if (tsRadius) {
    tsRadius.addEventListener('input', function () {
      document.getElementById('ts-radius-lbl').textContent = tsRadius.value + 'px';
      updateThemePreview();
    });
  }

  const tsResetBtn = document.getElementById('ts-reset-form');
  if (tsResetBtn) {
    tsResetBtn.addEventListener('click', resetThemeStudioForm);
  }

  const tsSaveBtn = document.getElementById('ts-save');
  if (tsSaveBtn) {
    tsSaveBtn.addEventListener('click', async function () {
      const payload = {
        name: document.getElementById('ts-name').value.trim(),
        fontHead: document.getElementById('ts-font-head').value,
        fontBody: document.getElementById('ts-font-body').value,
        preset: document.getElementById('ts-preset').value,
        bgColor: document.getElementById('ts-bg').value,
        borderColor: document.getElementById('ts-border').value,
        textColor: document.getElementById('ts-text').value,
        feedColor: document.getElementById('ts-feed').value,
        bgOpacity: Number(document.getElementById('ts-opacity').value) / 100,
        radius: Number(document.getElementById('ts-radius').value)
      };
      if (editingTheme) {
        payload.editId = editingTheme.id;
        payload.editFile = editingTheme.file;
      }

      try {
        const res = await fetch('/api/create-theme', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data && data.ok && data.themes) {
          loadExternalThemes(data.themes, true);
          editingTheme = { id: data.id, file: data.fileName };
          if (data.id) {
            await savePatch({ theme: data.id });
          }
        }
      } catch (err) {
        console.warn('[OmniChat UI] Errore salvataggio tema:', err);
      }
    });
  }

  const tsOpenFolder = document.getElementById('ts-open-folder');
  if (tsOpenFolder) {
    tsOpenFolder.addEventListener('click', function () {
      fetch('/api/open-themes-folder', { method: 'POST' }).catch(function () {});
    });
  }

  const tsReload = document.getElementById('ts-reload');
  if (tsReload) {
    tsReload.addEventListener('click', reloadThemesFromDisk);
  }

  // Navigazione Tab dentro Guida Rapida (?)
  document.querySelectorAll('[data-help-tab]').forEach(function (tabBtn) {
    tabBtn.addEventListener('click', function () {
      const targetTab = tabBtn.getAttribute('data-help-tab');
      document.querySelectorAll('[data-help-tab]').forEach(function (b) {
        b.classList.toggle('active', b === tabBtn);
      });
      document.querySelectorAll('[data-help-panel]').forEach(function (p) {
        p.classList.toggle('active', p.getAttribute('data-help-panel') === targetTab);
      });
    });
  });

  // Navigazione Tab dentro Impostazioni (⚙)
  document.querySelectorAll('[data-set-tab]').forEach(function (tabBtn) {
    tabBtn.addEventListener('click', function () {
      const targetTab = tabBtn.getAttribute('data-set-tab');
      document.querySelectorAll('[data-set-tab]').forEach(function (b) {
        b.classList.toggle('active', b === tabBtn);
      });
      document.querySelectorAll('[data-set-panel]').forEach(function (p) {
        p.classList.toggle('active', p.getAttribute('data-set-panel') === targetTab);
      });
    });
  });

  // Controlli Cassetto Impostazioni (⚙) — Sincronizzazione IN TEMPO REALE verso OBS!
  [
    ['set-ui-style', 'uiStyle'],
    ['set-density', 'density'],
    ['set-layout', 'layoutDirection'],
    ['set-anim', 'animationStyle']
  ].forEach(function (pair) {
    const el = document.getElementById(pair[0]);
    if (el) {
      el.addEventListener('change', function () {
        const patch = {};
        patch[pair[1]] = el.value;
        savePatch(patch);
      });
    }
  });

  let fontSaveTimer = null;
  const fontSlider = document.getElementById('set-fontsize');
  if (fontSlider) {
    fontSlider.addEventListener('input', function () {
      const sz = Number(fontSlider.value);
      document.getElementById('set-fontsize-lbl').textContent = sz + 'px';
      window.OmniWidget.applyConfig({ fontSize: sz });
      if (fontSaveTimer) clearTimeout(fontSaveTimer);
      fontSaveTimer = setTimeout(function () {
        savePatch({ fontSize: sz });
      }, 120);
    });
    fontSlider.addEventListener('change', function () {
      if (fontSaveTimer) clearTimeout(fontSaveTimer);
      savePatch({ fontSize: Number(fontSlider.value) });
    });
  }

  [
    ['set-composer', 'showChatComposer'],
    ['set-timestamp', 'showTimestamp'],
    ['set-badges', 'showRoleBadges'],
    ['set-hidecmd', 'hideCommands'],
    ['set-ttlikes', 'feedTiktokLikes'],
    ['set-overlay-dots', 'overlayDotOnly'],
    ['set-show-viewers', 'showViewerBar'],
    ['set-overlay-viewers', 'showViewersInOverlay'],
    ['set-viewer-breakdown', 'showViewerBreakdown'],
    ['set-tts-enabled', 'ttsEnabled'],
    ['set-tts-chat', 'ttsReadChat'],
    ['set-tts-feed', 'ttsReadFeed'],
    ['set-tts-user', 'ttsReadUsername'],
    ['set-tts-twitch', 'ttsTwitch'],
    ['set-tts-youtube', 'ttsYoutube'],
    ['set-tts-kick', 'ttsKick'],
    ['set-tts-tiktok', 'ttsTiktok']
  ].forEach(function (pair) {
    const el = document.getElementById(pair[0]);
    if (el) {
      el.addEventListener('change', function () {
        const patch = {};
        patch[pair[1]] = el.checked;
        savePatch(patch);
      });
    }
  });

  let ignoredSaveTimer = null;
  const ignoredInput = document.getElementById('set-ignored');
  if (ignoredInput) {
    ignoredInput.addEventListener('input', function () {
      if (ignoredSaveTimer) clearTimeout(ignoredSaveTimer);
      ignoredSaveTimer = setTimeout(function () {
        savePatch({ ignoredUsers: ignoredInput.value.trim() });
      }, 450);
    });
    ignoredInput.addEventListener('change', function () {
      if (ignoredSaveTimer) clearTimeout(ignoredSaveTimer);
      savePatch({ ignoredUsers: ignoredInput.value.trim() });
    });
  }

  // Controlli Suoni Notifica (Chat & Feed) — Live sync + anteprima immediata!
  const soundChatSel = document.getElementById('set-sound-chat');
  if (soundChatSel) {
    soundChatSel.addEventListener('change', function () {
      savePatch({ soundChat: soundChatSel.value });
      if (window.OmniSound && soundChatSel.value !== 'none') {
        const volEl = document.getElementById('set-sound-vol');
        window.OmniSound.play(soundChatSel.value, volEl ? Number(volEl.value) : 65, 'chat', true);
      }
    });
  }

  const soundFeedSel = document.getElementById('set-sound-feed');
  if (soundFeedSel) {
    soundFeedSel.addEventListener('change', function () {
      savePatch({ soundFeed: soundFeedSel.value });
      if (window.OmniSound && soundFeedSel.value !== 'none') {
        const volEl = document.getElementById('set-sound-vol');
        window.OmniSound.play(soundFeedSel.value, volEl ? Number(volEl.value) : 65, 'feed', true);
      }
    });
  }

  const testSoundChatBtn = document.getElementById('btn-test-sound-chat');
  if (testSoundChatBtn) {
    testSoundChatBtn.addEventListener('click', function () {
      if (!window.OmniSound) return;
      const sel = document.getElementById('set-sound-chat');
      const volEl = document.getElementById('set-sound-vol');
      const preset = sel ? sel.value : 'mechanical';
      if (preset !== 'none') {
        window.OmniSound.play(preset, volEl ? Number(volEl.value) : 65, 'chat', true);
      }
    });
  }

  const testSoundFeedBtn = document.getElementById('btn-test-sound-feed');
  if (testSoundFeedBtn) {
    testSoundFeedBtn.addEventListener('click', function () {
      if (!window.OmniSound) return;
      const sel = document.getElementById('set-sound-feed');
      const volEl = document.getElementById('set-sound-vol');
      const preset = sel ? sel.value : 'typewriter-bell';
      if (preset !== 'none') {
        window.OmniSound.play(preset, volEl ? Number(volEl.value) : 65, 'feed', true);
      }
    });
  }

  let soundVolTimer = null;
  const soundVolSlider = document.getElementById('set-sound-vol');
  if (soundVolSlider) {
    soundVolSlider.addEventListener('input', function () {
      const v = Number(soundVolSlider.value);
      const lbl = document.getElementById('set-sound-vol-lbl');
      if (lbl) lbl.textContent = v + '%';
      if (soundVolTimer) clearTimeout(soundVolTimer);
      soundVolTimer = setTimeout(function () {
        savePatch({ soundVolume: v });
      }, 120);
    });
    soundVolSlider.addEventListener('change', function () {
      if (soundVolTimer) clearTimeout(soundVolTimer);
      const v = Number(soundVolSlider.value);
      savePatch({ soundVolume: v });
      if (window.OmniSound) {
        const sel = document.getElementById('set-sound-chat');
        const preset = sel && sel.value !== 'none' ? sel.value : 'mechanical';
        window.OmniSound.play(preset, v, 'chat', true);
      }
    });
  }

  const soundOutputSel = document.getElementById('set-sound-output');
  if (soundOutputSel) {
    soundOutputSel.addEventListener('change', function () {
      savePatch({ soundOutput: soundOutputSel.value });
    });
  }

  // Controlli Lettore Vocale TTS (v3.3)
  const ttsVoiceSel = document.getElementById('set-tts-voice');
  if (ttsVoiceSel) {
    ttsVoiceSel.addEventListener('change', function () {
      savePatch({ ttsVoice: ttsVoiceSel.value });
    });
  }

  let ttsRateTimer = null;
  const ttsRateSlider = document.getElementById('set-tts-rate');
  if (ttsRateSlider) {
    ttsRateSlider.addEventListener('input', function () {
      const rate = Number(ttsRateSlider.value) / 100;
      const lbl = document.getElementById('set-tts-rate-lbl');
      if (lbl) lbl.textContent = rate.toFixed(1) + 'x';
      if (ttsRateTimer) clearTimeout(ttsRateTimer);
      ttsRateTimer = setTimeout(function () {
        savePatch({ ttsRate: rate });
      }, 120);
    });
    ttsRateSlider.addEventListener('change', function () {
      if (ttsRateTimer) clearTimeout(ttsRateTimer);
      savePatch({ ttsRate: Number(ttsRateSlider.value) / 100 });
    });
  }

  let ttsVolTimer = null;
  const ttsVolSlider = document.getElementById('set-tts-vol');
  if (ttsVolSlider) {
    ttsVolSlider.addEventListener('input', function () {
      const v = Number(ttsVolSlider.value);
      const lbl = document.getElementById('set-tts-vol-lbl');
      if (lbl) lbl.textContent = v + '%';
      if (ttsVolTimer) clearTimeout(ttsVolTimer);
      ttsVolTimer = setTimeout(function () {
        savePatch({ ttsVolume: v });
      }, 120);
    });
    ttsVolSlider.addEventListener('change', function () {
      if (ttsVolTimer) clearTimeout(ttsVolTimer);
      savePatch({ ttsVolume: Number(ttsVolSlider.value) });
    });
  }

  const ttsOutputSel = document.getElementById('set-tts-output');
  if (ttsOutputSel) {
    ttsOutputSel.addEventListener('change', function () {
      savePatch({ ttsOutput: ttsOutputSel.value });
    });
  }

  const btnTtsTest = document.getElementById('btn-tts-test');
  if (btnTtsTest) {
    btnTtsTest.addEventListener('click', function () {
      if (!window.OmniTTS) return;
      const vSel = document.getElementById('set-tts-voice');
      const rSel = document.getElementById('set-tts-rate');
      const volSel = document.getElementById('set-tts-vol');
      window.OmniTTS.speak('Ciao! Il lettore vocale di OmniChat è attivo e funziona alla grande!', {
        interrupt: true,
        voice: vSel ? vSel.value : '',
        rate: rSel ? Number(rSel.value) / 100 : 1.0,
        volume: volSel ? Number(volSel.value) : 85
      });
    });
  }

  const btnTtsStop = document.getElementById('btn-tts-stop');
  if (btnTtsStop) {
    btnTtsStop.addEventListener('click', function () {
      if (window.OmniTTS) window.OmniTTS.stop();
    });
  }

  // Caricamento diretto file MP3 / WAV / OGG / M4A
  const soundFileInput = document.getElementById('input-sound-file');
  const uploadSoundChatBtn = document.getElementById('btn-upload-sound-chat');
  const uploadSoundFeedBtn = document.getElementById('btn-upload-sound-feed');

  if (uploadSoundChatBtn && soundFileInput) {
    uploadSoundChatBtn.addEventListener('click', function () {
      pendingSoundUploadTarget = 'chat';
      soundFileInput.value = '';
      soundFileInput.click();
    });
  }

  if (uploadSoundFeedBtn && soundFileInput) {
    uploadSoundFeedBtn.addEventListener('click', function () {
      pendingSoundUploadTarget = 'feed';
      soundFileInput.value = '';
      soundFileInput.click();
    });
  }

  if (soundFileInput) {
    soundFileInput.addEventListener('change', async function () {
      const file = soundFileInput.files && soundFileInput.files[0];
      if (!file) return;
      try {
        showToast('Caricamento ' + file.name + '...', 'ok');
        const buf = await file.arrayBuffer();
        const res = await fetch('/api/upload-sound?name=' + encodeURIComponent(file.name), {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: buf
        });
        const data = await res.json();
        if (data && data.ok && data.id) {
          loadCustomSounds(data.sounds);
          const patch = {};
          if (pendingSoundUploadTarget === 'feed') {
            patch.soundFeed = data.id;
          } else {
            patch.soundChat = data.id;
          }
          await savePatch(patch);
          showToast('✓ Suono caricato: ' + data.file, 'ok');
          if (window.OmniSound) {
            const volEl = document.getElementById('set-sound-vol');
            window.OmniSound.play(data.id, volEl ? Number(volEl.value) : 75, pendingSoundUploadTarget, true);
          }
        } else {
          showToast('⚠ ' + ((data && data.error) || 'Errore caricamento file audio'), 'err');
        }
      } catch (err) {
        showToast('⚠ Errore upload audio: ' + err.message, 'err');
      }
    });
  }

  const openSoundsFolderBtn = document.getElementById('btn-open-sounds-folder');
  if (openSoundsFolderBtn) {
    openSoundsFolderBtn.addEventListener('click', function () {
      fetch('/api/open-sounds-folder', { method: 'POST' }).catch(function () {});
    });
  }

  const reloadSoundsBtn = document.getElementById('btn-reload-sounds');
  if (reloadSoundsBtn) {
    reloadSoundsBtn.addEventListener('click', async function () {
      try {
        const res = await fetch('/api/sounds');
        const data = await res.json();
        if (data && Array.isArray(data.sounds)) {
          loadCustomSounds(data.sounds);
          showToast('✓ Suoni ricaricati (' + data.sounds.length + ')', 'ok');
        }
      } catch (_) {}
    });
  }

  const openObsFolderBtn = document.getElementById('btn-open-obs-folder');
  if (openObsFolderBtn) {
    openObsFolderBtn.addEventListener('click', function () {
      fetch('/api/open-obs-folder', { method: 'POST' }).catch(function () {});
    });
  }

  const saveBtn = document.getElementById('btn-save-connect');
  if (saveBtn) {
    saveBtn.addEventListener('click', async function () {
      const patch = {
        twitchChannel: document.getElementById('set-twitch').value.trim(),
        tiktokUsername: document.getElementById('set-tiktok').value.trim(),
        tiktokSignApiKey: document.getElementById('set-tiktok-sign-key').value.trim(),
        kickChannel: document.getElementById('set-kick').value.trim(),
        ytTarget: document.getElementById('set-yt-target').value.trim(),
        ytApiKey: document.getElementById('set-yt-key').value.trim(),
        seJwt: document.getElementById('set-se-jwt').value.trim(),
        twitchClientId: document.getElementById('set-twitch-client-id').value.trim(),
        twitchClientSecret: document.getElementById('set-twitch-client-secret').value.trim(),
        twitchOAuthToken: document.getElementById('set-twitch-oauth').value.trim(),
        ytClientId: document.getElementById('set-yt-client-id').value.trim(),
        ytClientSecret: document.getElementById('set-yt-client-secret').value.trim(),
        youtubeOAuthToken: document.getElementById('set-yt-oauth').value.trim(),
        kickClientId: document.getElementById('set-kick-client-id').value.trim(),
        kickClientSecret: document.getElementById('set-kick-client-secret').value.trim(),
        kickOAuthToken: document.getElementById('set-kick-oauth').value.trim(),
        showChatComposer: document.getElementById('set-composer').checked,
        uiStyle: document.getElementById('set-ui-style').value,
        fontSize: Number(document.getElementById('set-fontsize').value),
        density: document.getElementById('set-density').value,
        layoutDirection: document.getElementById('set-layout').value,
        animationStyle: document.getElementById('set-anim').value,
        showTimestamp: document.getElementById('set-timestamp').checked,
        showRoleBadges: document.getElementById('set-badges').checked,
        hideCommands: document.getElementById('set-hidecmd').checked,
        feedTiktokLikes: document.getElementById('set-ttlikes').checked,
        overlayDotOnly: document.getElementById('set-overlay-dots').checked,
        showViewerBar: document.getElementById('set-show-viewers').checked,
        showViewersInOverlay: document.getElementById('set-overlay-viewers').checked,
        showViewerBreakdown: document.getElementById('set-viewer-breakdown').checked,
        ignoredUsers: document.getElementById('set-ignored').value.trim(),
        soundChat: document.getElementById('set-sound-chat').value,
        soundFeed: document.getElementById('set-sound-feed').value,
        soundVolume: Number(document.getElementById('set-sound-vol').value),
        soundOutput: document.getElementById('set-sound-output').value
      };
      await savePatch(patch);
      closeAllDrawers();
    });
  }

  const testBtn = document.getElementById('btn-test-burst');
  if (testBtn) {
    testBtn.addEventListener('click', function () {
      fetch('/api/test-burst', { method: 'POST' }).catch(function () {});
    });
  }

  const openThemesBtn = document.getElementById('btn-open-themes');
  if (openThemesBtn) {
    openThemesBtn.addEventListener('click', function () {
      fetch('/api/open-themes-folder', { method: 'POST' }).catch(function () {});
    });
  }

  const createThemeBtn = document.getElementById('btn-create-theme');
  if (createThemeBtn) {
    createThemeBtn.addEventListener('click', function () {
      resetThemeStudioForm();
      closeAllDrawers();
      if (themeStudio) themeStudio.classList.add('open');
      if (btnThemes) btnThemes.classList.add('active');
    });
  }

  const reloadThemesBtn = document.getElementById('btn-reload-themes');
  if (reloadThemesBtn) {
    reloadThemesBtn.addEventListener('click', reloadThemesFromDisk);
  }

  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const target = document.getElementById(btn.getAttribute('data-copy'));
      if (!target) return;
      const text = target.textContent.trim();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          const prev = btn.textContent;
          btn.textContent = 'Copiato!';
          setTimeout(function () {
            btn.textContent = prev;
          }, 1500);
        });
      }
    });
  });

  /* ------------------------------------------------------------------------
     SCRITTURA MULTICHAT, MODERAZIONE RAPIDA & TOAST FEEDBACK (v2.0)
     ------------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(text, kind) {
    const el = document.getElementById('omni-toast');
    if (!el) return;
    el.textContent = text;
    el.className = 'omni-toast visible ' + (kind || '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('visible');
    }, 3600);
  }

  async function sendComposerMessage() {
    const input = document.getElementById('omni-send-input');
    const targetSel = document.getElementById('omni-send-target');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    const target = targetSel ? targetSel.value : 'all';

    try {
      const res = await fetch('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text, target: target })
      });
      const data = await res.json();
      if (data && data.ok) {
        input.value = '';
        const list = Array.isArray(data.sent) ? data.sent.map(function (p) { return p.toUpperCase(); }).join(', ') : '';
        if (data.errors && data.errors.length > 0) {
          showToast('✓ Inviato su ' + list + ' | Avviso: ' + data.errors.join('; '), 'ok');
        } else {
          showToast('✓ Inviato su ' + list, 'ok');
        }
      } else {
        const msg = (data && data.errors && data.errors.join(' | ')) || (data && data.error) || 'Invio non riuscito';
        showToast('⚠ ' + msg, 'err');
      }
    } catch (_) {
      showToast('⚠ Errore di connessione al backend OmniChat', 'err');
    }
  }

  const sendTargetSel = document.getElementById('omni-send-target');
  if (sendTargetSel) {
    sendTargetSel.addEventListener('change', function () {
      savePatch({ sendTarget: sendTargetSel.value });
    });
  }

  const sendBtn = document.getElementById('omni-send-btn');
  if (sendBtn) {
    sendBtn.addEventListener('click', sendComposerMessage);
  }

  const sendInput = document.getElementById('omni-send-input');
  if (sendInput) {
    sendInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendComposerMessage();
      }
    });
  }

  const openTikTokBtn = document.getElementById('omni-open-tiktok');
  if (openTikTokBtn) {
    openTikTokBtn.addEventListener('click', function () {
      fetch('/api/open-tiktok-live', { method: 'POST' }).catch(function () {});
    });
  }

  const twitchOauthConnectBtn = document.getElementById('btn-twitch-oauth-connect');
  if (twitchOauthConnectBtn) {
    twitchOauthConnectBtn.addEventListener('click', async function () {
      const clientId = document.getElementById('set-twitch-client-id').value.trim();
      const clientSecret = document.getElementById('set-twitch-client-secret').value.trim();
      if (!clientId || !clientSecret) {
        showToast('⚠ Inserisci prima Client ID e Client Secret da dev.twitch.tv!', 'err');
        return;
      }
      try {
        const res = await fetch('/api/auth/twitch/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ twitchClientId: clientId, twitchClientSecret: clientSecret })
        });
        const data = await res.json();
        if (data && data.ok) {
          showToast('✓ Pagina Twitch aperta nel browser: clicca Autorizza per attivare Auto-Refresh!', 'ok');
        } else {
          showToast('⚠ ' + ((data && data.error) || 'Errore avvio OAuth Twitch'), 'err');
        }
      } catch (_) {
        showToast('⚠ Errore comunicazione con backend OmniChat', 'err');
      }
    });
  }

  const ytOauthConnectBtn = document.getElementById('btn-yt-oauth-connect');
  if (ytOauthConnectBtn) {
    ytOauthConnectBtn.addEventListener('click', async function () {
      const clientId = document.getElementById('set-yt-client-id').value.trim();
      const clientSecret = document.getElementById('set-yt-client-secret').value.trim();
      if (!clientId || !clientSecret) {
        showToast('⚠ Inserisci prima Client ID e Client Secret di Google Cloud!', 'err');
        return;
      }
      try {
        const res = await fetch('/api/auth/youtube/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ytClientId: clientId, ytClientSecret: clientSecret })
        });
        const data = await res.json();
        if (data && data.ok) {
          showToast('✓ Pagina Google aperta nel browser: clicca Consenti per attivare Auto-Refresh!', 'ok');
        } else {
          showToast('⚠ ' + ((data && data.error) || 'Errore avvio OAuth Google'), 'err');
        }
      } catch (_) {
        showToast('⚠ Errore comunicazione con backend OmniChat', 'err');
      }
    });
  }

  const kickOauthConnectBtn = document.getElementById('btn-kick-oauth-connect');
  if (kickOauthConnectBtn) {
    kickOauthConnectBtn.addEventListener('click', async function () {
      const clientId = document.getElementById('set-kick-client-id').value.trim();
      const clientSecret = document.getElementById('set-kick-client-secret').value.trim();
      if (!clientId || !clientSecret) {
        showToast('⚠ Inserisci prima Client ID e Client Secret da kick.com/settings/developer!', 'err');
        return;
      }
      try {
        const res = await fetch('/api/auth/kick/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kickClientId: clientId, kickClientSecret: clientSecret })
        });
        const data = await res.json();
        if (data && data.ok) {
          showToast('✓ Pagina Kick aperta nel browser: clicca Autorizza per attivare Auto-Refresh!', 'ok');
        } else {
          showToast('⚠ ' + ((data && data.error) || 'Errore avvio OAuth Kick'), 'err');
        }
      } catch (_) {
        showToast('⚠ Errore comunicazione con backend OmniChat', 'err');
      }
    });
  }

  // Event delegation per i pulsanti di moderazione (🗑 / ⏱ / 🚫) sui messaggi
  const streamEl = document.getElementById('omni-stream');
  if (streamEl) {
    streamEl.addEventListener('click', async function (e) {
      const btn = e.target && e.target.closest ? e.target.closest('[data-mod-action]') : null;
      if (!btn) return;
      const card = btn.closest('.omni-item.is-chat');
      if (!card) return;

      const action = btn.getAttribute('data-mod-action');
      const platform = card.getAttribute('data-platform') || '';
      const msgId = card.getAttribute('data-msg-id') || '';
      const userId = card.getAttribute('data-user-id') || '';
      const username = card.getAttribute('data-username') || '';

      // Doppia conferma di sicurezza sul Ban permanente per evitare click accidentali
      if (action === 'ban' && btn.dataset.armed !== '1') {
        btn.dataset.armed = '1';
        btn.classList.add('confirming');
        btn.textContent = 'Ban?';
        setTimeout(function () {
          if (btn.dataset.armed === '1') {
            btn.dataset.armed = '';
            btn.classList.remove('confirming');
            btn.textContent = '🚫';
          }
        }, 3200);
        return;
      }

      if (action === 'ban') {
        btn.dataset.armed = '';
        btn.classList.remove('confirming');
        btn.textContent = '🚫';
      }

      // Se il messaggio non ha msgId (es. messaggio finto di Test Chat + Feed), rimuovilo comunque localmente
      if (action === 'delete' && !msgId) {
        if (card.parentNode) card.parentNode.removeChild(card);
        showToast('✓ Messaggio locale rimosso (nessun ID piattaforma)', 'ok');
        return;
      }

      try {
        const res = await fetch('/api/chat/moderate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platform: platform,
            action: action,
            msgId: msgId,
            userId: userId,
            username: username,
            duration: 600
          })
        });
        const data = await res.json();
        if (data && data.ok) {
          const labels = { delete: 'Messaggio eliminato', timeout: 'Timeout 10m applicato', ban: 'Utente bannato' };
          showToast('✓ ' + (labels[action] || 'Fatto') + ' (' + platform.toUpperCase() + ')', 'ok');
        } else {
          showToast('⚠ ' + ((data && data.error) || 'Azione moderazione non riuscita'), 'err');
        }
      } catch (_) {
        showToast('⚠ Errore durante la moderazione', 'err');
      }
    });
  }

  applyAppConfig({});
  connectHub();
})();
