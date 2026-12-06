const WebSocket = require('ws');

function parseTags(tagStr) {
  const tags = {};
  if (!tagStr) return tags;
  tagStr.split(';').forEach((pair) => {
    const eq = pair.indexOf('=');
    if (eq > 0) {
      tags[pair.slice(0, eq)] = pair
        .slice(eq + 1)
        .replace(/\\s/g, ' ')
        .replace(/\\:/g, ';');
    }
  });
  return tags;
}

function parseEmotes(emotesTag) {
  if (!emotesTag) return [];
  const list = [];
  emotesTag.split('/').forEach((group) => {
    const parts = group.split(':');
    if (parts.length !== 2) return;
    const id = parts[0];
    parts[1].split(',').forEach((range) => {
      const [s, e] = range.split('-').map((n) => parseInt(n, 10));
      if (!isNaN(s) && !isNaN(e)) {
        list.push({
          start: s,
          end: e,
          urls: {
            '1': `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0`,
            '2': `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/2.0`,
            '4': `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/3.0`
          }
        });
      }
    });
  });
  return list;
}

class TwitchConnector {
  constructor(emitEvent, setStatus) {
    this.emitEvent = emitEvent;
    this.setStatus = setStatus;
    this.ws = null;
    this.channel = '';
    this.oauthToken = '';
    this.clientId = '';
    this.clientSecret = '';
    this.refreshToken = '';
    this.tokenExpiresAt = 0;
    this.onTokenRefreshed = null;
    this.authInfo = null; // { clientId, login, userId }
    this.broadcasterId = '';
    this.recentHelixMsgIds = new Set();
    this.channelProfileCache = new Map();
    this.channelProfilePending = new Map();
    this.reconnectTimer = null;
    this.refreshTimer = null;
    this.eventSubWs = null;
    this.manualStop = false;
    this.connGen = 0;
  }

  canWrite() {
    return Boolean(this.channel && (this.authInfo || (this.refreshToken && this.clientId && this.clientSecret)));
  }

  async connect(channelRaw, oauthOpts) {
    this.disconnect();
    const gen = ++this.connGen;
    const clean = String(channelRaw || '')
      .trim()
      .replace(/^#/, '')
      .toLowerCase();
    if (!clean) {
      this.setStatus('twitch', null, null);
      return;
    }

    this.channel = clean;
    if (typeof oauthOpts === 'string') {
      this.oauthToken = oauthOpts.trim().replace(/^oauth:/i, '');
      this.clientId = '';
      this.clientSecret = '';
      this.refreshToken = '';
      this.tokenExpiresAt = 0;
      this.onTokenRefreshed = null;
    } else if (oauthOpts && typeof oauthOpts === 'object') {
      this.oauthToken = String(oauthOpts.oauthToken || '')
        .trim()
        .replace(/^oauth:/i, '');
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

    this.authInfo = null;
    this.broadcasterId = '';
    this.manualStop = false;

    if (this.refreshToken && this.clientId && this.clientSecret) {
      if (!this.oauthToken || !this.tokenExpiresAt || Date.now() > this.tokenExpiresAt - 5 * 60 * 1000) {
        await this.refreshAccessTokenNow();
      }
      this._scheduleAutoRefresh();
    }

    if (this.oauthToken) {
      await this._validateToken();
      // Se il token risultava scaduto ma abbiamo il Refresh Token, rinnova e rivalida subito!
      if (!this.authInfo && this.refreshToken && this.clientId && this.clientSecret) {
        const refreshed = await this.refreshAccessTokenNow();
        if (refreshed) await this._validateToken();
      }
    }

    if (!this.manualStop && gen === this.connGen) {
      this._open(gen);
      this._openEventSub(gen);
    }
  }

  async refreshAccessTokenNow() {
    if (!this.refreshToken || !this.clientId || !this.clientSecret) return false;
    try {
      const params = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: this.refreshToken,
        client_id: this.clientId,
        client_secret: this.clientSecret
      });
      const res = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (data && data.access_token) {
        this.oauthToken = String(data.access_token);
        if (data.refresh_token) this.refreshToken = String(data.refresh_token);
        const expiresInSec = Number(data.expires_in) || 14000;
        this.tokenExpiresAt = Date.now() + expiresInSec * 1000;
        if (this.onTokenRefreshed) {
          this.onTokenRefreshed({
            twitchOAuthToken: this.oauthToken,
            twitchRefreshToken: this.refreshToken,
            twitchTokenExpiresAt: this.tokenExpiresAt
          });
        }
        return true;
      }
    } catch (_) {}
    return false;
  }

