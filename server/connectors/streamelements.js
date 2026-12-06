const io = require('socket.io-client');

class StreamElementsConnector {
  constructor(emitEvent, setStatus) {
    this.emitEvent = emitEvent;
    this.setStatus = setStatus;
    this.sockets = [];
  }

  connect(jwtInput) {
    this.disconnect();
    const tokens = String(jwtInput || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) {
      this.setStatus('se', null, null);
      return;
    }

    let authedCount = 0;
    this.setStatus('se', 'StreamElements', 'wait');

    const handleEvent = (ev) => {
      if (!ev) return;
      const rawType = ev.type || (ev.listener ? ev.listener.replace('-latest', '') : '');
      const d = ev.data || ev.event || ev;
      const provider = ev.provider || d.provider || d.service || 'twitch';
      const name = d.displayName || d.username || d.name || d.sender || 'Viewer';

      if (rawType === 'message' || ev.listener === 'message') {
        this.emitEvent({
          kind: 'chat',
          platform: provider,
          username: d.nick || d.username || name,
          displayName: name,
          color: d.displayColor || d.color || '',
          text: d.text || d.message || '',
          emotes: d.emotes || [],
          badges: d.badges || []
        });
        return;
      }

      if (rawType === 'follow' || rawType === 'follower') {
        this.emitEvent({
          kind: 'feed',
          platform: provider,
          feedType: 'follow',
          username: name,
          actionText: 'ha iniziato a seguirti!'
        });
      } else if (rawType === 'subscriber' || rawType === 'sponsor' || rawType === 'member') {
        const isGifted = Boolean(d.gifted || d.bulkGifted);
        const amount = d.amount || 1;
        this.emitEvent({
          kind: 'feed',
          platform: provider,
          feedType: 'sub',
          tag: provider === 'youtube' ? 'YouTube Member' : isGifted ? 'Sub Regalo' : 'Abbonamento',
          username: d.bulkGifted ? d.sender || name : name,
          actionText: d.bulkGifted
            ? `ha regalato ${amount} abbonamenti!`
            : isGifted
              ? `ha ricevuto un abbonamento regalato${d.sender ? ` da ${d.sender}` : ''}!`
              : amount > 1
                ? `si è riabbonato per ${amount} mesi!`
                : 'si è appena abbonato!',
          amountLabel: d.tier ? `Tier ${String(d.tier).replace('000', '')}` : '',
          message: d.message || ''
        });
      } else if (rawType === 'tip') {
        this.emitEvent({
          kind: 'feed',
          platform: provider,
          feedType: 'tip',
          username: name,
          actionText: 'ha inviato una donazione',
          amountLabel: `${d.amount != null ? d.amount : ''} ${d.currency || '€'}`.trim(),
          message: d.message || ''
        });
      } else if (rawType === 'cheer') {
        this.emitEvent({
          kind: 'feed',
          platform: provider,
          feedType: 'cheer',
          username: name,
          actionText: 'ha inviato',
          amountLabel: `${d.amount || 100} Bits`,
          message: d.message || ''
        });
      } else if (rawType === 'superchat') {
        this.emitEvent({
          kind: 'feed',
          platform: 'youtube',
          feedType: 'superchat',
          username: name,
          actionText: 'ha inviato una SuperChat',
          amountLabel: d.amount ? `${d.amount} ${d.currency || '€'}` : '',
          message: d.message || ''
        });
      } else if (rawType === 'raid' || rawType === 'host') {
        this.emitEvent({
          kind: 'feed',
          platform: provider,
          feedType: 'raid',
          username: name,
          actionText: 'sta facendo un raid con',
          amountLabel: `${d.amount || 1} spettatori!`
        });
      } else if (rawType === 'redemption') {
        this.emitEvent({
          kind: 'feed',
          platform: provider,
          feedType: 'gift',
          tag: '🎁 Ricompensa',
          username: name,
          actionText: 'ha riscattato',
          amountLabel: String(d.redemption || d.item || d.title || 'Ricompensa Punti Canale'),
          message: d.message || ''
        });
      }
    };

    tokens.forEach((token) => {
      const socket = io('https://realtime.streamelements.com', {
        transports: ['websocket']
      });
      this.sockets.push(socket);

      socket.on('connect', () => {
        socket.emit('authenticate', { method: 'jwt', token });
      });

      socket.on('authenticated', () => {
        authedCount++;
        this.setStatus(
          'se',
          tokens.length > 1 ? `StreamElements (${authedCount}/${tokens.length})` : 'StreamElements',
          'ok'
        );
      });

      socket.on('unauthorized', () => {
        this.setStatus('se', 'SE Token Errato', 'err');
      });

      socket.on('disconnect', () => {
        if (authedCount > 0) authedCount--;
        this.setStatus('se', 'StreamElements', authedCount > 0 ? 'ok' : 'err');
      });

      socket.on('event', handleEvent);
      socket.on('event:test', handleEvent);
      socket.on('message', (msg) => {
        handleEvent({ type: 'message', data: msg && msg.data ? msg.data : msg, provider: msg && msg.provider });
      });
    });
  }

  disconnect() {
    this.sockets.forEach((s) => {
      try {
        s.disconnect();
      } catch (_) {}
    });
    this.sockets = [];
  }
}

module.exports = { StreamElementsConnector };
