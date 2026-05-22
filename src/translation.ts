import * as https from 'https';
import * as vscode from 'vscode';

export interface Language {
  code: string;
  name: string;
  nativeName: string;
  flag: string;
  isoCode: string;
}

export interface Provider {
  id: string;
  name: string;
  description: string;
  requiresKey: boolean;
}

export const LANGUAGES: Language[] = [
  { code: 'ja', name: 'Japanese', nativeName: '日本語', flag: '🇯🇵', isoCode: 'JA' },
  { code: 'auto', name: 'Auto Detect', nativeName: '自動検出', flag: '🌐', isoCode: 'AUTO' },
  { code: 'en', name: 'English', nativeName: 'English', flag: '🇺🇸', isoCode: 'EN' },
  { code: 'ko', name: 'Korean', nativeName: '한국어', flag: '🇰🇷', isoCode: 'KR' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', flag: '🇪🇸', isoCode: 'ES' },
  { code: 'fr', name: 'French', nativeName: 'Français', flag: '🇫🇷', isoCode: 'FR' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', flag: '🇩🇪', isoCode: 'DE' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano', flag: '🇮🇹', isoCode: 'IT' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', flag: '🇵🇹', isoCode: 'PT' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', flag: '🇷🇺', isoCode: 'RU' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt', flag: '🇻🇳', isoCode: 'VI' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย', flag: '🇹🇭', isoCode: 'TH' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', flag: '🇮🇩', isoCode: 'ID' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', flag: '🇸🇦', isoCode: 'AR' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', flag: '🇮🇳', isoCode: 'HI' },
];

export const PROVIDERS: Provider[] = [
  { id: 'google', name: 'Google Translate', description: 'Google Translate (Free, no API key required)', requiresKey: false },
  { id: 'google-cloud', name: 'Google Cloud', description: 'Google Cloud Translate (API key required)', requiresKey: true },
  { id: 'azure', name: 'Azure', description: 'Azure Translator (API key required)', requiresKey: true },
  { id: 'deepl', name: 'DeepL', description: 'DeepL (High accuracy, API key required)', requiresKey: true },
  { id: 'gemini', name: 'Gemini', description: 'Gemini AI (High quality, API key required)', requiresKey: true },
  { id: 'papago', name: 'Papago', description: 'Naver Papago (API key required)', requiresKey: true },
  { id: 'global', name: 'global', description: 'Global Translate (API key required)', requiresKey: true },
];

export function getLanguageCode(settingValue: string, fallback = 'ja'): string {
  if (!settingValue) return fallback;
  const lang = LANGUAGES.find(l => `${l.name} (${l.nativeName})` === settingValue || l.code === settingValue);
  return lang ? lang.code : fallback;
}

export function getEngineId(settingValue: string, fallback = 'azure'): string {
  if (!settingValue) return fallback;
  const provider = PROVIDERS.find(p => p.name === settingValue || p.id === settingValue);
  return provider ? provider.id : fallback;
}


function httpsGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve(data));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

function httpsPost(
  hostname: string,
  path: string,
  body: string,
  extraHeaders: Record<string, string>
): Promise<string> {
  return new Promise((resolve, reject) => {
    const options: https.RequestOptions = {
      hostname,
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        ...extraHeaders,
      },
    };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

export function detectLanguageHeuristic(text: string): string {
  // Hiragana or Katakana -> ja
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(text)) {
    return 'ja';
  }
  // Hangul (Korean) -> ko
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(text)) {
    return 'ko';
  }
  // Chinese characters -> ja
  if (/[\u4E00-\u9FFF]/.test(text)) {
    return 'ja';
  }
  // Cyrillic -> ru
  if (/[\u0400-\u04FF]/.test(text)) {
    return 'ru';
  }
  // Otherwise default to English 'en'
  return 'en';
}

export async function translate(
  text: string,
  from: string,
  to: string,
  _context: vscode.ExtensionContext
): Promise<{ text: string; detectedSourceLang?: string }> {
  const config = vscode.workspace.getConfiguration('flashTranslate');
  const engineSetting = config.get<string>('engine', 'Azure');
  const engine = getEngineId(engineSetting, 'azure');

  switch (engine) {
    case 'deepl': {
      const apiKey = config.get<string>('deeplApiKey', '');
      if (!apiKey) {
        throw new Error('DeepL API Key is not configured (Settings → Flash Translate → DeepL API Key)');
      }
      return translateWithDeepL(text, from, to, apiKey);
    }
    case 'gemini': {
      const apiKey = config.get<string>('geminiApiKey', '');
      if (!apiKey) {
        throw new Error('Gemini API Key is not configured (Settings → Flash Translate → Gemini API Key)');
      }
      return translateWithGemini(text, to, apiKey);
    }
    case 'google-cloud':
      throw new Error('Google Cloud Translate is not implemented yet. Please switch to Google Translate, DeepL, or Gemini in Settings.');
    case 'azure':
      throw new Error('Azure Translator is not implemented yet. Please switch to Google Translate, DeepL, or Gemini in Settings.');
    case 'papago':
      throw new Error('Naver Papago is not implemented yet. Please switch to Google Translate, DeepL, or Gemini in Settings.');
    case 'global':
      throw new Error('Global Translate is not implemented yet. Please switch to Google Translate, DeepL, or Gemini in Settings.');
    default:
      return translateWithGoogle(text, from, to);
  }
}

async function translateWithGoogle(text: string, from: string, to: string): Promise<{ text: string; detectedSourceLang?: string }> {
  const url =
    `https://translate.googleapis.com/translate_a/single` +
    `?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t` +
    `&q=${encodeURIComponent(text)}`;

  const raw = await httpsGet(url);
  const data = JSON.parse(raw);

  const parts: string[] = [];
  if (Array.isArray(data[0])) {
    for (const segment of data[0]) {
      if (segment[0]) parts.push(segment[0]);
    }
  }
  if (!parts.length) throw new Error('Could not retrieve translation result');
  return { text: parts.join(''), detectedSourceLang: data[2] };
}

async function translateWithDeepL(
  text: string,
  from: string,
  to: string,
  apiKey: string
): Promise<{ text: string; detectedSourceLang?: string }> {
  const body = JSON.stringify({
    text: [text],
    target_lang: to.toUpperCase(),
    ...(from !== 'auto' ? { source_lang: from.toUpperCase() } : {}),
  });

  const raw = await httpsPost(
    'api-free.deepl.com',
    '/v2/translate',
    body,
    { Authorization: `DeepL-Auth-Key ${apiKey}` }
  );
  const data = JSON.parse(raw);
  if (data.translations?.[0]?.text) {
    return {
      text: data.translations[0].text,
      detectedSourceLang: data.translations[0].detected_source_language?.toLowerCase()
    };
  }
  throw new Error(`DeepL API Error: ${raw}`);
}

async function translateWithGemini(text: string, to: string, apiKey: string): Promise<{ text: string; detectedSourceLang?: string }> {
  const langNames: Record<string, string> = {};
  LANGUAGES.forEach(lang => {
    langNames[lang.code] = lang.name;
  });
  const targetName = langNames[to] ?? to;
  const prompt = `Translate the following text to ${targetName}. Return ONLY the translated text, nothing else:\n\n${text}`;

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1 },
  });

  const raw = await httpsPost(
    'generativelanguage.googleapis.com',
    `/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    body,
    {}
  );

  const data = JSON.parse(raw);
  const result: string | undefined = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!result) throw new Error(`Gemini API Error: ${raw}`);
  return { text: result.trim() };
}
