const { execFile } = require('child_process');

// Filtra font illeggibili: simboli, icone, dingbats, emoji, barcode, scritture antiche/non latine e varianti interne troncate
const UNREADABLE_FONT_REGEX =
  /(wingding|webding|dingbat|symbol|marlett|mdl2|fluent icons|emoji|barcode|ornament|braille|music|math|outlook|specialty|zwadobef|fontawesome|icomoon|material icon|gothic|mincho|meiryo|mingliu|simsun|simhei|fangsong|kaiti|jhenghei|yahei|malgun|batang|gulim|dotum|gungsuh|himalaya|tai lue|tai le|phagspa|yi baiti|mongolian|myanmar|khmer|lao |javanese|leelawadee|ebrima|gadugi|nirmala|sylfaen|gautami|latha|mangal|raavi|shruti|tunga|vrinda|kalinga|kartika|estrangelo|mv boli|nyala|plantagenet|shonar|utsaah|kokila|aparajita|iskoola|dokchampa|daunpenh|moolboran|sakkal|arabic|aharoni|david|frankruehl|gisha|levenim|miriam|narkisim|rod|dengxian|ud digi|biz ud|yu gothic|vani|mt extra|hololens|sans serif collection|segoe ui historic|segoe ui variable|dfkaisho|dfpop|hebrew|cyrillic only)/i;

let cachedFonts = null;
let loadingPromise = null;

function filterReadableFonts(rawList) {
  const seen = new Set();
  const out = [];
  for (const name of rawList) {
    const clean = String(name || '').trim();
    if (!clean || clean.startsWith('@')) continue;
    if (UNREADABLE_FONT_REGEX.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
}

function getSystemFonts() {
  if (Array.isArray(cachedFonts)) {
    return Promise.resolve(cachedFonts);
  }
  if (loadingPromise) {
    return loadingPromise;
  }

  loadingPromise = new Promise((resolve) => {
    if (process.platform !== 'win32') {
      cachedFonts = ['Arial', 'Georgia', 'Trebuchet MS', 'Verdana', 'Courier New'];
      resolve(cachedFonts);
      return;
    }

    const psScript =
      'Add-Type -AssemblyName System.Drawing; ' +
      '(New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }';

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 10000, maxBuffer: 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          cachedFonts = ['Arial', 'Bahnschrift', 'Calibri', 'Consolas', 'Georgia', 'Impact', 'Segoe UI', 'Trebuchet MS', 'Verdana'];
          resolve(cachedFonts);
          return;
        }
        const lines = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        cachedFonts = filterReadableFonts(lines);
        resolve(cachedFonts);
      }
    );
  });

  return loadingPromise;
}

module.exports = { getSystemFonts };