  _scheduleAutoRefresh() {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    if (!this.refreshToken || !this.clientId || !this.clientSecret) return;

    const now = Date.now();
    // Rinnova 20 minuti prima della scadenza (o ogni 3 ore di default)
    const msUntilRefresh =
      this.tokenExpiresAt && this.tokenExpiresAt > now
        ? Math.max(60 * 1000, this.tokenExpiresAt - now - 20 * 60 * 1000)
        : 3 * 60 * 60 * 1000;

    this.refreshTimer = setTimeout(async () => {
      if (this.manualStop) return;
      const ok = await this.refreshAccessTokenNow();
      if (this.manualStop) return;
      if (ok) {
        await this._validateToken();
      }
      this._scheduleAutoRefresh();
    }, msUntilRefresh);
  }

  async _helixFetch(url, fetchOpts = {}) {
    if ((!this.oauthToken || (this.tokenExpiresAt && Date.now() > this.tokenExpiresAt - 60000)) && this.refreshToken) {
      await this.refreshAccessTokenNow();
      await this._validateToken();
    }
    const buildHeaders = () =>
      Object.assign({}, fetchOpts.headers || {}, {
        Authorization: `Bearer ${this.oauthToken}`,
        'Client-Id': (this.authInfo && this.authInfo.clientId) || this.clientId
      });

    let res = await fetch(url, Object.assign({}, fetchOpts, { headers: buildHeaders() }));
    if (res.status === 401 && this.refreshToken) {
      const refreshed = await this.refreshAccessTokenNow();
      if (refreshed) {
        await this._validateToken();
        res = await fetch(url, Object.assign({}, fetchOpts, { headers: buildHeaders() }));
      }
    }
    return res;
  }

  async _validateToken() {
    try {
      const res = await fetch('https://id.twitch.tv/oauth2/validate', {
        headers: { Authorization: `OAuth ${this.oauthToken}` }
      });
      if (!res.ok) {
        this.authInfo = null;
        return;
      }
      const data = await res.json();
      if (data && data.client_id && data.login && data.user_id) {
        this.authInfo = {
          clientId: data.client_id,
          login: String(data.login).toLowerCase(),
          userId: String(data.user_id)
        };
        // Se il canale coincide col proprio login conosciamo già broadcasterId, altrimenti lo risolviamo via Helix
        if (this.authInfo.login === this.channel) {
          this.broadcasterId = this.authInfo.userId;
        } else {
          await this._resolveBroadcasterId();
        }
      }
    } catch (_) {
      this.authInfo = null;
    }
  }

  async _resolveBroadcasterId() {
    if (!this.authInfo || !this.channel) return;
    try {
      const res = await fetch(
        `https://api.twitch.tv/helix/users?login=${encodeURIComponent(this.channel)}`,
        {
          headers: {
            Authorization: `Bearer ${this.oauthToken}`,
            'Client-Id': this.authInfo.clientId
          }
        }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data && Array.isArray(data.data) && data.data[0] && data.data[0].id) {
        this.broadcasterId = String(data.data[0].id);
      }
    } catch (_) {}
  }

  async _resolveChannelProfile(roomId) {
    const id = String(roomId || '').trim();
    if (!id) return null;
    if (this.channelProfileCache.has(id)) return this.channelProfileCache.get(id);
    if (this.channelProfilePending.has(id)) return this.channelProfilePending.get(id);

    const p = (async () => {
      if (this.oauthToken && this.authInfo) {
        try {
          const res = await this._helixFetch(
            `https://api.twitch.tv/helix/users?id=${encodeURIComponent(id)}`
          );
          if (res.ok) {
            const data = await res.json();
            const u = data && Array.isArray(data.data) ? data.data[0] : null;
            if (u) {
              const profile = {
                name: String(u.display_name || u.login || id),
                avatar: String(u.profile_image_url || '')
              };
              this.channelProfileCache.set(id, profile);
              return profile;
            }
          }
        } catch (_) {}
      }
      return null;
    })().finally(() => {
      this.channelProfilePending.delete(id);
    });

    this.channelProfilePending.set(id, p);
    return p;
  }

