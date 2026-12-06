/* ==========================================================================
   StreamElements Multi-Platform Chat & Feed Widget (JS)
   Piattaforme: Twitch, Kick, YouTube, TikTok (+ Bridge WebSocket opzionali)
   Incolla questo file nella scheda "JS" del Custom Widget su StreamElements.
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     REGISTRO TEMI (10 stili inclusi + Custom, facilmente espandibile)
     ------------------------------------------------------------------------ */
  const THEME_REGISTRY = {
    'neon-cyber': { name: '01 - Neon Cyber', description: 'Sci-Fi dark con bagliore neon ciano/magenta' },
    'glass-aurora': { name: '02 - Glass Aurora', description: 'Vetro smerigliato traslucido moderno' },
    'minimal-clean': { name: '03 - Minimal Clean', description: 'Broadcast pulito con barra colore piattaforma' },
    'retro-arcade': { name: '04 - Retro Arcade', description: '8-Bit pixel con scanline CRT' },
    'cozy-pastel': { name: '05 - Cozy Pastel', description: 'Bolle morbide color pastello stile lo-fi' },
    'esports-hud': { name: '06 - Esports HUD', description: 'Angoli smussati stile torneo competitivo' },
    'manga-comic': { name: '07 - Manga Pop', description: 'Fumetto ad alto contrasto con ombre nette' },
    'luxury-gold': { name: '08 - Luxury Noir & Gold', description: 'Nero velluto con accenti oro e serif' },
    'terminal-hacker': { name: '09 - Terminal Matrix', description: 'Stile console CLI monospace verde fosforo' },
    'liquid-gradient': { name: '10 - Liquid Sunset', description: 'Gradiente animato vibrante stile creator' },
    custom: { name: 'Custom', description: 'Personalizzato direttamente dai Fields' }
  };

  /* ------------------------------------------------------------------------
     ICONE SVG PIATTAFORME
     ------------------------------------------------------------------------ */
  const PLATFORM_ICONS = {
    twitch:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.265 3 3 6.236v13.223h4.502V22l2.531-2.541h3.938L21 12.422V3H4.265zm15.051 8.578-3.094 3.094h-4.781l-2.813 2.813v-2.813H5.531V4.688h13.785v6.89zM15.656 7.5h1.688v4.781h-1.688V7.5zm-4.5 0h1.688v4.781h-1.688V7.5z"/></svg>',
    kick:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 3h5.5v6.2L14.8 3H20l-6.6 8.2L20.5 21h-5.8l-5.2-7.1V21H4V3z"/></svg>',
    youtube:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M23.5 6.2a3.01 3.01 0 0 0-2.12-2.13C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.38.57A3.01 3.01 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3.01 3.01 0 0 0 2.12 2.13c1.88.57 9.38.57 9.38.57s7.5 0 9.38-.57a3.01 3.01 0 0 0 2.12-2.13c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>',
    tiktok:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 1 1-2.88-2.89c.34 0 .66.06.96.16V9.4a6.34 6.34 0 0 0-.96-.08A6.33 6.33 0 1 0 15.82 15.65V8.69a8.18 8.18 0 0 0 4.77 1.52V6.79c-.34 0-.68-.03-1-.1z"/></svg>',
    generic:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>'
  };

  const FEED_META = {
    follow: { icon: '♥', label: 'Nuovo Follower' },
    sub: { icon: '★', label: 'Abbonamento' },
    tip: { icon: '€', label: 'Donazione' },
    cheer: { icon: '◆', label: 'Cheer / Bits' },
    superchat: { icon: '⚡', label: 'SuperChat' },
    raid: { icon: '⚔', label: 'Raid' },
    gift: { icon: '🎁', label: 'Regalo' },
    like: { icon: '✦', label: 'Supporto' }
  };

  /* ------------------------------------------------------------------------
     STATO CONFIGURAZIONE & DOM
     ------------------------------------------------------------------------ */
  const state = {
    config: {
      theme: 'neon-cyber',
      dockMode: true,
      showDockControls: true,
      animationStyle: 'slide',
      layoutDirection: 'bottom-up',
      alignMessages: 'left',
      density: 'normal',
      fontSize: 14,
      maxMessages: 60,
      hideAfterSeconds: 0,
      showPlatformBadge: true,
      showRoleBadges: true,
      showTimestamp: false,
      usePlatformUserColor: true,
      hideCommands: true,
      ignoredUsers: 'streamelements, nightbot, moobot, fossabot, streamlabs',
      enableTwitch: true,
      enableKick: true,
      enableYoutube: true,
      enableTiktok: true,
      enableChatMessages: true,
      enableFeedEvents: true,
      feedFollow: true,
      feedSub: true,
      feedTip: true,
      feedRaid: true,
      feedTiktokLikes: false,
      tiktokBridgeUrl: '',
      kickChatroomId: '',
      kickPusherKey: '32cbd69e4b950bf97679',
      customBridgeUrl: '',
      showBridgeStatus: false,
      customBg: 'rgba(18, 22, 36, 0.88)',
      customBorder: '#38bdf8',
      customText: '#f8fafc',
      customFeedBg: 'rgba(56, 189, 248, 0.22)',
      customRadius: 12,
      customCssOverride: '',
      demoMode: false
    },
    defaultPlatform: 'twitch',
    ignoredSet: new Set(),
    sockets: {},
    bridgeStatus: {},
    demoTimer: null,
    styleTag: null
  };

  const dom = {
    root: null,
    stream: null,
    statusBar: null
  };

  /* ------------------------------------------------------------------------
     UTILITY SICUREZZA & FORMATTAZIONE
     ------------------------------------------------------------------------ */
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTime(date) {
    const d = date instanceof Date ? date : new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return hh + ':' + mm;
  }

  function normalizePlatform(raw) {
    if (!raw) return state.defaultPlatform || 'twitch';
    const val = String(raw).toLowerCase();
    if (val.includes('twitch')) return 'twitch';
    if (val.includes('kick')) return 'kick';
    if (val.includes('youtube') || val === 'yt') return 'youtube';
    if (val.includes('tiktok') || val === 'tt') return 'tiktok';
    return 'generic';
  }

  function isPlatformEnabled(platform) {
    if (platform === 'twitch') return Boolean(state.config.enableTwitch);
    if (platform === 'kick') return Boolean(state.config.enableKick);
    if (platform === 'youtube') return Boolean(state.config.enableYoutube);
    if (platform === 'tiktok') return Boolean(state.config.enableTiktok);
    return true;
  }

  function deterministicColor(name) {
    const palette = [
      '#38bdf8',
      '#a78bfa',
      '#f472b6',
      '#34d399',
      '#fbbf24',
      '#fb7185',
      '#60a5fa',
      '#4ade80',
      '#c084fc',
      '#f97316'
    ];
    let hash = 0;
    const str = String(name || 'user');
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return palette[Math.abs(hash) % palette.length];
  }

  function parseKickEmotes(text) {
    // Kick invia emote nel formato [emote:12345:KEKW]
    const escaped = escapeHtml(text);
    return escaped.replace(/\[emote:(\d+):([^\]]+)\]/g, function (_, id, name) {
      const safeName = escapeHtml(name);
      return (
        '<img class="omni-emote" src="https://files.kick.com/emotes/' +
        encodeURIComponent(id) +
        '/fullsize" alt="' +
        safeName +
        '" title="' +
        safeName +
        '" />'
      );
    });
  }

  function formatMessageWithEmotes(text, emotes, platform) {
    const rawText = String(text == null ? '' : text);
    if (platform === 'kick' && rawText.includes('[emote:')) {
      return parseKickEmotes(rawText);
    }

    if (!Array.isArray(emotes) || emotes.length === 0) {
      return escapeHtml(rawText);
    }

    // Ordina le emote per indice iniziale (evita sovrapposizioni)
    const sorted = emotes
      .filter(function (e) {
        return typeof e.start === 'number' && typeof e.end === 'number' && e.urls;
      })
      .sort(function (a, b) {
        return a.start - b.start;
      });

    if (sorted.length === 0) {
      return escapeHtml(rawText);
    }

    let html = '';
    let cursor = 0;
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i];
      if (e.start < cursor) continue;
      if (e.start > cursor) {
        html += escapeHtml(rawText.slice(cursor, e.start));
      }
      const url = e.urls['4'] || e.urls['2'] || e.urls['1'] || '';
      const alt = escapeHtml(e.name || rawText.slice(e.start, e.end + 1));
      if (url) {
        html += '<img class="omni-emote" src="' + escapeHtml(url) + '" alt="' + alt + '" />';
      } else {
        html += alt;
      }
      cursor = e.end + 1;
    }

    if (cursor < rawText.length) {
      html += escapeHtml(rawText.slice(cursor));
    }
    return html;
  }

  /* ------------------------------------------------------------------------
     APPLICAZIONE CONFIGURAZIONE & STILI
     ------------------------------------------------------------------------ */
  function ensureDom() {
    if (!dom.root) {
      dom.root = document.getElementById('omni-root');
      dom.stream = document.getElementById('omni-stream');
      dom.statusBar = document.getElementById('omni-status-bar');
      dom.dockBar = document.getElementById('omni-dock-bar');
      dom.dockThemeSelect = document.getElementById('omni-dock-theme');
      dom.dockClearBtn = document.getElementById('omni-dock-clear');
      bindDockControls();

      // Mantiene sempre visibile l'ultimo messaggio quando il pannello cambia altezza (es. riconnessioni, drawer, font)
      if (dom.stream && typeof ResizeObserver === 'function') {
        let stickyBottom = true;
        dom.stream.addEventListener(
          'scroll',
          function () {
            const distFromBottom =
              dom.stream.scrollHeight - dom.stream.scrollTop - dom.stream.clientHeight;
            stickyBottom = distFromBottom < 80;
          },
          { passive: true }
        );
        const ro = new ResizeObserver(function () {
          if (state.config.dockMode && state.config.layoutDirection !== 'top-down' && stickyBottom) {
            dom.stream.scrollTop = dom.stream.scrollHeight;
          }
        });
        ro.observe(dom.stream);
      }
    }
  }

  function populateDockThemes() {
    if (!dom.dockThemeSelect) return;
    const current = state.config.theme || 'neon-cyber';
    dom.dockThemeSelect.innerHTML = Object.keys(THEME_REGISTRY)
      .map(function (id) {
        return (
          '<option value="' +
          escapeHtml(id) +
          '"' +
          (id === current ? ' selected' : '') +
          '>' +
          escapeHtml(THEME_REGISTRY[id].name || id) +
          '</option>'
        );
      })
      .join('');
  }

  function syncDockToolbar() {
    if (!dom.dockBar) return;
    populateDockThemes();
    dom.dockBar.querySelectorAll('[data-dock-toggle]').forEach(function (btn) {
      const key = btn.getAttribute('data-dock-toggle');
      btn.classList.toggle('active', Boolean(state.config[key]));
    });
  }

  function bindDockControls() {
    if (!dom.dockBar || dom.dockBar.dataset.bound === '1') return;
    dom.dockBar.dataset.bound = '1';

    if (dom.dockThemeSelect) {
      dom.dockThemeSelect.addEventListener('change', function () {
        const chosen = dom.dockThemeSelect.value;
        applyConfig({ theme: chosen });
        try {
          localStorage.setItem('omni_dock_theme', chosen);
        } catch (_) {}
      });
    }

    dom.dockBar.querySelectorAll('[data-dock-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const key = btn.getAttribute('data-dock-toggle');
        const nextVal = !Boolean(state.config[key]);
        const patch = {};
        patch[key] = nextVal;
        applyConfig(patch);
      });
    });

    if (dom.dockClearBtn) {
      dom.dockClearBtn.addEventListener('click', function () {
        clearStream();
      });
    }
  }

  function applyConfig(partial) {
    ensureDom();
    if (!dom.root) return;

    if (partial && typeof partial === 'object') {
      Object.assign(state.config, partial);
    }

    const cfg = state.config;
    dom.root.setAttribute('data-theme', cfg.theme || 'neon-cyber');
    dom.root.setAttribute('data-layout', cfg.layoutDirection || 'bottom-up');
    dom.root.setAttribute('data-align', cfg.alignMessages || 'left');
    dom.root.setAttribute('data-density', cfg.density || 'normal');
    dom.root.setAttribute('data-anim', cfg.animationStyle || 'slide');
    dom.root.setAttribute('data-dock', cfg.dockMode ? 'true' : 'false');
    dom.root.setAttribute('data-dock-controls', cfg.showDockControls ? 'true' : 'false');
    dom.root.setAttribute('data-show-timestamp', cfg.showTimestamp ? 'true' : 'false');
    dom.root.setAttribute('data-show-badges', cfg.showRoleBadges !== false ? 'true' : 'false');
    dom.root.setAttribute('data-hide-twitch', cfg.enableTwitch === false ? 'true' : 'false');
    dom.root.setAttribute('data-hide-kick', cfg.enableKick === false ? 'true' : 'false');
    dom.root.setAttribute('data-hide-youtube', cfg.enableYoutube === false ? 'true' : 'false');
    dom.root.setAttribute('data-hide-tiktok', cfg.enableTiktok === false ? 'true' : 'false');
    dom.root.setAttribute('data-hide-feed', cfg.enableFeedEvents === false ? 'true' : 'false');

    if (cfg.dockMode) {
      document.documentElement.style.background = '#131620';
      document.body.style.background = '#131620';
    } else {
      document.documentElement.style.background = 'transparent';
      document.body.style.background = 'transparent';
    }

    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--font-size', (Number(cfg.fontSize) || 15) + 'px');
    rootStyle.setProperty('--custom-bg', cfg.customBg || 'rgba(18, 22, 36, 0.88)');
    rootStyle.setProperty('--custom-border', cfg.customBorder || '#38bdf8');
    rootStyle.setProperty('--custom-text', cfg.customText || '#f8fafc');
    rootStyle.setProperty('--custom-feed-bg', cfg.customFeedBg || 'rgba(56, 189, 248, 0.22)');
    rootStyle.setProperty('--custom-radius', (Number(cfg.customRadius) || 12) + 'px');

    // Lista bot / utenti ignorati
    state.ignoredSet = new Set(
      String(cfg.ignoredUsers || '')
        .split(',')
        .map(function (u) {
          return u.trim().replace(/^@/, '').toLowerCase();
        })
        .filter(Boolean)
    );

    // CSS Extra opzionale
    if (cfg.customCssOverride) {
      if (!state.styleTag) {
        state.styleTag = document.createElement('style');
        state.styleTag.id = 'omni-custom-override';
        document.head.appendChild(state.styleTag);
      }
      state.styleTag.textContent = cfg.customCssOverride;
    } else if (state.styleTag) {
      state.styleTag.textContent = '';
    }

    // Status bar
    if (dom.statusBar) {
      dom.statusBar.classList.toggle('visible', Boolean(cfg.showBridgeStatus));
      renderBridgeStatus();
    }

    syncDockToolbar();

    // Demo mode
    if (cfg.demoMode) {
      startDemoLoop();
    } else {
      stopDemoLoop();
    }
  }

  /* ------------------------------------------------------------------------
     RENDERING ELEMENTI CHAT E FEED
     ------------------------------------------------------------------------ */
  function appendItem(node) {
    ensureDom();
    if (!dom.stream) return;

    const isTopDown = state.config.layoutDirection === 'top-down';
    const wasNearBottom =
      dom.stream.scrollHeight - dom.stream.scrollTop - dom.stream.clientHeight < 64;

    if (isTopDown && dom.stream.firstChild) {
      dom.stream.insertBefore(node, dom.stream.firstChild);
    } else {
      dom.stream.appendChild(node);
    }

    // Limite massimo elementi nel DOM
    const maxItems = Math.max(1, Number(state.config.maxMessages) || 60);
    while (dom.stream.children.length > maxItems) {
      if (isTopDown) {
        dom.stream.removeChild(dom.stream.lastElementChild);
      } else {
        dom.stream.removeChild(dom.stream.firstElementChild);
      }
    }

    if (state.config.dockMode) {
      if (isTopDown) {
        dom.stream.scrollTop = 0;
      } else if (wasNearBottom) {
        dom.stream.scrollTop = dom.stream.scrollHeight;
      }
    }

    // Auto-rimozione dopo N secondi
    const ttl = Number(state.config.hideAfterSeconds) || 0;
    if (ttl > 0) {
      setTimeout(function () {
        if (!node.parentNode) return;
        node.classList.add('leaving');
        setTimeout(function () {
          if (node.parentNode) node.parentNode.removeChild(node);
        }, 360);
      }, ttl * 1000);
    }
  }

  function renderChatMessage(payload) {
    if (!state.config.enableChatMessages) return;

    const platform = normalizePlatform(payload.platform);
    if (!isPlatformEnabled(platform)) return;

    const username = String(payload.displayName || payload.username || 'Viewer').trim();
    const login = String(payload.username || username).replace(/^@/, '').toLowerCase();
    const displayClean = username.replace(/^@/, '').toLowerCase();
    const rawText = String(payload.text || '').trim();

    if (!rawText) return;
    if (state.ignoredSet.has(login) || state.ignoredSet.has(displayClean)) return;
    if (state.config.hideCommands && rawText.startsWith('!')) return;

    const item = document.createElement('div');
    item.className = 'omni-item is-chat';
    item.setAttribute('data-platform', platform);
    item.setAttribute('data-username', login);
    if (payload.msgId) item.setAttribute('data-msg-id', String(payload.msgId));
    if (payload.userId) item.setAttribute('data-user-id', String(payload.userId));

    const headerParts = [];

    if (state.config.showPlatformBadge) {
      headerParts.push(
        '<span class="omni-platform" title="' +
          escapeHtml(platform.toUpperCase()) +
          '">' +
          (PLATFORM_ICONS[platform] || PLATFORM_ICONS.generic) +
          '</span>'
      );
      if (payload.sourceChannelAvatar) {
        const srcTitle = payload.sourceChannelName ? 'Chat condivisa da: ' + payload.sourceChannelName : 'Chat condivisa';
        headerParts.push(
          '<img class="omni-source-channel" src="' +
            escapeHtml(payload.sourceChannelAvatar) +
            '" alt="' +
            escapeHtml(payload.sourceChannelName || '') +
            '" title="' +
            escapeHtml(srcTitle) +
            '" />'
        );
      } else if (payload.sourceChannelName) {
        headerParts.push(
          '<span class="omni-source-pill" title="Chat condivisa da: ' +
            escapeHtml(payload.sourceChannelName) +
            '">' +
            escapeHtml(payload.sourceChannelName) +
            '</span>'
        );
      }
    }

    const badgeHtml = buildBadgesHtml(payload);
    if (badgeHtml) {
      headerParts.push('<span class="omni-badges">' + badgeHtml + '</span>');
    }

    const colorStyle =
      state.config.usePlatformUserColor && (payload.color || deterministicColor(username))
        ? ' style="--user-color:' + escapeHtml(payload.color || deterministicColor(username)) + '"'
        : '';

    headerParts.push('<span class="omni-username"' + colorStyle + '>' + escapeHtml(username) + '</span>');
    headerParts.push('<span class="omni-timestamp">' + formatTime(payload.timestamp) + '</span>');

    const messageHtml = formatMessageWithEmotes(rawText, payload.emotes, platform);
    const actionClass = payload.isAction ? ' is-action' : '';

    // Pulsanti rapidi di moderazione al passaggio del mouse (solo in modalità App/Pannello OBS, non in overlay)
    let modBarHtml = '';
    if (state.config.dockMode && (platform === 'twitch' || platform === 'youtube' || platform === 'kick')) {
      const delBtn =
        platform !== 'kick'
          ? '<button type="button" class="omni-mod-btn" data-mod-action="delete" title="Elimina messaggio">🗑</button>'
          : '';
      modBarHtml =
        '<div class="omni-mod-actions" aria-label="Moderazione">' +
        delBtn +
        '<button type="button" class="omni-mod-btn" data-mod-action="timeout" title="Timeout 10 minuti">⏱</button>' +
        '<button type="button" class="omni-mod-btn mod-ban" data-mod-action="ban" title="Ban permanente (doppio click)">🚫</button>' +
        '</div>';
    }

    item.innerHTML =
      modBarHtml +
      '<div class="omni-header">' +
      headerParts.join('') +
      '</div>' +
      '<div class="omni-message' +
      actionClass +
      '">' +
      messageHtml +
      '</div>';

    appendItem(item);
    return true;
  }

  function buildBadgesHtml(payload) {
    const out = [];
    if (Array.isArray(payload.badges) && payload.badges.length > 0) {
      payload.badges.forEach(function (b) {
        if (b && b.url) {
          out.push(
            '<img class="omni-badge-img" src="' +
              escapeHtml(b.url) +
              '" alt="' +
              escapeHtml(b.type || 'badge') +
              '" />'
          );
        } else if (b && b.label) {
          out.push(
            '<span class="omni-role-pill role-' +
              escapeHtml(b.role || 'sub') +
              '">' +
              escapeHtml(b.label) +
              '</span>'
          );
        }
      });
    }

    if (out.length === 0 && Array.isArray(payload.roles)) {
      payload.roles.forEach(function (role) {
        const r = String(role).toLowerCase();
        if (r === 'broadcaster' || r === 'owner' || r === 'host') {
          out.push('<span class="omni-role-pill role-broadcaster">HOST</span>');
        } else if (r === 'moderator' || r === 'mod') {
          out.push('<span class="omni-role-pill role-mod">MOD</span>');
        } else if (r === 'vip') {
          out.push('<span class="omni-role-pill role-vip">VIP</span>');
        } else if (r === 'subscriber' || r === 'sub' || r === 'member') {
          out.push('<span class="omni-role-pill role-sub">SUB</span>');
        }
      });
    }
    return out.join('');
  }

  function renderFeedEvent(payload) {
    if (!state.config.enableFeedEvents) return;

    const platform = normalizePlatform(payload.platform);
    if (!isPlatformEnabled(platform)) return;

    const type = payload.feedType || 'follow';
    if (type === 'follow' && !state.config.feedFollow) return;
    if (type === 'sub' && !state.config.feedSub) return;
    if ((type === 'tip' || type === 'cheer' || type === 'superchat' || type === 'gift') && !state.config.feedTip)
      return;
    if (type === 'raid' && !state.config.feedRaid) return;
    if (type === 'like' && !state.config.feedTiktokLikes) return;

    const meta = FEED_META[type] || FEED_META.follow;
    const item = document.createElement('div');
    item.className = 'omni-item is-feed';
    item.setAttribute('data-platform', platform);
    item.setAttribute('data-feed-type', type);

    const platformChip = state.config.showPlatformBadge
      ? '<span class="omni-platform" title="' +
        escapeHtml(platform.toUpperCase()) +
        '">' +
        (PLATFORM_ICONS[platform] || PLATFORM_ICONS.generic) +
        '</span>'
      : '';

    const timeHtml = '<span class="omni-timestamp">' + formatTime(payload.timestamp) + '</span>';

    const amountHtml = payload.amountLabel
      ? ' <span class="omni-feed-amount">' + escapeHtml(payload.amountLabel) + '</span>'
      : '';

    const subtextHtml = payload.message
      ? '<div class="omni-feed-subtext">' + escapeHtml(payload.message) + '</div>'
      : '';

    item.innerHTML =
      '<div class="omni-feed-row">' +
      '<div class="omni-feed-icon" aria-hidden="true">' +
      escapeHtml(payload.icon || meta.icon) +
      '</div>' +
      '<div class="omni-feed-body">' +
      '<div class="omni-feed-top">' +
      platformChip +
      '<span class="omni-feed-tag">' +
      escapeHtml(payload.tag || meta.label) +
      '</span>' +
      timeHtml +
      '</div>' +
      '<div class="omni-feed-headline">' +
      escapeHtml(payload.username || 'Qualcuno') +
      ' ' +
      escapeHtml(payload.actionText || '') +
      amountHtml +
      '</div>' +
      subtextHtml +
      '</div>' +
      '</div>';

    appendItem(item);
    return true;
  }

  /* ------------------------------------------------------------------------
     MODERAZIONE (Cancella singolo messaggio / utente / clear chat)
     ------------------------------------------------------------------------ */
  function deleteMessageById(msgId) {
    ensureDom();
    if (!dom.stream || !msgId) return;
    const el = dom.stream.querySelector('[data-msg-id="' + CSS.escape(String(msgId)) + '"]');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function deleteMessagesByUser(userId) {
    ensureDom();
    if (!dom.stream || !userId) return;
    const nodes = dom.stream.querySelectorAll('[data-user-id="' + CSS.escape(String(userId)) + '"]');
    nodes.forEach(function (el) {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
  }

  function clearStream() {
    ensureDom();
    if (dom.stream) dom.stream.innerHTML = '';
  }

  /* ------------------------------------------------------------------------
     PARSER EVENTI STREAMELEMENTS NATIVI
     ------------------------------------------------------------------------ */
  function handleStreamElementsEvent(detail) {
    if (!detail) return;
    const listener = detail.listener || '';
    const event = detail.event || {};

    // Test button nell'editor di StreamElements ("Emulate")
    if (listener === 'event:test') {
      const innerListener = event.listener || '';
      if (innerListener === 'widget-button') return;
      handleStreamElementsEvent({ listener: innerListener, event: event.event || event });
      return;
    }

    if (listener === 'delete-message') {
      deleteMessageById(event.msgId);
      return;
    }
    if (listener === 'delete-messages') {
      deleteMessagesByUser(event.userId);
      return;
    }
    if (listener === 'clear-chat') {
      clearStream();
      return;
    }

    // Messaggio Chat nativo SE (Twitch / YouTube / Kick / Multi-chat SE)
    if (listener === 'message') {
      const data = event.data || {};
      const platform = normalizePlatform(
        data.platform || data.service || event.service || event.provider || state.defaultPlatform
      );

      const roles = [];
      if (data.tags) {
        if (data.tags.mod === '1') roles.push('mod');
        if (data.tags.vip === '1') roles.push('vip');
        if (data.tags.subscriber === '1') roles.push('sub');
        if (data.tags.badges && String(data.tags.badges).includes('broadcaster')) roles.push('broadcaster');
      }
      if (data.isOwner || data.isBroadcaster) roles.push('broadcaster');
      if (data.isModerator) roles.push('mod');
      if (data.isSponsor || data.isSubscriber) roles.push('sub');

      renderChatMessage({
        platform: platform,
        username: data.nick || data.username || data.displayName,
        displayName: data.displayName || data.nick || data.username,
        color: data.displayColor || data.color,
        text: data.text || event.renderedText || '',
        emotes: data.emotes || [],
        badges: data.badges || [],
        roles: roles,
        isAction: Boolean(data.isAction),
        msgId: data.msgId || data.id,
        userId: data.userId
      });
      return;
    }

    // Eventi Feed nativi SE
    const platform = normalizePlatform(event.provider || event.service || event.platform || state.defaultPlatform);
    const name = event.name || event.displayName || event.sender || 'Viewer';

    if (listener === 'follower-latest' || listener === 'follow') {
      renderFeedEvent({
        platform: platform,
        feedType: 'follow',
        username: name,
        actionText: 'ha iniziato a seguirti!'
      });
      return;
    }

    if (listener === 'subscriber-latest' || listener === 'sponsor-latest' || listener === 'member-latest') {
      const isGifted = Boolean(event.gifted || event.bulkGifted);
      const amount = event.amount || 1;
      const actionText = event.bulkGifted
        ? 'ha regalato ' + amount + ' abbonamenti!'
        : isGifted
          ? 'ha ricevuto un abbonamento regalato' + (event.sender ? ' da ' + event.sender : '') + '!'
          : amount > 1
            ? 'si è riabbonato per ' + amount + ' mesi!'
            : 'si è appena abbonato!';

      renderFeedEvent({
        platform: platform,
        feedType: 'sub',
        tag: platform === 'youtube' ? 'Nuovo Member' : isGifted ? 'Sub Regalo' : 'Abbonamento',
        username: event.bulkGifted ? event.sender || name : name,
        actionText: actionText,
        amountLabel: event.tier ? 'Tier ' + String(event.tier).replace('000', '') : '',
        message: event.message || ''
      });
      return;
    }

    if (listener === 'tip-latest') {
      const currency = event.currency || '€';
      renderFeedEvent({
        platform: platform,
        feedType: 'tip',
        username: name,
        actionText: 'ha inviato una donazione',
        amountLabel: (event.amount != null ? event.amount : '') + ' ' + currency,
        message: event.message || ''
      });
      return;
    }

    if (listener === 'cheer-latest') {
      renderFeedEvent({
        platform: platform,
        feedType: 'cheer',
        username: name,
        actionText: 'ha inviato',
        amountLabel: (event.amount || 100) + ' Bits',
        message: event.message || ''
      });
      return;
    }

    if (listener === 'superchat-latest') {
      renderFeedEvent({
        platform: 'youtube',
        feedType: 'superchat',
        username: name,
        actionText: 'ha inviato una SuperChat',
        amountLabel: event.amount ? event.amount + ' ' + (event.currency || '€') : '',
        message: event.message || ''
      });
      return;
    }

    if (listener === 'raid-latest' || listener === 'host-latest') {
      renderFeedEvent({
        platform: platform,
        feedType: 'raid',
        username: name,
        actionText: 'sta facendo un raid con',
        amountLabel: (event.amount || 1) + ' spettatori!'
      });
      return;
    }

    if (listener === 'gift-latest' || listener === 'tiktok-gift-latest') {
      renderFeedEvent({
        platform: platform,
        feedType: 'gift',
        username: name,
        actionText: 'ha inviato ' + (event.giftName || 'un regalo'),
        amountLabel: event.amount ? 'x' + event.amount : ''
      });
    }
  }

  /* ------------------------------------------------------------------------
     BRIDGE ESTERNI OPZIONALI (TikTok TikFinity, Kick Pusher, Custom JSON WS)
     ------------------------------------------------------------------------ */
  function setBridgeStatus(key, label, status) {
    state.bridgeStatus[key] = { label: label, status: status };
    renderBridgeStatus();
  }

  function renderBridgeStatus() {
    ensureDom();
    if (!dom.statusBar || !state.config.showBridgeStatus) return;
    const keys = Object.keys(state.bridgeStatus);
    if (keys.length === 0) {
      dom.statusBar.innerHTML =
        '<span class="omni-status-pill"><span class="omni-status-dot connected"></span>SE Native</span>';
      return;
    }
    dom.statusBar.innerHTML = keys
      .map(function (k) {
        const entry = state.bridgeStatus[k];
        return (
          '<span class="omni-status-pill"><span class="omni-status-dot ' +
          escapeHtml(entry.status) +
          '"></span>' +
          escapeHtml(entry.label) +
          '</span>'
        );
      })
      .join('');
  }

  function closeSocket(key) {
    if (state.sockets[key]) {
      try {
        state.sockets[key].manualClose = true;
        state.sockets[key].close();
      } catch (_) {}
      delete state.sockets[key];
    }
  }

  function connectManagedSocket(key, label, url, onOpen, onMessage) {
    closeSocket(key);
    if (!url) return;

    setBridgeStatus(key, label, 'connecting');
    try {
      const ws = new WebSocket(url);
      state.sockets[key] = ws;

      ws.onopen = function () {
        setBridgeStatus(key, label, 'connected');
        if (typeof onOpen === 'function') onOpen(ws);
      };

      ws.onmessage = function (evt) {
        try {
          onMessage(evt.data, ws);
        } catch (err) {
          console.warn('[OmniWidget] Errore parsing messaggio bridge ' + key + ':', err);
        }
      };

      ws.onerror = function () {
        setBridgeStatus(key, label, 'error');
      };

      ws.onclose = function () {
        if (ws.manualClose) return;
        setBridgeStatus(key, label, 'error');
        setTimeout(function () {
          if (state.sockets[key] === ws) {
            connectManagedSocket(key, label, url, onOpen, onMessage);
          }
        }, 6000);
      };
    } catch (err) {
      setBridgeStatus(key, label, 'error');
      console.warn('[OmniWidget] Impossibile aprire WebSocket ' + key + ':', err);
    }
  }

  function initBridges() {
    setBridgeStatus('se', 'StreamElements', 'connected');

    // 1. Bridge TikTok (TikFinity / TikTok-Live-Connector WebSocket)
    const ttUrl = String(state.config.tiktokBridgeUrl || '').trim();
    if (ttUrl && state.config.enableTiktok) {
      connectManagedSocket('tiktok', 'TikTok WS', ttUrl, null, function (raw) {
        const packet = JSON.parse(raw);
        const ev = packet.event || packet.type;
        const d = packet.data || packet;
        const user = d.nickname || d.uniqueId || d.username || 'TikTok User';

        if (ev === 'chat') {
          renderChatMessage({
            platform: 'tiktok',
            username: d.uniqueId || user,
            displayName: user,
            text: d.comment || d.message || '',
            roles: d.isModerator ? ['mod'] : d.isSubscriber ? ['sub'] : []
          });
        } else if (ev === 'gift') {
          // Evita spam durante le streak non completate se repeatEnd è false
          if (d.giftType === 1 && d.repeatEnd === false) return;
          const count = d.repeatCount || 1;
          renderFeedEvent({
            platform: 'tiktok',
            feedType: 'gift',
            tag: 'TikTok Gift',
            username: user,
            actionText: 'ha inviato ' + (d.giftName || 'un regalo'),
            amountLabel: 'x' + count + (d.diamondCount ? ' (' + d.diamondCount * count + ' 💎)' : '')
          });
        } else if (ev === 'follow') {
          renderFeedEvent({
            platform: 'tiktok',
            feedType: 'follow',
            username: user,
            actionText: 'ha iniziato a seguirti su TikTok!'
          });
        } else if (ev === 'subscribe') {
          renderFeedEvent({
            platform: 'tiktok',
            feedType: 'sub',
            tag: 'TikTok Sub',
            username: user,
            actionText: 'si è abbonato su TikTok!'
          });
        } else if (ev === 'like' || ev === 'share') {
          renderFeedEvent({
            platform: 'tiktok',
            feedType: 'like',
            tag: ev === 'share' ? 'Share TikTok' : 'Like TikTok',
            username: user,
            actionText: ev === 'share' ? 'ha condiviso la live!' : 'ha inviato ' + (d.likeCount || 1) + ' like!'
          });
        }
      });
    } else {
      closeSocket('tiktok');
      delete state.bridgeStatus.tiktok;
    }

    // 2. Bridge Kick diretto via Pusher WebSocket (opzionale tramite Chatroom ID)
    const kickId = String(state.config.kickChatroomId || '').trim();
    if (kickId && state.config.enableKick) {
      const key = encodeURIComponent(state.config.kickPusherKey || '32cbd69e4b950bf97679');
      const kickWsUrl = 'wss://ws-us2.pusher.com/app/' + key + '?protocol=7&client=js&version=8.4.0-rc2&flash=false';

      connectManagedSocket(
        'kick',
        'Kick Live',
        kickWsUrl,
        function (ws) {
          ws.send(
            JSON.stringify({
              event: 'pusher:subscribe',
              data: { auth: '', channel: 'chatrooms.' + kickId + '.v2' }
            })
          );
        },
        function (raw) {
          const msg = JSON.parse(raw);
          if (!msg.event || !msg.data) return;
          const payload = typeof msg.data === 'string' ? JSON.parse(msg.data) : msg.data;

          if (msg.event === 'App\\Events\\ChatMessageEvent') {
            const sender = payload.sender || {};
            const identity = sender.identity || {};
            const roles = [];
            if (Array.isArray(identity.badges)) {
              identity.badges.forEach(function (b) {
                if (b.type) roles.push(b.type);
              });
            }
            renderChatMessage({
              platform: 'kick',
              username: sender.slug || sender.username,
              displayName: sender.username,
              color: identity.color,
              text: payload.content || '',
              roles: roles,
              msgId: payload.id,
              userId: sender.id
            });
          } else if (msg.event === 'App\\Events\\SubscriptionEvent') {
            renderFeedEvent({
              platform: 'kick',
              feedType: 'sub',
              tag: 'Kick Sub',
              username: payload.username || 'Kick Viewer',
              actionText: 'si è abbonato su Kick!',
              amountLabel: payload.months ? payload.months + ' mesi' : ''
            });
          } else if (msg.event === 'App\\Events\\GiftedSubscriptionsEvent') {
            const count = Array.isArray(payload.gifted_usernames) ? payload.gifted_usernames.length : 1;
            renderFeedEvent({
              platform: 'kick',
              feedType: 'sub',
              tag: 'Kick Gifted',
              username: payload.gifter_username || 'Kick Viewer',
              actionText: 'ha regalato abbonamenti su Kick!',
              amountLabel: count + ' Sub'
            });
          }
        }
      );
    } else {
      closeSocket('kick');
      delete state.bridgeStatus.kick;
    }

    // 3. Bridge Custom Universale (Streamer.bot / Relay JSON personalizzato)
    const customUrl = String(state.config.customBridgeUrl || '').trim();
    if (customUrl) {
      connectManagedSocket('custom', 'Custom WS', customUrl, null, function (raw) {
        const packet = JSON.parse(raw);
        if (packet.kind === 'feed') {
          renderFeedEvent(packet);
        } else {
          renderChatMessage(packet);
        }
      });
    } else {
      closeSocket('custom');
      delete state.bridgeStatus.custom;
    }

    renderBridgeStatus();
  }

  /* ------------------------------------------------------------------------
     MODALITÀ DEMO INTEGRATA (Utile in StreamElements mentre sei offline)
     ------------------------------------------------------------------------ */
  const DEMO_EVENTS = [
    {
      kind: 'chat',
      platform: 'twitch',
      displayName: 'KuroStream',
      color: '#a855f7',
      roles: ['mod'],
      text: 'Benvenuti in live ragazzi! Oggi testiamo il nuovo widget multi-piattaforma 🔥'
    },
    {
      kind: 'feed',
      platform: 'kick',
      feedType: 'follow',
      username: 'VerdeKick99',
      actionText: 'ha iniziato a seguirti su Kick!'
    },
    {
      kind: 'chat',
      platform: 'youtube',
      displayName: 'GiuliaPlays',
      color: '#ff4d6d',
      roles: ['sub'],
      text: 'Qualità audio e overlay pazzeschi oggi, si vede benissimo anche da mobile!'
    },
    {
      kind: 'feed',
      platform: 'tiktok',
      feedType: 'gift',
      tag: 'TikTok Gift',
      username: 'matte_tok',
      actionText: 'ha inviato Galassia',
      amountLabel: 'x1 (1000 💎)'
    },
    {
      kind: 'chat',
      platform: 'kick',
      displayName: 'DrakoGG',
      color: '#53fc18',
      roles: ['vip'],
      text: 'Arrivato da Kick! La chat unificata è super leggibile 👀'
    },
    {
      kind: 'feed',
      platform: 'twitch',
      feedType: 'sub',
      tag: 'Sub Tier 1',
      username: 'AlexNitro',
      actionText: 'si è riabbonato per 6 mesi!',
      message: 'Sempre presente alle live serali!'
    },
    {
      kind: 'chat',
      platform: 'tiktok',
      displayName: 'SofiaLive',
      color: '#25f4ee',
      text: 'Ciao! Che gioco porti dopo questa partita?'
    },
    {
      kind: 'feed',
      platform: 'youtube',
      feedType: 'superchat',
      tag: 'SuperChat',
      username: 'MarcoTech',
      actionText: 'ha inviato una SuperChat',
      amountLabel: '10,00 €',
      message: 'Continua così, grandissimo progetto!'
    },
    {
      kind: 'feed',
      platform: 'twitch',
      feedType: 'raid',
      username: 'NovaSquad',
      actionText: 'sta facendo un raid con',
      amountLabel: '84 spettatori!'
    }
  ];

  let demoIndex = 0;

  function emitNextDemo() {
    const sample = DEMO_EVENTS[demoIndex % DEMO_EVENTS.length];
    demoIndex++;
    if (sample.kind === 'feed') {
      renderFeedEvent(sample);
    } else {
      renderChatMessage(sample);
    }
  }

  function startDemoLoop() {
    stopDemoLoop();
    emitNextDemo();
    state.demoTimer = setInterval(emitNextDemo, 2600);
  }

  function stopDemoLoop() {
    if (state.demoTimer) {
      clearInterval(state.demoTimer);
      state.demoTimer = null;
    }
  }

  /* ------------------------------------------------------------------------
     API ESTENSIBILE (per aggiungere temi dinamicamente o integrare preview)
     ------------------------------------------------------------------------ */
  const BUILTIN_THEME_IDS = new Set(Object.keys(THEME_REGISTRY));

  function registerTheme(id, meta, cssText) {
    if (!id) return;
    THEME_REGISTRY[id] = meta || { name: id, description: 'Tema personalizzato' };
    if (cssText) {
      const style = document.createElement('style');
      style.setAttribute('data-omni-theme', id);
      style.textContent = cssText;
      document.head.appendChild(style);
    }
    populateDockThemes();
  }

  function syncExternalThemes(externalList) {
    // Rimuove dal registro eventuali temi esterni eliminati o rinominati
    Object.keys(THEME_REGISTRY).forEach(function (id) {
      if (!BUILTIN_THEME_IDS.has(id)) {
        delete THEME_REGISTRY[id];
      }
    });
    if (Array.isArray(externalList)) {
      externalList.forEach(function (t) {
        if (t && t.id) {
          THEME_REGISTRY[t.id] = {
            name: t.name || t.id,
            description: 'Tema esterno',
            external: true
          };
        }
      });
    }
    populateDockThemes();
  }

  window.OmniWidget = {
    themes: THEME_REGISTRY,
    builtinIds: BUILTIN_THEME_IDS,
    registerTheme: registerTheme,
    syncExternalThemes: syncExternalThemes,
    applyConfig: applyConfig,
    pushChat: renderChatMessage,
    pushFeed: renderFeedEvent,
    deleteMessage: deleteMessageById,
    deleteMessagesByUser: deleteMessagesByUser,
    clear: clearStream,
    getConfig: function () {
      return Object.assign({}, state.config);
    }
  };

  /* ------------------------------------------------------------------------
     LISTENER UFFICIALI STREAMELEMENTS
     ------------------------------------------------------------------------ */
  window.addEventListener('onWidgetLoad', function (obj) {
    const detail = (obj && obj.detail) || {};
    const fieldData = detail.fieldData || {};
    const channel = detail.channel || {};

    if (channel.provider) {
      state.defaultPlatform = normalizePlatform(channel.provider);
    }

    applyConfig(fieldData);
    try {
      const savedDockTheme = localStorage.getItem('omni_dock_theme');
      if (state.config.dockMode && savedDockTheme && THEME_REGISTRY[savedDockTheme]) {
        applyConfig({ theme: savedDockTheme });
      }
    } catch (_) {}
    initBridges();
  });

  window.addEventListener('onEventReceived', function (obj) {
    if (!obj || !obj.detail) return;
    handleStreamElementsEvent(obj.detail);
  });

  // Inizializzazione sicura se aperto fuori da StreamElements
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      ensureDom();
      applyConfig();
    });
  } else {
    ensureDom();
    applyConfig();
  }
})();
