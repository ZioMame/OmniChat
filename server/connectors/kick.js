const WebSocket = require('ws');
const crypto = require('crypto');

class KickConnector {
  constructor(emitEvent, setStatus) {
    this.emitEvent = emitEvent;
    this.setStatus = setStatus;
    this.ws = null;
    this.target = '';
    this.chatroomId = '';
    this.broadcasterUserId = null;
    this.oauthToken = '';
    this.clientId = '';
    this.clientSecret = '';
    this.refreshToken = '';
    this.tokenExpiresAt = 0;
    this.onTokenRefreshed = null;
    this.refreshTimer = null;
    this.reconnectTimer = null;
    this.manualStop = false;
    this.connGen = 0;
  }

  canWrite() {
    return Boolean((this.oauthToken || (this.refreshToken && this.clientId && this.clientSecret)) && (this.broadcasterUserId || this.target));
  }

  async connect(channelOrIdRaw, oauthOpts) {
    this.disconnect();
    const gen = ++this.connGen;
    const clean = String(channelOrIdRaw || '')
      .trim()
      .replace(/^@/, '');
    if (typeof oauthOpts === 'string') {
      this.oauthToken = oauthOpts.trim().replace(/^Bearer\s+/i, '');
      this.clientId = '';
      this.clientSecret = '';
      this.refreshToken = '';
      this.tokenExpiresAt = 0;
      this.onTokenRefreshed = null;
    } else if (oauthOpts && typeof oauthOpts === 'object') {
      this.oauthToken = String(oauthOpts.oauthToken || '').trim().replace(/^Bearer\s+/i, '');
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

    if (!clean) {
      this.setStatus('kick', null, null);
      return;
    }

    this.target = clean;
    this.manualStop = false;

    if (this.refreshToken && this.clientId && this.clientSecret) {
      if (!this.oauthToken || !this.tokenExpiresAt || Date.now() > this.tokenExpiresAt - 5 * 60 * 1000) {
        await this.refreshAccessTokenNow();
      }
      this._scheduleAutoRefresh();
    }

    if (/^\d+$/.test(clean)) {
      this.chatroomId = clean;
      this._openSocket(gen);
      return;
    }

    this.setStatus('kick', `Kick ${clean}...`, 'wait');
    const resolved = await this._resolveChannelSlug(clean);
    if (this.manualStop || gen !== this.connGen) return;

    if (!resolved.chatroomId) {
      this.setStatus('kick', 'Kick: inserisci Chatroom ID', 'err');
      return;
    }

    this.chatroomId = resolved.chatroomId;
    this.broadcasterUserId = resolved.userId || null;
    this._openSocket(gen);
  }

  async refreshAccessTokenNow() {
    if (!this.refreshToken || !this.clientId || !this.clientSecret) return false;
    try {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: this.refreshToken
      });
      const res = await fetch('https://id.kick.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (data && data.access_token) {
        this.oauthToken = String(data.access_token).trim();
        if (data.refresh_token) this.refreshToken = String(data.refresh_token).trim();
        const expiresIn = Number(data.expires_in) || 7200;
        this.tokenExpiresAt = Date.now() + expiresIn * 1000;
        if (typeof this.onTokenRefreshed === 'function') {
          this.onTokenRefreshed({
            kickOAuthToken: this.oauthToken,
            kickRefreshToken: this.refreshToken,
            kickTokenExpiresAt: this.tokenExpiresAt
          });
        }
        return true;
      }
    } catch (_) {}
    return false;
  }

  _scheduleAutoRefresh() {
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (!this.refreshToken || !this.clientId || !this.clientSecret || this.manualStop) return;
    const msUntil = this.tokenExpiresAt ? Math.max(60000, this.tokenExpiresAt - Date.now() - 5 * 60 * 1000) : 50 * 60 * 1000;
    this.refreshTimer = setTimeout(async () => {
      if (this.manualStop) return;
      await this.refreshAccessTokenNow();
      this._scheduleAutoRefresh();
    }, Math.min(msUntil, 2 * 60 * 60 * 1000));
  }

  async _resolveChannelSlug(slug) {
    const encoded = encodeURIComponent(slug.toLowerCase());
    const urls = [
      `https://kick.com/api/v2/channels/${encoded}`,
      `https://kick.com/api/v1/channels/${encoded}`
    ];

    for (const url of urls) {
      try {
        const res = await fetch(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          }
        });
        if (!res.ok) continue;
        const data = await res.json();
        if (data && data.chatroom && data.chatroom.id) {
          return {
            chatroomId: String(data.chatroom.id),
            userId: data.user_id || (data.user && data.user.id) || null
          };
        }
      } catch (_) {}
    }
    return { chatroomId: '', userId: null };
  }

  async _ensureBroadcasterUserId() {
    if (this.broadcasterUserId) return this.broadcasterUserId;
    if (!this.oauthToken) return null;
    try {
      const url = this.target && !/^\d+$/.test(this.target)
        ? `https://api.kick.com/public/v1/channels?slug=${encodeURIComponent(this.target.toLowerCase())}`
        : 'https://api.kick.com/public/v1/channels';
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.oauthToken}`, Accept: 'application/json' }
      });
      if (res.ok) {
        const json = await res.json();
        const ch = Array.isArray(json.data) ? json.data[0] : json.data;
        if (ch && ch.broadcaster_user_id) {
          this.broadcasterUserId = Number(ch.broadcaster_user_id);
          return this.broadcasterUserId;
        }
      }
    } catch (_) {}
    return null;
  }

  async sendMessage(text) {
    const clean = String(text || '').trim();
    if (!clean) return { ok: false, error: 'Messaggio vuoto' };
    if (!this.oauthToken) return { ok: false, error: 'Inserisci Kick API Token in ⚙' };

    const broadcasterId = await this._ensureBroadcasterUserId();
    const body = { content: clean, type: 'user' };
    if (broadcasterId) body.broadcaster_user_id = Number(broadcasterId);

    const res = await fetch('https://api.kick.com/public/v1/chat', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.oauthToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      return { ok: false, error: `Kick send HTTP ${res.status} ${errTxt.slice(0, 80)}` };
    }
    return { ok: true };
  }

  async moderate(action, payload = {}) {
    if (!this.oauthToken) return { ok: false, error: 'Inserisci Kick API Token in ⚙' };
    const broadcasterId = await this._ensureBroadcasterUserId();
    if (!broadcasterId) return { ok: false, error: 'Broadcaster ID Kick non trovato' };

    if (action === 'timeout' || action === 'ban') {
      if (!payload.userId) return { ok: false, error: 'User ID Kick mancante' };
      const body = {
        broadcaster_user_id: Number(broadcasterId),
        user_id: Number(payload.userId),
        reason: action === 'timeout' ? 'Timeout da OmniChat' : 'Ban da OmniChat'
      };
      if (action === 'timeout') {
        body.duration = Math.max(1, Math.round((Number(payload.duration) || 600) / 60)); // Kick usa minuti
      }

      const res = await fetch('https://api.kick.com/public/v1/moderation/bans', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.oauthToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        return { ok: false, error: `Kick ${action} HTTP ${res.status}` };
      }
      return { ok: true };
    }

    return { ok: false, error: 'Elimina singolo messaggio non esposto da Kick API (usa Timeout/Ban)' };
  }

  async getStreamInfo() {
    if (this.oauthToken) {
      try {
        const url =
          this.target && !/^\d+$/.test(this.target)
            ? `https://api.kick.com/public/v1/channels?slug=${encodeURIComponent(this.target.toLowerCase())}`
            : 'https://api.kick.com/public/v1/channels';
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${this.oauthToken}`, Accept: 'application/json' }
        });
        if (res.ok) {
          const json = await res.json();
          const ch = Array.isArray(json.data) ? json.data[0] : json.data;
          if (ch) {
            return {
              ok: true,
              title: ch.stream_title || '',
              gameName: (ch.category && ch.category.name) || '',
              gameId: (ch.category && ch.category.id) ? String(ch.category.id) : ''
            };
          }
        }
      } catch (_) {}
    }

    if (this.target && !/^\d+$/.test(this.target)) {
      try {
        const res = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(this.target.toLowerCase())}`, {
          headers: {
            Accept: 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          }
        });
        if (res.ok) {
          const data = await res.json();
          const ls = data && data.livestream;
          if (ls) {
            const cat = Array.isArray(ls.categories) && ls.categories[0] ? ls.categories[0] : null;
            return {
              ok: true,
              title: ls.session_title || '',
              gameName: (cat && cat.name) || '',
              gameId: (cat && cat.id) ? String(cat.id) : ''
            };
          }
        }
      } catch (_) {}
    }

    return { ok: false, error: 'Inserisci Kick API Token in ⚙' };
  }

  async searchGames(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    try {
      const headers = { Accept: 'application/json' };
      if (this.oauthToken) headers.Authorization = `Bearer ${this.oauthToken}`;
      const res = await fetch(`https://api.kick.com/public/v1/categories?q=${encodeURIComponent(q)}`, {
        headers
      });
      if (!res.ok) return [];
      const json = await res.json();
      const list = Array.isArray(json.data) ? json.data : [];
      return list.slice(0, 8).map((c) => ({
        id: String(c.id),
        name: String(c.name || '')
      }));
    } catch (_) {
      return [];
    }
  }

  async updateStreamInfo({ title, gameName } = {}) {
    if (!this.oauthToken) {
      return { ok: false, error: 'Inserisci Kick API Token in ⚙' };
    }

    const body = {};
    if (title != null && String(title).trim()) {
      body.stream_title = String(title).trim();
    }

    const cleanGame = String(gameName || '').trim();
    if (cleanGame) {
      const cats = await this.searchGames(cleanGame);
      if (cats.length > 0) {
        const exact = cats.find((c) => c.name.toLowerCase() === cleanGame.toLowerCase());
        const picked = exact || cats[0];
        if (picked && picked.id) {
          body.category_id = Number(picked.id);
        }
      }
    }

    if (Object.keys(body).length === 0) {
      return { ok: false, error: 'Inserisci un titolo o un gioco' };
    }

    try {
      const res = await fetch('https://api.kick.com/public/v1/channels', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${this.oauthToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(body)
      });
      if (res.status === 401 || res.status === 403) {
        return { ok: false, error: 'Permesso mancante su Kick API Token (serve scope channel:write)' };
      }
      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        return { ok: false, error: `Kick HTTP ${res.status} ${errTxt.slice(0, 80)}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async getViewerCount() {
    if (!this.target) return null;
    if (this.oauthToken) {
      try {
        const url =
          !/^\d+$/.test(this.target)
            ? `https://api.kick.com/public/v1/channels?slug=${encodeURIComponent(this.target.toLowerCase())}`
            : 'https://api.kick.com/public/v1/channels';
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${this.oauthToken}`, Accept: 'application/json' }
        });
        if (res.ok) {
          const json = await res.json();
          const ch = Array.isArray(json.data) ? json.data[0] : json.data;
          if (ch && ch.stream && ch.stream.is_live) {
            const n = Number(ch.stream.viewer_count);
            return Number.isFinite(n) ? n : 0;
          }
          if (ch && ch.stream && ch.stream.is_live === false) return null;
        }
      } catch (_) {}
    }

    if (!/^\d+$/.test(this.target)) {
      try {
        const res = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(this.target.toLowerCase())}`, {
          headers: {
            Accept: 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          }
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.livestream && data.livestream.is_live) {
            const n = Number(data.livestream.viewer_count);
            return Number.isFinite(n) ? n : 0;
          }
        }
      } catch (_) {}
    }

    return null;
  }

  async _openSocket(gen) {
    const activeGen = gen != null ? gen : this.connGen;
    if (!this.chatroomId || this.manualStop || activeGen !== this.connGen) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.terminate();
      } catch (_) {}
      this.ws = null;
    }
    let token = '';
    try {
      const clientId = crypto.randomUUID ? crypto.randomUUID() : `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, '0')}`;
      const authRes = await fetch('https://web.kick.com/api/v1/realtime/auth/connection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        },
        body: JSON.stringify({ client_id: clientId })
      });
      if (authRes.ok) {
        const authJson = await authRes.json();
        token = authJson && authJson.data && authJson.data.token ? String(authJson.data.token) : '';
      }
    } catch (_) {}

    if (this.manualStop || activeGen !== this.connGen) return;
    if (!token) {
      this.setStatus('kick', `Kick #${this.target}`, 'err');
      this.reconnectTimer = setTimeout(() => this._openSocket(activeGen), 6000);
      return;
    }

    const wsUrl = 'wss://realtime.us-east-1.platform.kick.com/connection/websocket';
    const ws = new WebSocket(wsUrl, { headers: { Origin: 'https://kick.com' } });
    this.ws = ws;

    ws.on('open', () => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) {
        try { ws.terminate(); } catch (_) {}
        return;
      }
      ws.send(JSON.stringify({ connect: { token, name: 'js' }, id: 1 }));
    });

    ws.on('message', (buf) => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) return;
      const lines = buf.toString('utf8').split('\n');
      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) continue;
        try {
          const frame = JSON.parse(trimmed);
          // Rispondi al ping di Centrifugo ({}) con pong ({}) per tenere la connessione sempre viva
          if (Object.keys(frame).length === 0) {
            try { ws.send('{}'); } catch (_) {}
            continue;
          }
          if (frame.id === 1 && frame.connect) {
            ws.send(
              JSON.stringify({
                subscribe: { channel: `chatrooms.${this.chatroomId}.v2` },
                id: 2
              })
            );
            const suffix = this.oauthToken ? ' (Scrittura/Mod)' : '';
            this.setStatus('kick', `Kick #${this.target}${suffix}`, 'ok');
            continue;
          }
          const msg = frame.push && frame.push.pub ? frame.push.pub.data : null;
          if (!msg || !msg.event || !msg.data) continue;
          const payload = typeof msg.data === 'string' ? JSON.parse(msg.data) : msg.data;

          if (msg.event === 'App\\Events\\ChatMessageEvent') {
            const sender = payload.sender || {};
            const identity = sender.identity || {};
            const roles = [];
            if (Array.isArray(identity.badges)) {
              identity.badges.forEach((b) => {
                if (b.type) roles.push(b.type);
              });
            }
            this.emitEvent({
              kind: 'chat',
              platform: 'kick',
              username: sender.slug || sender.username,
              displayName: sender.username,
              color: identity.color || '',
              text: payload.content || '',
              roles,
              msgId: payload.id,
              userId: sender.id
            });
          } else if (msg.event === 'App\\Events\\SubscriptionEvent') {
            this.emitEvent({
              kind: 'feed',
              platform: 'kick',
              feedType: 'sub',
              tag: 'Kick Sub',
              username: payload.username || 'Kick Viewer',
              actionText: 'si è abbonato su Kick!',
              amountLabel: payload.months ? `${payload.months} mesi` : ''
            });
          } else if (msg.event === 'App\\Events\\GiftedSubscriptionsEvent') {
            const count = Array.isArray(payload.gifted_usernames) ? payload.gifted_usernames.length : 1;
            this.emitEvent({
              kind: 'feed',
              platform: 'kick',
              feedType: 'sub',
              tag: 'Kick Gifted',
              username: payload.gifter_username || 'Kick Viewer',
              actionText: 'ha regalato abbonamenti su Kick!',
              amountLabel: `${count} Sub`
            });
          }
        } catch (_) {}
      }
    });

    ws.on('error', () => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) return;
      this.setStatus('kick', `Kick #${this.target}`, 'err');
    });

    ws.on('close', () => {
      if (this.ws !== ws || activeGen !== this.connGen || this.manualStop) return;
      this.ws = null;
      this.setStatus('kick', `Kick #${this.target}`, 'err');
      this.reconnectTimer = setTimeout(() => this._openSocket(activeGen), 6000);
    });
  }

  disconnect() {
    this.manualStop = true;
    this.connGen += 1;
    this.target = '';
    this.chatroomId = '';
    this.broadcasterUserId = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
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

module.exports = { KickConnector };
