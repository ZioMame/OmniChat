const fs = require('fs');
const path = require('path');

const DEFAULT_CONFIG = {
  uiStyle: 'obsidian',
  theme: 'neon-cyber',
  animationStyle: 'slide',
  layoutDirection: 'bottom-up',
  alignMessages: 'left',
  density: 'normal',
  fontSize: 14,
  maxMessages: 100,
  showPlatformBadge: true,
  overlayDotOnly: true,
  showViewerBar: true,
  showViewersInOverlay: false,
  showViewerBreakdown: true,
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
  // Suoni notifica Chat & Feed (v2.6 — supporta file MP3/WAV personalizzati!)
  soundChat: 'none',
  soundFeed: 'none',
  soundVolume: 75,
  soundOutput: 'desktop',
  // Lettore Vocale TTS Multipiattaforma (v3.3)
  ttsEnabled: false,
  ttsReadChat: true,
  ttsReadFeed: true,
  ttsReadUsername: true,
  ttsTwitch: true,
  ttsYoutube: true,
  ttsKick: true,
  ttsTiktok: true,
  ttsVoice: 'edge:it-IT-IsabellaNeural',
  ttsRate: 1.0,
  ttsVolume: 85,
  ttsOutput: 'desktop',
  sendTarget: 'all',
  // Connessioni dirette (vuote di default così l'app è condivisibile con chiunque)
  twitchChannel: '',
  kickChannel: '',
  tiktokUsername: '',
  tiktokSignApiKey: '',
  ytApiKey: '',
  ytTarget: '',
  seJwt: '',
  // Token opzionali per scrittura in chat e moderazione (v2.0+)
  twitchOAuthToken: '',
  twitchClientId: '',
  twitchClientSecret: '',
  twitchRefreshToken: '',
  twitchTokenExpiresAt: 0,
  youtubeOAuthToken: '',
  ytClientId: '',
  ytClientSecret: '',
  ytRefreshToken: '',
  ytTokenExpiresAt: 0,
  kickOAuthToken: '',
  kickClientId: '',
  kickClientSecret: '',
  kickRefreshToken: '',
  kickTokenExpiresAt: 0,
  showChatComposer: true,
  // Tema custom
  customBg: 'rgba(18, 22, 36, 0.88)',
  customBorder: '#38bdf8',
  customText: '#f8fafc',
  customFeedBg: 'rgba(56, 189, 248, 0.22)',
  customRadius: 12,
  demoMode: false
};

class ConfigStore {
  constructor(dataDir) {
    this.filePath = path.join(dataDir, 'omnichat-config.json');
    this.config = this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        return Object.assign({}, DEFAULT_CONFIG, JSON.parse(raw));
      }
    } catch (err) {
      console.warn('[ConfigStore] Errore lettura config:', err.message);
    }
    return Object.assign({}, DEFAULT_CONFIG);
  }

  get() {
    return Object.assign({}, this.config);
  }

  update(patch) {
    if (!patch || typeof patch !== 'object') return this.get();
    this.config = Object.assign({}, this.config, patch);
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.config, null, 2), 'utf8');
    } catch (err) {
      console.warn('[ConfigStore] Errore salvataggio config:', err.message);
    }
    return this.get();
  }
}

module.exports = { ConfigStore, DEFAULT_CONFIG };