  _open(gen) {
    const activeGen = gen != null ? gen : this.connGen;
    if (!this.channel || this.manualStop || activeGen !== this.connGen) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.terminate();
      } catch (_) {}
      this.ws = null;
    }
    this.setStatus('twitch', `Twitch #${this.channel}`, 'wait');

    const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    this.ws = ws;

    ws.on('open', () => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) {
        try { ws.terminate(); } catch (_) {}
        return;
      }
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      if (this.authInfo && this.oauthToken) {
        ws.send(`PASS oauth:${this.oauthToken}`);
        ws.send(`NICK ${this.authInfo.login}`);
      } else {
        ws.send('PASS SCHMOOPIIE');
        ws.send(`NICK justinfan${Math.floor(10000 + Math.random() * 89999)}`);
      }
      ws.send(`JOIN #${this.channel}`);
      const suffix = this.authInfo ? ' (Scrittura/Mod)' : '';
      this.setStatus('twitch', `Twitch #${this.channel}${suffix}`, 'ok');
    });

    ws.on('message', (buf) => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) return;
      const lines = buf.toString('utf8').split('\r\n');
      for (const line of lines) {
        if (!line) continue;
        if (line.startsWith('PING')) {
          ws.send('PONG :tmi.twitch.tv');
          continue;
        }
        let tags = {};
        let rest = line;
        if (rest.startsWith('@')) {
          const sp = rest.indexOf(' ');
          tags = parseTags(rest.slice(1, sp));
          rest = rest.slice(sp + 1);
        }

        if (rest.includes(' ROOMSTATE #') && tags['room-id'] && !this.broadcasterId) {
          this.broadcasterId = String(tags['room-id']);
        } else if (rest.includes(' PRIVMSG #')) {
          if (tags.id && this.recentHelixMsgIds.has(tags.id)) {
            this.recentHelixMsgIds.delete(tags.id);
            continue;
          }
          const idx = rest.indexOf(' :');
          if (idx === -1) continue;
          let text = rest.slice(idx + 2);
          let isAction = false;
          if (text.startsWith('\u0001ACTION ') && text.endsWith('\u0001')) {
            isAction = true;
            text = text.slice(8, -1);
          }
          const roomId = String(tags['room-id'] || this.broadcasterId || '');
          const sourceRoomId = String(tags['source-room-id'] || '');
          const isSharedFromOther = Boolean(sourceRoomId && roomId && sourceRoomId !== roomId);

          const roles = [];
          if (isSharedFromOther) {
            // In Chat Condivisa usa SOLO i badge del canale di origine (source-badges), mai quelli del canale locale!
            const sb = String(tags['source-badges'] || '');
            if (sb.includes('broadcaster/')) roles.push('broadcaster');
            if (sb.includes('moderator/')) roles.push('mod');
            if (sb.includes('vip/')) roles.push('vip');
            if (sb.includes('subscriber/')) roles.push('sub');
          } else {
            const b = String(tags.badges || '');
            if (b.includes('broadcaster/')) roles.push('broadcaster');
            if (tags.mod === '1' || b.includes('moderator/')) roles.push('mod');
            if (b.includes('vip/')) roles.push('vip');
            if (tags.subscriber === '1' || b.includes('subscriber/')) roles.push('sub');
          }

          const m = rest.match(/^:([^!]+)!/);
          const login = m ? m[1] : 'viewer';

          if (tags['msg-id'] === 'highlighted-message') {
            this.emitEvent({
              kind: 'feed',
              platform: 'twitch',
              feedType: 'gift',
              tag: '✨ Evidenziato',
              username: tags['display-name'] || login,
              actionText: 'ha evidenziato il messaggio',
              amountLabel: 'Punti Canale',
              message: text
            });
          } else if (tags['custom-reward-id'] && !this.eventSubWs) {
            // Fallback se EventSub non è attivo (es. token senza scope channel:read:redemptions)
            this.emitEvent({
              kind: 'feed',
              platform: 'twitch',
              feedType: 'gift',
              tag: '🎁 Ricompensa',
              username: tags['display-name'] || login,
              actionText: 'ha riscattato una ricompensa',
              amountLabel: 'Punti Canale',
              message: text
            });
          }

          const baseEvent = {
            kind: 'chat',
            platform: 'twitch',
            username: login,
            displayName: tags['display-name'] || login,
            color: tags.color || '',
            text,
            emotes: parseEmotes(tags.emotes),
            roles,
            isAction,
            msgId: tags.id,
            userId: tags['user-id']
          };

          if (isSharedFromOther) {
            const cachedProfile = this.channelProfileCache.get(sourceRoomId);
            if (cachedProfile) {
              baseEvent.sourceChannelName = cachedProfile.name;
              baseEvent.sourceChannelAvatar = cachedProfile.avatar;
              this.emitEvent(baseEvent);
            } else {
              this._resolveChannelProfile(sourceRoomId).then((profile) => {
                if (this.manualStop) return;
                if (profile) {
                  baseEvent.sourceChannelName = profile.name;
                  baseEvent.sourceChannelAvatar = profile.avatar;
                }
                this.emitEvent(baseEvent);
              });
            }
          } else {
            this.emitEvent(baseEvent);
          }
        } else if (rest.includes(' CLEARMSG #') && tags['target-msg-id']) {
          this.emitEvent({ kind: 'delete-message', msgId: tags['target-msg-id'] });
        } else if (rest.includes(' CLEARCHAT #')) {
          if (tags['target-user-id']) {
            this.emitEvent({ kind: 'delete-messages', userId: tags['target-user-id'] });
          } else {
            this.emitEvent({ kind: 'clear-chat' });
          }
        }
      }
    });

    ws.on('error', () => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) return;
      this.setStatus('twitch', `Twitch #${this.channel}`, 'err');
    });

    ws.on('close', () => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) return;
      this.ws = null;
      this.setStatus('twitch', `Twitch #${this.channel}`, 'err');
      this.reconnectTimer = setTimeout(() => this._open(activeGen), 5000);
    });
  }

  async sendMessage(text) {
    const clean = String(text || '').replace(/[\r\n]+/g, ' ').trim();
    if (!clean) return { ok: false, error: 'Messaggio vuoto' };
    if (!this.channel) return { ok: false, error: 'Canale Twitch non impostato' };
    if (!this.authInfo || !this.oauthToken) {
      return { ok: false, error: 'Inserisci Twitch OAuth Token in ⚙' };
    }

    if (!this.broadcasterId) {
      await this._resolveBroadcasterId();
    }

    // 1. Prova invio via Twitch Helix API (restituisce il vero message_id, così puoi anche eliminare i tuoi messaggi!)
    if (this.broadcasterId) {
      try {
        const res = await this._helixFetch('https://api.twitch.tv/helix/chat/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            broadcaster_id: this.broadcasterId,
            sender_id: this.authInfo.userId,
            message: clean
          })
        });
        if (res.ok) {
          const data = await res.json();
          const sentItem = data && Array.isArray(data.data) ? data.data[0] : null;
          if (sentItem && sentItem.is_sent) {
            // Non emettiamo eco locale: Twitch IRC rimanda subito il messaggio reale con colore, emote, badge e msgId!
            return { ok: true };
          }
        }
      } catch (_) {}
    }

    // 2. Fallback automatico via Twitch IRC PRIVMSG (se il token ha solo chat:edit senza user:write:chat)
    if (!this.ws || this.ws.readyState !== 1) {
      return { ok: false, error: 'Chat Twitch non connessa' };
    }

    this.ws.send(`PRIVMSG #${this.channel} :${clean}`);
    this.emitEvent({
      kind: 'chat',
      platform: 'twitch',
      username: this.authInfo.login,
      displayName: this.authInfo.login,
      color: '#a855f7',
      text: clean,
      roles: this.authInfo.login === this.channel ? ['broadcaster'] : ['mod'],
      userId: this.authInfo.userId
    });
    return { ok: true };
  }

  async moderate(action, payload = {}) {
    if (!this.authInfo || !this.oauthToken) {
      return { ok: false, error: 'Inserisci Twitch OAuth Token in ⚙' };
    }
    if (!this.broadcasterId) {
      await this._resolveBroadcasterId();
    }
    if (!this.broadcasterId) {
      return { ok: false, error: 'Impossibile trovare ID del canale Twitch' };
    }

    const headers = {
      Authorization: `Bearer ${this.oauthToken}`,
      'Client-Id': this.authInfo.clientId,
      'Content-Type': 'application/json'
    };

    if (action === 'delete') {
      if (!payload.msgId) return { ok: false, error: 'ID messaggio Twitch mancante' };
      const url =
        `https://api.twitch.tv/helix/moderation/chat?broadcaster_id=${encodeURIComponent(this.broadcasterId)}` +
        `&moderator_id=${encodeURIComponent(this.authInfo.userId)}` +
        `&message_id=${encodeURIComponent(payload.msgId)}`;
      const res = await this._helixFetch(url, { method: 'DELETE' });
      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        return { ok: false, error: `Twitch delete HTTP ${res.status} ${errTxt.slice(0, 80)}` };
      }
      this.emitEvent({ kind: 'delete-message', msgId: payload.msgId });
      return { ok: true };
    }

    if (action === 'timeout' || action === 'ban') {
      let targetUserId = payload.userId ? String(payload.userId) : '';
      if (!targetUserId && payload.username) {
        try {
          const uRes = await this._helixFetch(
            `https://api.twitch.tv/helix/users?login=${encodeURIComponent(String(payload.username).toLowerCase())}`
          );
          const uData = await uRes.json();
          if (uData && uData.data && uData.data[0]) targetUserId = String(uData.data[0].id);
        } catch (_) {}
      }
      if (!targetUserId) return { ok: false, error: 'ID utente Twitch mancante' };

      const banData = {
        user_id: targetUserId,
        reason: action === 'timeout' ? 'Timeout da OmniChat' : 'Ban da OmniChat'
      };
      if (action === 'timeout') {
        banData.duration = Number(payload.duration) || 600;
      }

      const url =
        `https://api.twitch.tv/helix/moderation/bans?broadcaster_id=${encodeURIComponent(this.broadcasterId)}` +
        `&moderator_id=${encodeURIComponent(this.authInfo.userId)}`;
      const res = await this._helixFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: banData })
      });
      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        return { ok: false, error: `Twitch ${action} HTTP ${res.status} ${errTxt.slice(0, 80)}` };
      }
      return { ok: true };
    }

    return { ok: false, error: 'Azione non supportata' };
  }

  async getStreamInfo() {
    if (!this.oauthToken || !this.authInfo) {
      return { ok: false, error: 'Collega Twitch OAuth in ⚙' };
    }
    if (!this.broadcasterId) {
      await this._resolveBroadcasterId();
    }
    if (!this.broadcasterId) {
      return { ok: false, error: 'Broadcaster ID Twitch non trovato' };
    }
    try {
      const res = await this._helixFetch(
        `https://api.twitch.tv/helix/channels?broadcaster_id=${encodeURIComponent(this.broadcasterId)}`
      );
      if (!res.ok) {
        return { ok: false, error: `Twitch info HTTP ${res.status}` };
      }
      const data = await res.json();
      const ch = data && Array.isArray(data.data) ? data.data[0] : null;
      if (!ch) return { ok: false, error: 'Canale Twitch non trovato' };
      return {
        ok: true,
        title: ch.title || '',
        gameName: ch.game_name || '',
        gameId: ch.game_id || ''
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async searchGames(query) {
    const q = String(query || '').trim();
    if (!q || !this.oauthToken || !this.authInfo) return [];
    try {
      const res = await this._helixFetch(
        `https://api.twitch.tv/helix/search/categories?query=${encodeURIComponent(q)}&first=8`
      );
      if (!res.ok) return [];
      const data = await res.json();
      if (!data || !Array.isArray(data.data)) return [];
      return data.data.map((g) => ({
        id: String(g.id),
        name: String(g.name || ''),
        boxArtUrl: g.box_art_url || ''
      }));
    } catch (_) {
      return [];
    }
  }

  async updateStreamInfo({ title, gameName, gameId } = {}) {
    if (!this.oauthToken || !this.authInfo) {
      return { ok: false, error: 'Collega Twitch OAuth in ⚙' };
    }
    if (!this.broadcasterId) {
      await this._resolveBroadcasterId();
    }
    if (!this.broadcasterId) {
      return { ok: false, error: 'Broadcaster ID Twitch non trovato' };
    }

    const body = {};
    if (title != null && String(title).trim()) {
      body.title = String(title).trim().slice(0, 140);
    }

    let resolvedGameId = gameId ? String(gameId).trim() : '';
    let resolvedGameName = gameName ? String(gameName).trim() : '';
    if (!resolvedGameId && resolvedGameName) {
      const matches = await this.searchGames(resolvedGameName);
      if (matches.length > 0) {
        const exact = matches.find((m) => m.name.toLowerCase() === resolvedGameName.toLowerCase());
        const picked = exact || matches[0];
        resolvedGameId = picked.id;
        resolvedGameName = picked.name;
      }
    }
    if (resolvedGameId) {
      body.game_id = resolvedGameId;
    }

    if (Object.keys(body).length === 0) {
      return { ok: false, error: 'Inserisci un titolo o un gioco' };
    }

    try {
      const res = await this._helixFetch(
        `https://api.twitch.tv/helix/channels?broadcaster_id=${encodeURIComponent(this.broadcasterId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        }
      );
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          error: 'Permesso mancante: riclicca una volta "🔑 Collega Twitch" in ⚙ per abilitare cambio Titolo/Gioco'
        };
      }
      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        return { ok: false, error: `Twitch HTTP ${res.status} ${errTxt.slice(0, 80)}` };
      }
      return { ok: true, gameName: resolvedGameName, gameId: resolvedGameId };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async getViewerCount() {
    if (!this.channel) return null;
    // 1. Con OAuth usa Helix API ufficiale
    if (this.oauthToken && this.authInfo) {
      try {
        const res = await this._helixFetch(
          `https://api.twitch.tv/helix/streams?user_login=${encodeURIComponent(this.channel)}`
        );
        if (res.ok) {
          const data = await res.json();
          const stream = data && Array.isArray(data.data) ? data.data[0] : null;
          if (!stream) return null;
          const n = Number(stream.viewer_count);
          return Number.isFinite(n) ? n : 0;
        }
      } catch (_) {}
    }
    // 2. Fallback pubblico senza token (decapi)
    try {
      const res = await fetch(`https://decapi.me/twitch/viewercount/${encodeURIComponent(this.channel)}`);
      if (res.ok) {
        const txt = (await res.text()).trim();
        if (/^\d+$/.test(txt)) return Number(txt);
      }
    } catch (_) {}
    return null;
  }

  async getChatters() {
    if (!this.oauthToken || !this.authInfo) {
      return { ok: false, needAuth: true, users: [], total: 0 };
    }
    if (!this.broadcasterId) {
      await this._resolveBroadcasterId();
    }
    if (!this.broadcasterId) {
      return { ok: false, users: [], total: 0 };
    }

    const users = [];
    let cursor = '';
    let total = 0;

    try {
      for (let page = 0; page < 3; page++) {
        const url =
          `https://api.twitch.tv/helix/chat/chatters?broadcaster_id=${encodeURIComponent(this.broadcasterId)}` +
          `&moderator_id=${encodeURIComponent(this.authInfo.userId)}&first=100` +
          (cursor ? `&after=${encodeURIComponent(cursor)}` : '');
        const res = await this._helixFetch(url);
        if (res.status === 401 || res.status === 403) {
          return { ok: false, needScope: true, users: [], total: 0 };
        }
        if (!res.ok) {
          return { ok: false, error: `HTTP ${res.status}`, users: [], total: 0 };
        }
        const data = await res.json();
        if (typeof data.total === 'number') total = data.total;
        if (Array.isArray(data.data)) {
          data.data.forEach((u) => {
            if (!u) return;
            users.push({
              username: String(u.user_login || u.user_name || '').toLowerCase(),
              displayName: String(u.user_name || u.user_login || ''),
              userId: u.user_id ? String(u.user_id) : '',
              source: 'connected'
            });
          });
        }
        cursor = data.pagination && data.pagination.cursor ? String(data.pagination.cursor) : '';
        if (!cursor) break;
      }
      return { ok: true, total: total || users.length, users };
    } catch (err) {
      return { ok: false, error: err.message, users: [], total: 0 };
    }
  }

  async _openEventSub(gen) {
    if (!this.authInfo || !this.oauthToken || !this.channel) return;
    if (gen !== this.connGen || this.manualStop) return;
    if (!this.broadcasterId) {
      await this._resolveBroadcasterId();
    }
    if (!this.broadcasterId || gen !== this.connGen || this.manualStop) return;
    // EventSub channel.channel_points_custom_reward_redemption.add richiede che l'utente autenticato sia il broadcaster
    if (String(this.authInfo.userId) !== String(this.broadcasterId)) return;

    if (this.eventSubWs) {
      try {
        this.eventSubWs.removeAllListeners();
        this.eventSubWs.terminate();
      } catch (_) {}
      this.eventSubWs = null;
    }

    const esWs = new WebSocket('wss://eventsub.wss.twitch.tv/ws');
    this.eventSubWs = esWs;

    esWs.on('message', async (buf) => {
      if (this.eventSubWs !== esWs || gen !== this.connGen || this.manualStop) return;
      try {
        const msg = JSON.parse(buf.toString('utf8'));
        const msgType = msg && msg.metadata ? msg.metadata.message_type : '';
        if (msgType === 'session_welcome') {
          const sessionId = msg.payload && msg.payload.session ? msg.payload.session.id : '';
          if (!sessionId) return;
          const subRes = await this._helixFetch('https://api.twitch.tv/helix/eventsub/subscriptions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'channel.channel_points_custom_reward_redemption.add',
              version: '1',
              condition: { broadcaster_user_id: String(this.broadcasterId) },
              transport: { method: 'websocket', session_id: sessionId }
            })
          });
          if (!subRes.ok) {
            // Se manca lo scope channel:read:redemptions, chiudi pulito così resta attivo il fallback IRC
            try { esWs.removeAllListeners(); esWs.terminate(); } catch (_) {}
            if (this.eventSubWs === esWs) this.eventSubWs = null;
          }
        } else if (msgType === 'notification') {
          const ev = msg.payload && msg.payload.event ? msg.payload.event : null;
          if (!ev) return;
          const rewardTitle = ev.reward && ev.reward.title ? String(ev.reward.title) : 'Ricompensa Punti Canale';
          const cost = ev.reward && ev.reward.cost ? ` (${ev.reward.cost} pt)` : '';
          this.emitEvent({
            kind: 'feed',
            platform: 'twitch',
            feedType: 'gift',
            tag: '🎁 Ricompensa',
            username: ev.user_name || ev.user_login || 'Viewer',
            actionText: 'ha riscattato',
            amountLabel: rewardTitle + cost,
            message: ev.user_input || ''
          });
        }
      } catch (_) {}
    });

    esWs.on('close', () => {
      if (this.eventSubWs === esWs) this.eventSubWs = null;
    });
    esWs.on('error', () => {
      if (this.eventSubWs === esWs) this.eventSubWs = null;
    });
  }

  disconnect() {
    this.manualStop = true;
    this.connGen += 1;
    this.channel = '';
    this.authInfo = null;
    this.broadcasterId = '';
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.eventSubWs) {
      const oldEs = this.eventSubWs;
      this.eventSubWs = null;
      try {
        oldEs.removeAllListeners();
        oldEs.terminate();
      } catch (_) {}
    }
    if (this.ws) {
      const oldWs = this.ws;
      this.ws = null;
      try {
        oldWs.removeAllListeners();
        oldWs.terminate();
      } catch (_) {}
    }
  }
}

module.exports = { TwitchConnector };
