function extractYoutubeVideoId(input) {
  const val = String(input || '').trim();
  if (!val) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(val)) return val;
  const m = val.match(/(?:v=|\/live\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

function parseRunsToText(runsObj) {
  if (!runsObj) return '';
  if (typeof runsObj.simpleText === 'string') return runsObj.simpleText;
  if (!Array.isArray(runsObj.runs)) return '';
  return runsObj.runs
    .map((r) => {
      if (typeof r.text === 'string') return r.text;
      if (r.emoji) {
        if (r.emoji.isCustomEmoji && Array.isArray(r.emoji.shortcuts) && r.emoji.shortcuts[0]) {
          return r.emoji.shortcuts[0];
        }
        return r.emoji.emojiId || '';
      }
      return '';
    })
    .join('');
}

function extractRolesFromBadges(badges) {
  const roles = [];
  if (!Array.isArray(badges)) return roles;
  for (const b of badges) {
    const r = b && b.liveChatAuthorBadgeRenderer;
    if (!r) continue;
    const iconType = String((r.icon && r.icon.iconType) || '').toUpperCase();
    const tooltip = String(r.tooltip || '').toLowerCase();
    if (iconType === 'OWNER' || tooltip.includes('owner') || tooltip.includes('proprietario')) {
      if (!roles.includes('broadcaster')) roles.push('broadcaster');
    } else if (iconType === 'MODERATOR' || tooltip.includes('moderator') || tooltip.includes('moderatore')) {
      if (!roles.includes('mod')) roles.push('mod');
    } else if (r.customThumbnail || tooltip.includes('member') || tooltip.includes('abbonat')) {
      if (!roles.includes('sub')) roles.push('sub');
    }
  }
  return roles;
}

class YouTubeConnector {
  constructor(emitEvent, setStatus) {
    this.emitEvent = emitEvent;
    this.setStatus = setStatus;
    this.timer = null;
    this.refreshTimer = null;
    this.sessionId = 0;
    this.oauthToken = '';
    this.clientId = '';
    this.clientSecret = '';
    this.refreshToken = '';
    this.tokenExpiresAt = 0;
    this.onTokenRefreshed = null;
    this.activeLiveChatId = '';
    this.activeVideoId = '';
    this.seenIds = new Set();
  }

  canWrite() {
    return Boolean((this.oauthToken || (this.refreshToken && this.clientId && this.clientSecret)) && (this.activeLiveChatId || this.activeVideoId));
  }

  connect(apiKeyRaw, targetRaw, oauthOpts) {
    this.disconnect();
    const apiKey = String(apiKeyRaw || '').trim();
    const target = String(targetRaw || '').trim();

    if (typeof oauthOpts === 'string') {
      this.oauthToken = oauthOpts.trim().replace(/^Bearer\s+/i, '');
      this.clientId = '';
      this.clientSecret = '';
      this.refreshToken = '';
      this.tokenExpiresAt = 0;
      this.onTokenRefreshed = null;
    } else if (oauthOpts && typeof oauthOpts === 'object') {
      this.oauthToken = String(oauthOpts.oauthToken || '')
        .trim()
        .replace(/^Bearer\s+/i, '');
      this.clientId = String(oauthOpts.clientId || '').trim();
      this.clientSecret = String(oauthOpts.clientSecret || '').trim();
      this.refreshToken = String(oauthOpts.refreshToken || '').trim();
      this.tokenExpiresAt = Number(oauthOpts.tokenExpiresAt) || 0;
      this.onTokenRefreshed = typeof oauthOpts.onTokenRefreshed === 'function' ? oauthOpts.onTokenRefreshed : null;
    } else {
      this.oauthToken = '';
      this.clientId = '';
      this.clientSecret = '';
      this.refreshToken = '';
      this.tokenExpiresAt = 0;
      this.onTokenRefreshed = null;
    }

    this.target = target;
    this.apiKey = apiKey;
    this.activeLiveChatId = '';
    this.activeVideoId = extractYoutubeVideoId(target);

    if (this.refreshToken && this.clientId && this.clientSecret) {
      this._scheduleAutoRefresh();
    }

    const hasOAuth = Boolean(this.oauthToken || (this.refreshToken && this.clientId && this.clientSecret));

    if (!target && !hasOAuth) {
      this.setStatus('yt', null, null);
      return;
    }

    // Modalità Zero-Quota (v3.7): se è indicato un canale/link YouTube, leggi SEMPRE la chat via InnerTube (0 unità API, infinito!)
    // e conserva OAuth esclusivamente per scrivere, moderare e cambiare Titolo/Gioco.
    if (target) {
      this._startInnerTubeDirect(target);
    } else if (hasOAuth) {
      this._startOfficialApi(apiKey, target, true);
    } else {
      this._startOfficialApi(apiKey, target, false);
    }
  }

  async refreshAccessTokenNow() {
    if (!this.refreshToken || !this.clientId || !this.clientSecret) {
      return false;
    }
    try {
      const params = new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: this.refreshToken,
        grant_type: 'refresh_token'
      });
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (data && data.access_token) {
        this.oauthToken = String(data.access_token);
        const expiresInSec = Number(data.expires_in) || 3500;
        this.tokenExpiresAt = Date.now() + expiresInSec * 1000;
        if (this.onTokenRefreshed) {
          this.onTokenRefreshed({
            youtubeOAuthToken: this.oauthToken,
            ytTokenExpiresAt: this.tokenExpiresAt
          });
        }
        return true;
      }
    } catch (_) {}
    return false;
  }

  _scheduleAutoRefresh() {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    const mySession = this.sessionId;
    const now = Date.now();
    // Rinnova subito se manca il token o mancano meno di 5 minuti alla scadenza, altrimenti 10 minuti prima
    const msUntilRefresh =
      !this.oauthToken || !this.tokenExpiresAt || this.tokenExpiresAt - now < 5 * 60 * 1000
        ? 1500
        : Math.max(60 * 1000, this.tokenExpiresAt - now - 10 * 60 * 1000);

    this.refreshTimer = setTimeout(async () => {
      if (mySession !== this.sessionId) return;
      const ok = await this.refreshAccessTokenNow();
      if (mySession !== this.sessionId) return;
      // Riprogramma il prossimo rinnovo (48 min se ok, 2 min se fallito temporaneamente)
      const nextWait = ok ? 48 * 60 * 1000 : 2 * 60 * 1000;
      this.refreshTimer = setTimeout(() => {
        if (mySession === this.sessionId) this._scheduleAutoRefresh();
      }, nextWait);
    }, msUntilRefresh);
  }

  async _fetchWithOAuth(url, fetchOpts = {}) {
    if ((!this.oauthToken || (this.tokenExpiresAt && Date.now() > this.tokenExpiresAt - 60000)) && this.refreshToken) {
      await this.refreshAccessTokenNow();
    }
    const buildHeaders = () =>
      Object.assign({}, fetchOpts.headers || {}, {
        Authorization: `Bearer ${this.oauthToken}`
      });

    let res = await fetch(url, Object.assign({}, fetchOpts, { headers: buildHeaders() }));
    if (res.status === 401 && this.refreshToken) {
      const refreshed = await this.refreshAccessTokenNow();
      if (refreshed) {
        res = await fetch(url, Object.assign({}, fetchOpts, { headers: buildHeaders() }));
      }
    }
    return res;
  }

  async _ensureLiveChatIdForWrite() {
    if (this.activeLiveChatId) return this.activeLiveChatId;
    if (!this.oauthToken && !this.refreshToken) return '';

    // 1. Se conosciamo il videoId attivo, chiedi liveStreamingDetails via OAuth
    if (this.activeVideoId) {
      try {
        const res = await this._fetchWithOAuth(
          `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(this.activeVideoId)}`
        );
        if (res.ok) {
          const data = await res.json();
          const details = data.items && data.items[0] ? data.items[0].liveStreamingDetails : null;
          if (details && details.activeLiveChatId) {
            this.activeLiveChatId = details.activeLiveChatId;
            return this.activeLiveChatId;
          }
        }
      } catch (_) {}
    }

    // 2. Altrimenti chiedi la propria broadcast attiva via OAuth
    try {
      const res = await this._fetchWithOAuth(
        'https://www.googleapis.com/youtube/v3/liveBroadcasts?broadcastStatus=active&part=snippet&maxResults=1'
      );
      if (res.ok) {
        const data = await res.json();
        const item = data.items && data.items[0];
        if (item && item.snippet && item.snippet.liveChatId) {
          this.activeLiveChatId = item.snippet.liveChatId;
          return this.activeLiveChatId;
        }
      }
    } catch (_) {}

    return '';
  }

  async sendMessage(text) {
    const clean = String(text || '').trim();
    if (!clean) return { ok: false, error: 'Messaggio vuoto' };
    if (!this.oauthToken && !this.refreshToken) {
      return { ok: false, error: 'Collega YouTube OAuth (o inserisci Token) in ⚙' };
    }

    const chatId = await this._ensureLiveChatIdForWrite();
    if (!chatId) return { ok: false, error: 'Nessuna live YouTube attiva trovata per scrivere' };

    const res = await this._fetchWithOAuth(
      'https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet,authorDetails',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          snippet: {
            liveChatId: chatId,
            type: 'textMessageEvent',
            textMessageDetails: { messageText: clean }
          }
        })
      }
    );

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      return { ok: false, error: `YouTube send HTTP ${res.status} ${errTxt.slice(0, 80)}` };
    }
    try {
      const created = await res.json();
      if (created && created.id) {
        this.seenIds.add(created.id);
        const au = created.authorDetails || {};
        const roles = [];
        if (au.isChatOwner) roles.push('broadcaster');
        if (au.isChatModerator) roles.push('mod');
        if (au.isChatSponsor) roles.push('sub');
        this.emitEvent({
          kind: 'chat',
          platform: 'youtube',
          username: au.channelId || au.displayName || 'YouTube',
          displayName: au.displayName || 'YouTube',
          roles: roles.length ? roles : ['broadcaster'],
          text: clean,
          msgId: created.id,
          userId: au.channelId || ''
        });
      }
    } catch (_) {}
    return { ok: true };
  }

  async moderate(action, payload = {}) {
    if (!this.oauthToken && !this.refreshToken) {
      return { ok: false, error: 'Collega YouTube OAuth (o inserisci Token) in ⚙' };
    }

    if (action === 'delete') {
      if (!payload.msgId) return { ok: false, error: 'ID messaggio YouTube mancante' };
      const res = await this._fetchWithOAuth(
        `https://www.googleapis.com/youtube/v3/liveChat/messages?id=${encodeURIComponent(payload.msgId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        return { ok: false, error: `YouTube delete HTTP ${res.status}` };
      }
      this.emitEvent({ kind: 'delete-message', msgId: payload.msgId });
      return { ok: true };
    }

    if (action === 'timeout' || action === 'ban') {
      const chatId = await this._ensureLiveChatIdForWrite();
      if (!chatId) return { ok: false, error: 'LiveChatId YouTube non trovato' };
      if (!payload.userId) return { ok: false, error: 'Channel ID utente YouTube mancante' };

      const snippet = {
        liveChatId: chatId,
        type: action === 'timeout' ? 'temporary' : 'permanent',
        bannedUserDetails: { channelId: String(payload.userId) }
      };
      if (action === 'timeout') {
        snippet.banDurationSeconds = Number(payload.duration) || 600;
      }

      const res = await this._fetchWithOAuth('https://www.googleapis.com/youtube/v3/liveChat/bans?part=snippet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snippet })
      });
      if (!res.ok) {
        return { ok: false, error: `YouTube ${action} HTTP ${res.status}` };
      }
      return { ok: true };
    }

    return { ok: false, error: 'Azione YouTube non supportata' };
  }

  async _findManageableVideoId() {
    if (!this.oauthToken && !this.refreshToken) return '';
    if (this.activeVideoId) return this.activeVideoId;

    // Cerca prima una live attiva, poi una live programmata (upcoming)
    for (const status of ['active', 'upcoming']) {
      try {
        const res = await this._fetchWithOAuth(
          `https://www.googleapis.com/youtube/v3/liveBroadcasts?broadcastStatus=${status}&part=id,snippet&maxResults=1`
        );
        if (res.ok) {
          const data = await res.json();
          const item = data.items && data.items[0];
          if (item && item.id) {
            return String(item.id);
          }
        }
      } catch (_) {}
    }
    return '';
  }

  async getStreamInfo() {
    if (!this.oauthToken && !this.refreshToken) {
      return { ok: false, error: 'Collega YouTube OAuth in ⚙' };
    }
    const videoId = await this._findManageableVideoId();
    if (!videoId) {
      return { ok: false, error: 'Nessuna live YouTube attiva o programmata trovata' };
    }
    try {
      const res = await this._fetchWithOAuth(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}`
      );
      if (!res.ok) {
        return { ok: false, error: `YouTube info HTTP ${res.status}` };
      }
      const data = await res.json();
      const item = data.items && data.items[0];
      const snippet = (item && item.snippet) || {};
      return {
        ok: true,
        videoId,
        title: snippet.title || '',
        categoryId: snippet.categoryId || '20',
        tags: Array.isArray(snippet.tags) ? snippet.tags : [],
        studioUrl: `https://studio.youtube.com/video/${encodeURIComponent(videoId)}/livestreaming`
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async updateStreamInfo({ title, gameName, appendGameToTitle } = {}) {
    if (!this.oauthToken && !this.refreshToken) {
      return { ok: false, error: 'Collega YouTube OAuth in ⚙' };
    }
    const videoId = await this._findManageableVideoId();
    if (!videoId) {
      return { ok: false, error: 'Nessuna live YouTube attiva o programmata trovata' };
    }

    try {
      const getRes = await this._fetchWithOAuth(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}`
      );
      if (!getRes.ok) {
        return { ok: false, error: `YouTube lettura snippet HTTP ${getRes.status}` };
      }
      const getData = await getRes.json();
      const item = getData.items && getData.items[0];
      if (!item || !item.snippet) {
        return { ok: false, error: 'Snippet live YouTube non trovato' };
      }

      const curSnippet = item.snippet;
      const cleanGame = String(gameName || '').trim();
      let finalTitle = title != null && String(title).trim() ? String(title).trim() : curSnippet.title || '';

      if (appendGameToTitle && cleanGame) {
        if (!finalTitle.toLowerCase().includes(cleanGame.toLowerCase())) {
          const suffix = ` | ${cleanGame}`;
          const maxBase = Math.max(10, 100 - suffix.length);
          finalTitle = `${finalTitle.slice(0, maxBase).trim()}${suffix}`;
        }
      }
      finalTitle = finalTitle.slice(0, 100);

      // Imposta categoria Gaming (20) se viene indicato un gioco non "Just Chatting"
      const isNonGaming =
        !cleanGame ||
        /^(just chatting|chiacchiere|irl|music|musica|podcast|art|arte)$/i.test(cleanGame);
      const nextCategoryId = isNonGaming ? curSnippet.categoryId || '20' : '20';

      const existingTags = Array.isArray(curSnippet.tags) ? curSnippet.tags.slice() : [];
      if (cleanGame) {
        const lowerTags = new Set(existingTags.map((t) => String(t).toLowerCase()));
        if (!lowerTags.has(cleanGame.toLowerCase())) {
          existingTags.unshift(cleanGame);
        }
      }

      const nextSnippet = Object.assign({}, curSnippet, {
        title: finalTitle,
        categoryId: nextCategoryId,
        tags: existingTags.slice(0, 30)
      });

      const putRes = await this._fetchWithOAuth('https://www.googleapis.com/youtube/v3/videos?part=snippet', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: videoId,
          snippet: nextSnippet
        })
      });

      if (!putRes.ok) {
        const errTxt = await putRes.text().catch(() => '');
        return { ok: false, error: `YouTube update HTTP ${putRes.status} ${errTxt.slice(0, 80)}` };
      }

      return {
        ok: true,
        videoId,
        title: finalTitle,
        studioUrl: `https://studio.youtube.com/video/${encodeURIComponent(videoId)}/livestreaming`
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async getViewerCount() {
    if (!this.target && !this.activeVideoId) return null;
    const vid = this.activeVideoId || '';

    // Modalità diretta Zero-Quota (0 unità API, non esaurisce mai la quota giornaliera!)
    if (vid || this.target) {
      try {
        const pageUrl = vid
          ? `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`
          : /^UC[A-Za-z0-9_-]{20,}$/.test(this.target)
            ? `https://www.youtube.com/channel/${encodeURIComponent(this.target)}/live`
            : `https://www.youtube.com/@${encodeURIComponent(String(this.target).replace(/^@/, ''))}/live`;
        const res = await fetch(pageUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Cookie: 'CONSENT=YES+cb; SOCS=CAI'
          },
          redirect: 'follow'
        });
        if (res.ok) {
          const html = await res.text();
          if (/"isLive"\s*:\s*true/.test(html) || /"isLiveNow"\s*:\s*true/.test(html)) {
            const m =
              html.match(/"concurrentViewers"\s*:\s*"(\d+)"/) ||
              html.match(/"originalViewCount"\s*:\s*"(\d+)"/);
            if (m && m[1]) return Number(m[1]);
          }
        }
      } catch (_) {}
    }

    return null;
  }

  /* ------------------------------------------------------------------------
     MODALITÀ 1 (DEFAULT): DIRETTA SENZA API KEY (YouTube InnerTube Web)
     ------------------------------------------------------------------------ */
  _startInnerTubeDirect(target) {
    const mySession = this.sessionId;
    const seenIds = this.seenIds;
    seenIds.clear();
    let firstBatch = true;

    const browserHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7',
      Cookie: 'CONSENT=YES+cb; SOCS=CAI'
    };

    const buildPageUrl = () => {
      const videoId = extractYoutubeVideoId(target);
      if (videoId) return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      if (/^UC[A-Za-z0-9_-]{20,}$/.test(target)) {
        return `https://www.youtube.com/channel/${encodeURIComponent(target)}/live`;
      }
      const handle = target.replace(/^@/, '');
      return `https://www.youtube.com/@${encodeURIComponent(handle)}/live`;
    };

    const discoverLiveChat = async () => {
      const pageUrl = buildPageUrl();
      const res = await fetch(pageUrl, { headers: browserHeaders, redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();

      const isLiveNow = /"isLiveNow"\s*:\s*true/.test(html) || /"isLive"\s*:\s*true/.test(html);
      const apiKeyMatch = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
      const clientVerMatch = html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
      const vidMatch = html.match(/"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/);
      if (vidMatch) this.activeVideoId = vidMatch[1];

      const contMatch =
        html.match(/"liveChatRenderer"[\s\S]{0,1200}?"continuation"\s*:\s*"([^"]+)"/) ||
        html.match(/"reloadContinuationData"\s*:\s*\{\s*"continuation"\s*:\s*"([^"]+)"/);

      if (!isLiveNow || !apiKeyMatch || !contMatch) {
        return null;
      }

      return {
        innerApiKey: apiKeyMatch[1],
        clientVersion: (clientVerMatch && clientVerMatch[1]) || '2.20250101.00.00',
        continuation: contMatch[1]
      };
    };

    const processAction = (action) => {
      const item = action && (action.addChatItemAction ? action.addChatItemAction.item : null);
      if (!item) return;

      if (item.liveChatTextMessageRenderer) {
        const r = item.liveChatTextMessageRenderer;
        if (r.id && seenIds.has(r.id)) return;
        if (r.id) seenIds.add(r.id);

        const displayName = parseRunsToText(r.authorName) || 'YouTube User';
        const text = parseRunsToText(r.message);
        if (!text) return;

        this.emitEvent({
          kind: 'chat',
          platform: 'youtube',
          username: r.authorExternalChannelId || displayName,
          displayName,
          roles: extractRolesFromBadges(r.authorBadges),
          text,
          msgId: r.id,
          userId: r.authorExternalChannelId || ''
        });
      } else if (item.liveChatPaidMessageRenderer) {
        const r = item.liveChatPaidMessageRenderer;
        if (r.id && seenIds.has(r.id)) return;
        if (r.id) seenIds.add(r.id);

        this.emitEvent({
          kind: 'feed',
          platform: 'youtube',
          feedType: 'superchat',
          tag: 'SuperChat',
          username: parseRunsToText(r.authorName) || 'YouTube User',
          actionText: 'ha inviato una SuperChat',
          amountLabel: parseRunsToText(r.purchaseAmountText),
          message: parseRunsToText(r.message)
        });
      } else if (item.liveChatPaidStickerRenderer) {
        const r = item.liveChatPaidStickerRenderer;
        if (r.id && seenIds.has(r.id)) return;
        if (r.id) seenIds.add(r.id);

        this.emitEvent({
          kind: 'feed',
          platform: 'youtube',
          feedType: 'gift',
          tag: 'Super Sticker',
          username: parseRunsToText(r.authorName) || 'YouTube User',
          actionText: 'ha inviato un Super Sticker',
          amountLabel: parseRunsToText(r.purchaseAmountText)
        });
      } else if (item.liveChatMembershipItemRenderer) {
        const r = item.liveChatMembershipItemRenderer;
        if (r.id && seenIds.has(r.id)) return;
        if (r.id) seenIds.add(r.id);

        this.emitEvent({
          kind: 'feed',
          platform: 'youtube',
          feedType: 'sub',
          tag: 'YouTube Member',
          username: parseRunsToText(r.authorName) || 'YouTube User',
          actionText: parseRunsToText(r.headerSubtext) || 'è diventato Member del canale!',
          message: parseRunsToText(r.message)
        });
      } else if (item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
        const r = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
        if (r.id && seenIds.has(r.id)) return;
        if (r.id) seenIds.add(r.id);
        const header = r.header && r.header.liveChatSponsorshipsHeaderRenderer;
        this.emitEvent({
          kind: 'feed',
          platform: 'youtube',
          feedType: 'sub',
          tag: 'YT Gifted',
          username: (header && parseRunsToText(header.authorName)) || 'YouTube User',
          actionText: (header && parseRunsToText(header.primaryText)) || 'ha regalato abbonamenti al canale!'
        });
      }

      if (seenIds.size > 600) {
        const oldest = seenIds.values().next().value;
        seenIds.delete(oldest);
      }
    };

    const pollLoop = async (ctx) => {
      if (mySession !== this.sessionId) return;
      try {
        if (!ctx) {
          this.setStatus('yt', 'YT: ricerca live...', 'wait');
          ctx = await discoverLiveChat();
          if (mySession !== this.sessionId) return;
          if (!ctx) {
            this.setStatus('yt', 'YT: offline (attesa live)', 'wait');
            this.timer = setTimeout(() => pollLoop(null), 60000);
            return;
          }
          firstBatch = true;
          const suffix = this.oauthToken ? ' (Scrittura/Mod)' : ' (Diretto)';
          this.setStatus('yt', `YouTube Live${suffix}`, 'ok');
          if (this.oauthToken) this._ensureLiveChatIdForWrite();
        }

        const res = await fetch(
          `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(ctx.innerApiKey)}`,
          {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, browserHeaders),
            body: JSON.stringify({
              context: {
                client: {
                  clientName: 'WEB',
                  clientVersion: ctx.clientVersion,
                  hl: 'it',
                  gl: 'IT'
                }
              },
              continuation: ctx.continuation
            })
          }
        );

        if (!res.ok) throw new Error(`InnerTube HTTP ${res.status}`);
        const data = await res.json();
        if (mySession !== this.sessionId) return;

        const cont = data && data.continuationContents && data.continuationContents.liveChatContinuation;
        if (!cont) {
          this.setStatus('yt', 'YT: live terminata', 'wait');
          this.timer = setTimeout(() => pollLoop(null), 45000);
          return;
        }

        const actions = Array.isArray(cont.actions) ? cont.actions : [];
        const slice = firstBatch && actions.length > 6 ? actions.slice(-6) : actions;
        firstBatch = false;
        slice.forEach(processAction);

        const nextContEntry = Array.isArray(cont.continuations) ? cont.continuations[0] : null;
        const nextContObj =
          nextContEntry &&
          (nextContEntry.invalidationContinuationData ||
            nextContEntry.timedContinuationData ||
            nextContEntry.reloadContinuationData);

        if (!nextContObj || !nextContObj.continuation) {
          this.setStatus('yt', 'YT: live terminata', 'wait');
          this.timer = setTimeout(() => pollLoop(null), 45000);
          return;
        }

        ctx.continuation = nextContObj.continuation;
        const waitMs = Math.min(8000, Math.max(2500, Number(nextContObj.timeoutMs) || 3500));
        this.timer = setTimeout(() => pollLoop(ctx), waitMs);
      } catch (err) {
        if (mySession !== this.sessionId) return;
        this.setStatus('yt', 'YT: riconnessione...', 'wait');
        this.timer = setTimeout(() => pollLoop(null), 15000);
      }
    };

    pollLoop(null);
  }

  /* ------------------------------------------------------------------------
     MODALITÀ 2: YOUTUBE DATA API v3 (OAuth autenticato oppure API Key)
     ------------------------------------------------------------------------ */
  _startOfficialApi(apiKey, target, useOAuth = false) {
    const mySession = this.sessionId;
    const seenIds = this.seenIds;
    seenIds.clear();
    let cachedChannelId = '';
    let nextPageToken = '';
    let firstBatch = true;

    const ytFetch = async (baseUrl) => {
      const url = useOAuth
        ? baseUrl
        : baseUrl + (baseUrl.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(apiKey);
      const res = useOAuth ? await this._fetchWithOAuth(url) : await fetch(url);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reason =
          data && data.error && data.error.errors && data.error.errors[0]
            ? data.error.errors[0].reason
            : String(res.status);
        const err = new Error(reason);
        err.reason = reason;
        throw err;
      }
      return data;
    };

    const discoverVideoIdFromHtml = async () => {
      if (!target) return '';
      const direct = extractYoutubeVideoId(target);
      if (direct) return direct;
      try {
        const handle = target.replace(/^@/, '');
        const pageUrl = /^UC[A-Za-z0-9_-]{20,}$/.test(target)
          ? `https://www.youtube.com/channel/${encodeURIComponent(target)}/live`
          : `https://www.youtube.com/@${encodeURIComponent(handle)}/live`;
        const res = await fetch(pageUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Cookie: 'CONSENT=YES+cb; SOCS=CAI'
          },
          redirect: 'follow'
        });
        if (!res.ok) return '';
        const html = await res.text();
        if (!/"isLiveNow"\s*:\s*true/.test(html) && !/"isLive"\s*:\s*true/.test(html)) return '';
        const canon = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/);
        if (canon) return canon[1];
        const vid = html.match(/"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/);
        return vid ? vid[1] : '';
      } catch (_) {
        return '';
      }
    };

    const findActiveLiveChatId = async () => {
      let videoId = extractYoutubeVideoId(target);

      // Con OAuth: controlla subito la propria broadcast attiva (funziona anche su live Non in elenco / Test e costa solo 1 unità!)
      if (useOAuth && !videoId) {
        try {
          const bData = await ytFetch(
            'https://www.googleapis.com/youtube/v3/liveBroadcasts?broadcastStatus=active&part=snippet&maxResults=1'
          );
          const item = bData.items && bData.items[0];
          if (item && item.snippet && item.snippet.liveChatId) {
            this.activeVideoId = item.id || '';
            return item.snippet.liveChatId;
          }
        } catch (_) {}
      }

      // Se ancora non trovato, estrai il videoId da /@handle/live a costo 0 unità!
      if (!videoId && target) {
        videoId = await discoverVideoIdFromHtml();
      }

      // Ultimo fallback via search API (solo se API Key senza OAuth — evita di sprecare 100 unità di quota quando sei offline!)
      if (!videoId && target && !useOAuth) {
        if (!cachedChannelId) {
          if (/^UC[A-Za-z0-9_-]{20,}$/.test(target)) {
            cachedChannelId = target;
          } else {
            const handle = target.replace(/^@/, '');
            const chData = await ytFetch(
              `https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=${encodeURIComponent(handle)}`
            );
            if (chData.items && chData.items[0] && chData.items[0].id) {
              cachedChannelId = chData.items[0].id;
            } else {
              this.setStatus('yt', 'YT: canale non trovato', 'err');
              return '';
            }
          }
        }

        const searchData = await ytFetch(
          `https://www.googleapis.com/youtube/v3/search?part=id&channelId=${encodeURIComponent(cachedChannelId)}&eventType=live&type=video&maxResults=1`
        );
        if (!searchData.items || !searchData.items[0] || !searchData.items[0].id) {
          return '';
        }
        videoId = searchData.items[0].id.videoId;
      }

      if (!videoId) return '';
      this.activeVideoId = videoId;
      const vidData = await ytFetch(
        `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}`
      );
      const details = vidData.items && vidData.items[0] ? vidData.items[0].liveStreamingDetails : null;
      return details && details.activeLiveChatId ? details.activeLiveChatId : '';
    };

    let consecutiveErrors = 0;
    const okLabel = `YouTube Live${useOAuth ? ' (Scrittura/Mod)' : ' (API)'}`;

    const pollLoop = async (liveChatId) => {
      if (mySession !== this.sessionId) return;
      try {
        if (!liveChatId) {
          this.setStatus('yt', 'YT: ricerca live...', 'wait');
          liveChatId = await findActiveLiveChatId();
          if (mySession !== this.sessionId) return;
          if (!liveChatId) {
            this.setStatus('yt', 'YT: offline (attesa live)', 'wait');
            this.timer = setTimeout(() => pollLoop(''), 45000);
            return;
          }
          this.activeLiveChatId = liveChatId;
          nextPageToken = '';
          firstBatch = true;
          consecutiveErrors = 0;
          this.setStatus('yt', okLabel, 'ok');
        }

        let url =
          `https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=${encodeURIComponent(liveChatId)}` +
          `&part=snippet,authorDetails&maxResults=50`;
        if (nextPageToken) url += `&pageToken=${encodeURIComponent(nextPageToken)}`;

        const data = await ytFetch(url);
        if (mySession !== this.sessionId) return;

        // Se aveva avuto errori temporanei e ora ha risposto ok, ripristina subito il pallino verde!
        if (consecutiveErrors > 0) {
          consecutiveErrors = 0;
          this.setStatus('yt', okLabel, 'ok');
        }

        nextPageToken = data.nextPageToken || nextPageToken;
        const items = Array.isArray(data.items) ? data.items : [];
        const slice = firstBatch && items.length > 6 ? items.slice(-6) : items;
        firstBatch = false;

        for (const item of slice) {
          if (!item || !item.id || seenIds.has(item.id)) continue;
          seenIds.add(item.id);
          if (seenIds.size > 500) {
            const oldest = seenIds.values().next().value;
            seenIds.delete(oldest);
          }

          const sn = item.snippet || {};
          const au = item.authorDetails || {};
          const displayName = au.displayName || 'YouTube User';
          const roles = [];
          if (au.isChatOwner) roles.push('broadcaster');
          if (au.isChatModerator) roles.push('mod');
          if (au.isChatSponsor) roles.push('sub');

          if (sn.type === 'textMessageEvent') {
            const text = (sn.textMessageDetails && sn.textMessageDetails.messageText) || sn.displayMessage || '';
            this.emitEvent({
              kind: 'chat',
              platform: 'youtube',
              username: au.channelId || displayName,
              displayName,
              roles,
              text,
              msgId: item.id,
              userId: au.channelId || ''
            });
          } else if (sn.type === 'superChatEvent') {
            const sc = sn.superChatDetails || {};
            this.emitEvent({
              kind: 'feed',
              platform: 'youtube',
              feedType: 'superchat',
              tag: 'SuperChat',
              username: displayName,
              actionText: 'ha inviato una SuperChat',
              amountLabel: sc.amountDisplayString || '',
              message: sc.userComment || ''
            });
          } else if (sn.type === 'superStickerEvent') {
            const ss = sn.superStickerDetails || {};
            this.emitEvent({
              kind: 'feed',
              platform: 'youtube',
              feedType: 'gift',
              tag: 'Super Sticker',
              username: displayName,
              actionText: 'ha inviato un Super Sticker',
              amountLabel: ss.amountDisplayString || ''
            });
          } else if (
            sn.type === 'newSponsorEvent' ||
            sn.type === 'memberMilestoneChatEvent' ||
            sn.type === 'membershipGiftingEvent'
          ) {
            this.emitEvent({
              kind: 'feed',
              platform: 'youtube',
              feedType: 'sub',
              tag: 'YouTube Member',
              username: displayName,
              actionText:
                sn.type === 'membershipGiftingEvent'
                  ? 'ha regalato abbonamenti al canale!'
                  : 'è diventato Member del canale!',
              message: sn.displayMessage || ''
            });
          }
        }

        const waitMs = Math.max(5000, (Number(data.pollingIntervalMillis) || 5000) + 500);
        this.timer = setTimeout(() => pollLoop(liveChatId), waitMs);
      } catch (err) {
        if (mySession !== this.sessionId) return;
        const reason = String((err && err.reason) || (err && err.message) || '');
        if (reason === 'quotaExceeded') {
          this.setStatus('yt', 'YT: quota API esaurita', 'err');
          return;
        }
        if (reason === 'keyInvalid' || reason === 'forbidden' || reason === '403') {
          this.setStatus('yt', 'YT: API Key non valida', 'err');
          return;
        }
        if (reason === 'liveChatEnded' || reason === 'liveChatNotFound') {
          consecutiveErrors = 0;
          this.setStatus('yt', 'YT: live terminata', 'wait');
          this.timer = setTimeout(() => pollLoop(''), 60000);
          return;
        }
        if (reason.toLowerCase().includes('pagetoken') || reason === '400') {
          nextPageToken = '';
        }
        consecutiveErrors += 1;
        // Tollera 1 singolo singhiozzo di rete senza far lampeggiare il badge rosso
        if (consecutiveErrors >= 2) {
          this.setStatus('yt', 'YT: riconnessione...', 'wait');
        }
        const retryMs = consecutiveErrors === 1 ? 6000 : Math.min(30000, 10000 * consecutiveErrors);
        this.timer = setTimeout(() => pollLoop(liveChatId), retryMs);
      }
    };

    pollLoop('');
  }

  disconnect() {
    this.sessionId++;
    this.activeLiveChatId = '';
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }
}

module.exports = { YouTubeConnector };
