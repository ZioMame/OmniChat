function normalizeTikTokUsername(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  // Supporta link completi tipo https://www.tiktok.com/@utente/live?foo=bar
  const urlMatch = s.match(/tiktok\.com\/@([^/?#\s]+)/i);
  if (urlMatch && urlMatch[1]) {
    s = urlMatch[1];
  } else {
    s = s.replace(/^@+/, '').split(/[/?#\s]/)[0];
  }
  return s.trim();
}

function extractTikTokUser(data) {
  const user = (data && data.user) || data || {};
  const identity = (data && data.userIdentity) || {};
  const attr = user.userAttr || {};
  const subInfo = user.subscribeInfo || {};

  const username =
    user.displayId ||
    user.uniqueId ||
    (data && data.uniqueId) ||
    user.nickname ||
    (data && data.nickname) ||
    'TikTok User';
  const displayName =
    user.nickname ||
    (data && data.nickname) ||
    user.displayId ||
    user.uniqueId ||
    (data && data.uniqueId) ||
    'TikTok User';

  const roles = [];
  if (identity.isAnchor) roles.push('broadcaster');
  if (
    identity.isModeratorOfAnchor ||
    attr.isAdmin ||
    attr.isSuperAdmin ||
    attr.isChannelAdmin ||
    user.isModerator ||
    (data && data.isModerator)
  ) {
    roles.push('mod');
  }
  if (
    identity.isSubscriberOfAnchor ||
    subInfo.isSubscribedToAnchor ||
    subInfo.isSubscribe ||
    user.isSubscriber ||
    (data && data.isSubscriber)
  ) {
    roles.push('sub');
  }

  return { username, displayName, roles };
}

class TikTokConnector {
  constructor(emitEvent, setStatus, onViewers, onMemberJoin) {
    this.emitEvent = emitEvent;
    this.setStatus = setStatus;
    this.onViewers = typeof onViewers === 'function' ? onViewers : null;
    this.onMemberJoin = typeof onMemberJoin === 'function' ? onMemberJoin : null;
    this.connection = null;
    this.username = '';
    this.signApiKey = '';
    this.retryTimer = null;
    this.manualStop = false;
    this.sessionSeq = 0;
    this.seenMsgIds = new Set();
  }

  _markSeen(msgId) {
    const id = msgId ? String(msgId) : '';
    if (!id || id === '0') return false;
    if (this.seenMsgIds.has(id)) return true;
    this.seenMsgIds.add(id);
    if (this.seenMsgIds.size > 400) {
      const first = this.seenMsgIds.values().next().value;
      if (first !== undefined) this.seenMsgIds.delete(first);
    }
    return false;
  }

  connect(usernameRaw, signApiKeyRaw) {
    this.disconnect();
    const clean = normalizeTikTokUsername(usernameRaw);
    if (!clean) {
      this.setStatus('tiktok', null, null);
      return;
    }

    this.username = clean;
    this.signApiKey = String(signApiKeyRaw || '').trim();
    this.manualStop = false;
    this.seenMsgIds.clear();
    this._start();
  }

  async _start() {
    if (!this.username || this.manualStop) return;
    const mySeq = ++this.sessionSeq;
    this.setStatus('tiktok', `TikTok @${this.username}...`, 'wait');

    let mod = null;
    let ConnectorClass = null;
    try {
      mod = await import('tiktok-live-connector');
      ConnectorClass =
        mod.TikTokLiveConnection ||
        mod.WebcastPushConnection ||
        (mod.default && (mod.default.TikTokLiveConnection || mod.default.WebcastPushConnection));
    } catch (err) {
      console.warn('[TikTokConnector] Modulo tiktok-live-connector mancante:', err.message);
      if (mySeq === this.sessionSeq && !this.manualStop) {
        this.setStatus('tiktok', 'TikTok: errore caricamento', 'err');
      }
      return;
    }

    if (mySeq !== this.sessionSeq || this.manualStop) return;

    // Aggiorna SignConfig (opzionale: funziona anche senza API key!)
    const SignConfig = mod.SignConfig || (mod.default && mod.default.SignConfig);
    if (SignConfig) {
      const targetKey = this.signApiKey || undefined;
      if (SignConfig.apiKey !== targetKey) {
        SignConfig.apiKey = targetKey;
        SignConfig.cachedInstance = undefined;
      }
    }

    // IMPORTANTE: enableExtendedGiftInfo DEVE restare false in v2.5+ perché l'endpoint
    // fetchWebcastSignature di EulerStream richiede un piano Business e fa fallire connect().
    const connOptions = {
      processInitialData: true,
      fetchRoomInfoOnConnect: true,
      enableExtendedGiftInfo: false
    };
    if (this.signApiKey) {
      connOptions.signApiKey = this.signApiKey;
    }

    const conn = new ConnectorClass(this.username, connOptions);
    this.connection = conn;

    const isStale = () => this.manualStop || mySeq !== this.sessionSeq || this.connection !== conn;

    conn.on('chat', (data) => {
      if (isStale() || !data) return;
      const msgId = data.common && data.common.msgId;
      if (this._markSeen(msgId)) return;

      // In tiktok-live-proto/v3 il testo è in data.content (fallback data.comment per v1/v2)
      const text = String(data.content || data.comment || '').trim();
      if (!text) return;

      const { username, displayName, roles } = extractTikTokUser(data);
      this.emitEvent({
        kind: 'chat',
        platform: 'tiktok',
        msgId: msgId ? `tt-${msgId}` : undefined,
        username,
        displayName,
        text,
        roles
      });
    });

    conn.on('gift', (data) => {
      if (isStale() || !data) return;
      const giftObj = data.gift || data.giftDetails || data.extendedGiftInfo || {};
      const giftType =
        giftObj.type != null
          ? giftObj.type
          : data.giftDetails && data.giftDetails.giftType != null
            ? data.giftDetails.giftType
            : data.giftType;

      // Per regali streakable (type === 1) aspetta la fine dello streak (repeatEnd === 1 / true)
      if (giftType === 1 && !data.repeatEnd) return;

      const msgId = data.common && data.common.msgId;
      if (this._markSeen(msgId)) return;

      const { displayName } = extractTikTokUser(data);
      const count = Number(data.repeatCount || data.comboCount || 1);
      const diamondUnit = Number(giftObj.diamondCount || data.diamondCount || 0);
      const diamonds = diamondUnit * count;
      const giftName =
        giftObj.name ||
        giftObj.giftName ||
        data.giftName ||
        (data.giftId ? `Regalo #${data.giftId}` : 'un regalo');

      this.emitEvent({
        kind: 'feed',
        platform: 'tiktok',
        feedType: 'gift',
        tag: 'TikTok Gift',
        username: displayName,
        actionText: `ha inviato ${giftName}`,
        amountLabel: `x${count}${diamonds > 0 ? ` (${diamonds} 💎)` : ''}`
      });
    });

    conn.on('follow', (data) => {
      if (isStale() || !data) return;
      const msgId = data.common && data.common.msgId;
      if (this._markSeen(msgId)) return;
      const { displayName } = extractTikTokUser(data);
      this.emitEvent({
        kind: 'feed',
        platform: 'tiktok',
        feedType: 'follow',
        username: displayName,
        actionText: 'ha iniziato a seguirti su TikTok!'
      });
    });

    conn.on('share', (data) => {
      if (isStale() || !data) return;
      const msgId = data.common && data.common.msgId;
      if (this._markSeen(msgId)) return;
      const { displayName } = extractTikTokUser(data);
      this.emitEvent({
        kind: 'feed',
        platform: 'tiktok',
        feedType: 'like',
        tag: 'Share TikTok',
        username: displayName,
        actionText: 'ha condiviso la live!'
      });
    });

    conn.on('social', (data) => {
      if (isStale() || !data) return;
      const msgId = data.common && data.common.msgId;
      if (this._markSeen(msgId)) return;
      const { displayName } = extractTikTokUser(data);
      const dt = String(
        (data.common && data.common.displayText && data.common.displayText.key) ||
          data.displayType ||
          ''
      ).toLowerCase();
      const action = String(data.action || '');
      if (dt.includes('follow') || action === '1') {
        this.emitEvent({
          kind: 'feed',
          platform: 'tiktok',
          feedType: 'follow',
          username: displayName,
          actionText: 'ha iniziato a seguirti su TikTok!'
        });
      } else if (dt.includes('share') || action === '3') {
        this.emitEvent({
          kind: 'feed',
          platform: 'tiktok',
          feedType: 'like',
          tag: 'Share TikTok',
          username: displayName,
          actionText: 'ha condiviso la live!'
        });
      }
    });

    const emitSubEvent = (data, label) => {
      if (isStale() || !data) return;
      const msgId = data.common && data.common.msgId;
      if (this._markSeen(msgId)) return;
      const { displayName } = extractTikTokUser(data);
      this.emitEvent({
        kind: 'feed',
        platform: 'tiktok',
        feedType: 'sub',
        tag: label || 'TikTok Sub',
        username: displayName,
        actionText: 'si è abbonato su TikTok!'
      });
    };

    conn.on('subNotify', (data) => emitSubEvent(data, 'TikTok Sub'));
    conn.on('superFan', (data) => emitSubEvent(data, 'Super Fan'));
    conn.on('superFanJoin', (data) => emitSubEvent(data, 'Super Fan'));
    conn.on('subscribe', (data) => emitSubEvent(data, 'TikTok Sub'));

    conn.on('like', (data) => {
      if (isStale() || !data) return;
      const msgId = data.common && data.common.msgId;
      if (this._markSeen(msgId)) return;
      const { displayName } = extractTikTokUser(data);
      const count = Number(data.count || data.likeCount || 1);
      this.emitEvent({
        kind: 'feed',
        platform: 'tiktok',
        feedType: 'like',
        tag: 'Like TikTok',
        username: displayName,
        actionText: `ha inviato ${count} like!`
      });
    });

    conn.on('member', (data) => {
      if (isStale() || !data || !this.onMemberJoin) return;
      const { username, displayName, roles } = extractTikTokUser(data);
      this.onMemberJoin({ username, displayName, roles });
    });

    conn.on('roomUser', (data) => {
      if (isStale() || !data || !this.onViewers) return;
      const count = Number(data.viewerCount != null ? data.viewerCount : data.totalUser);
      if (Number.isFinite(count) && count >= 0) {
        this.onViewers(count);
      }
    });

    conn.on('error', (err) => {
      if (isStale()) return;
      const detail = (err && (err.exception ? err.exception.message : err.message)) || err;
      console.warn('[TikTokConnector] Errore connessione:', detail);
    });

    conn.on('streamEnd', () => {
      if (isStale()) return;
      if (this.onViewers) this.onViewers(null);
      this.setStatus('tiktok', `TikTok @${this.username} (offline)`, 'wait');
      this._scheduleRetry(30000);
    });

    conn.on('disconnected', () => {
      if (isStale()) return;
      if (this.onViewers) this.onViewers(null);
      this.setStatus('tiktok', `TikTok @${this.username} (riconnessione...)`, 'wait');
      this._scheduleRetry(20000);
    });

    try {
      const state = await conn.connect();
      if (!isStale()) {
        this.setStatus('tiktok', `TikTok @${this.username}`, 'ok');
        const initialCount = state && state.roomInfo && state.roomInfo.data ? Number(state.roomInfo.data.user_count) : NaN;
        if (this.onViewers && Number.isFinite(initialCount) && initialCount >= 0) {
          this.onViewers(initialCount);
        }
      }
    } catch (err) {
      if (isStale()) return;
      const errName = (err && err.constructor && err.constructor.name) || 'Error';
      const msg = String((err && err.message) || err || '');
      const low = msg.toLowerCase();
      const nestedErrs =
        err && err.config && Array.isArray(err.config.requestErrs)
          ? err.config.requestErrs.map((e) => String((e && e.message) || e || '')).join(' | ')
          : '';
      const combinedLow = `${low} ${nestedErrs.toLowerCase()}`;

      console.warn(`[TikTokConnector] Connect fallito (${errName}): ${msg}${nestedErrs ? ` [${nestedErrs}]` : ''}`);

      if (
        errName === 'UserOfflineError' ||
        low.includes('offline') ||
        low.includes('not live') ||
        low.includes("isn't online") ||
        low.includes('live has ended')
      ) {
        this.setStatus('tiktok', `TikTok @${this.username} (offline)`, 'wait');
        this._scheduleRetry(25000);
      } else if (combinedLow.includes('user_not_found')) {
        this.setStatus('tiktok', `TikTok @${this.username} (utente non trovato)`, 'err');
        this._scheduleRetry(120000);
      } else if (
        errName === 'SignatureRateLimitError' ||
        low.includes('rate limit') ||
        low.includes('429')
      ) {
        const retrySec = Number(err && err.retryAfter) || 60;
        this.setStatus('tiktok', `TikTok @${this.username} (limite temporaneo)`, 'wait');
        this._scheduleRetry(Math.max(45000, retrySec * 1000));
      } else {
        this.setStatus('tiktok', `TikTok @${this.username} (attesa live)`, 'wait');
        this._scheduleRetry(30000);
      }
    }
  }

  _scheduleRetry(ms) {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (!this.manualStop) this._start();
    }, ms);
  }

  disconnect() {
    this.manualStop = true;
    this.sessionSeq += 1;
    this.username = '';
    if (this.onViewers) this.onViewers(null);
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.connection) {
      const prevConn = this.connection;
      this.connection = null;
      try {
        Promise.resolve(prevConn.disconnect()).catch(() => {});
      } catch (_) {}
    }
  }
}

module.exports = { TikTokConnector };
