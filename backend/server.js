#!/usr/bin/env node
'use strict';

const MODEL = 'claude-sonnet-4-6';
const FAST_MODEL = 'claude-haiku-4-5'; // text-only endpoints

// Inline .env loader — no dotenv package required
try {
  const fs = require('fs');
  const envPath = require('path').join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach((line) => {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
  }
} catch {}

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png':  'image/png',
  '.webp': 'image/webp',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
};

function serveStatic(req, res) {
  // Strip query string with URL parser; decode percent-encoding
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Bad request');
  }

  // "/" or trailing slash → resolve to index.html in that directory
  const filePath = (pathname === '/' || pathname.endsWith('/'))
    ? pathname + 'index.html'
    : pathname;

  const resolved = path.resolve(PUBLIC_DIR, '.' + filePath);

  // Path-traversal guard: resolved path must stay inside PUBLIC_DIR
  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }

  // If the resolved path is a directory, serve its index.html
  fs.stat(resolved, (statErr, stats) => {
    const target = (!statErr && stats.isDirectory())
      ? path.join(resolved, 'index.html')
      : resolved;

    fs.readFile(target, (err, data) => {
      if (err) {
        console.log(`[static 404] requested=${pathname} resolved=${target}`);
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      const ext = path.extname(target).toLowerCase();
      const mime = MIME[ext] ?? 'application/octet-stream';
      const isImage = /^\.(png|webp|svg|ico)$/.test(ext);
      const headers = {
        'Content-Type': mime,
        'Content-Length': data.length,
      };
      if (isImage) headers['Cache-Control'] = 'public, max-age=86400';
      res.writeHead(200, headers);
      res.end(data);
    });
  });
}

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const API_KEY =
  process.env.ANTHROPIC_API_KEY ?? process.env.EXPO_PUBLIC_ANTHROPIC_API_KEY ?? '';

if (!API_KEY) {
  console.error('❌  Set ANTHROPIC_API_KEY (or EXPO_PUBLIC_ANTHROPIC_API_KEY) in .env');
  process.exit(1);
}

// ─── Locale → English language name ──────────────────────────────────────────
const LOCALE_LANG = {
  af:'Afrikaans',ar:'Arabic',az:'Azerbaijani',be:'Belarusian',bg:'Bulgarian',
  bn:'Bengali',ca:'Catalan',cs:'Czech',cy:'Welsh',da:'Danish',de:'German',
  el:'Greek',en:'English',es:'Spanish',et:'Estonian',eu:'Basque',fa:'Persian',
  fi:'Finnish',fr:'French',ga:'Irish',gl:'Galician',gu:'Gujarati',he:'Hebrew',
  hi:'Hindi',hr:'Croatian',hu:'Hungarian',hy:'Armenian',id:'Indonesian',
  is:'Icelandic',it:'Italian',ja:'Japanese',ka:'Georgian',kk:'Kazakh',
  km:'Khmer',kn:'Kannada',ko:'Korean',lt:'Lithuanian',lv:'Latvian',
  mk:'Macedonian',ml:'Malayalam',mn:'Mongolian',mr:'Marathi',ms:'Malay',
  mt:'Maltese',my:'Burmese',nb:'Norwegian',ne:'Nepali',nl:'Dutch',pa:'Punjabi',
  pl:'Polish',pt:'Portuguese',ro:'Romanian',ru:'Russian',sk:'Slovak',sl:'Slovenian',
  sq:'Albanian',sr:'Serbian',sv:'Swedish',sw:'Swahili',ta:'Tamil',te:'Telugu',
  th:'Thai',tl:'Filipino',tr:'Turkish',uk:'Ukrainian',ur:'Urdu',uz:'Uzbek',
  vi:'Vietnamese',zh:'Chinese',zu:'Zulu',
};

function langName(locale = 'en') {
  return LOCALE_LANG[String(locale).split('-')[0].toLowerCase()] ?? 'English';
}

// ─── Prompts ──────────────────────────────────────────────────────────────────
const IDENTIFY_BASE = `You are a botanist. Be concise. Return only the JSON, no extra text.
{
  "name": "Common Plant Name",
  "scientificName": "Genus species",
  "confidence": 92,
  "watering": "1-2 short sentences.",
  "light": "1-2 short sentences.",
  "temperature": "1-2 short sentences.",
  "toxicity": "1-2 short sentences.",
  "funFact": "One fascinating sentence.",
  "guideTopics": [
    {"id":"watering","title":"Watering","summary":"One sentence."},
    {"id":"pruning","title":"Pruning","summary":"One sentence."},
    {"id":"propagation","title":"Propagation","summary":"One sentence."},
    {"id":"repotting","title":"Repotting","summary":"One sentence."},
    {"id":"fertilizing","title":"Fertilizing","summary":"One sentence."},
    {"id":"sunlight","title":"Sunlight","summary":"One sentence."},
    {"id":"temperature","title":"Temperature","summary":"One sentence."},
    {"id":"soil","title":"Soil","summary":"One sentence."},
    {"id":"commonProblems","title":"Common Problems","summary":"One sentence."}
  ]
}
Rules: JSON keys stay in English exactly as shown. scientificName stays in Latin. Keep all text values short. If no plant is visible: name="Unknown Plant", scientificName="N/A", confidence=0.`;

function buildIdentifyPrompt(locale) {
  const lang = langName(locale);
  if (lang === 'English') return IDENTIFY_BASE;
  return (
    IDENTIFY_BASE +
    `\nIMPORTANT: Translate ALL text VALUES into ${lang}. Keep every JSON key in English. Keep scientificName in Latin. Translate guideTopics titles and summaries into ${lang}.`
  );
}

function buildGuidePrompt(latinName, topicTitle, locale) {
  const lang = langName(locale);
  return (
    `You are a botanist. Be concise. Return only the JSON, no extra text.\n` +
    `Write a brief care guide about "${topicTitle}" for ${latinName}.\n` +
    `{\n` +
    `  "title": "Short guide title",\n` +
    `  "seasonOrKeyFacts": "One sentence of key facts",\n` +
    `  "benefits": ["Benefit 1", "Benefit 2", "Benefit 3"],\n` +
    `  "detailedText": "One paragraph, max 120 words, plant-specific guidance.",\n` +
    `  "tips": ["Tip 1", "Tip 2", "Tip 3"]\n` +
    `}\n` +
    `Rules: JSON keys in English. Max 3 benefits, max 3 tips, each one short sentence. Translate ALL text values into ${lang}.`
  );
}

// ─── HTTP helpers ─────────────────────────────────────────────────────────────
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function callClaude(payload, timeoutMs = 55000) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = https.request(
      {
        hostname: 'api.anthropic.com',
        path: '/v1/messages',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': API_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode !== 200) return reject(new Error(`Claude ${res.statusCode}: ${text}`));
          try {
            resolve(JSON.parse(text));
          } catch (parseErr) {
            reject(new Error(`Failed to parse Claude response: ${text.slice(0, 300)}`));
          }
        });
        res.on('error', reject);
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`Claude API timeout after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function extractJSON(text) {
  const stripped = text.replace(/```json|```/g, '').trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('No JSON object found in Claude response');
  return JSON.parse(match[0]);
}

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  });
  res.end(body);
}

// ─── Handlers ─────────────────────────────────────────────────────────────────
async function handleIdentify(req, res) {
  const start = Date.now();
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { error: 'Invalid JSON body' });
  }

  const { base64, mediaType = 'image/jpeg', language = 'en' } = body;
  if (!base64) return send(res, 400, { error: 'base64 is required' });

  try {
    const claudeRes = await callClaude({
      model: MODEL,
      max_tokens: 900,
      system: buildIdentifyPrompt(language),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
            { type: 'text', text: 'Identify this plant.' },
          ],
        },
      ],
    });

    const elapsed = Date.now() - start;
    const usage = claudeRes.usage ?? {};
    console.log(`[/identify] ${elapsed}ms | in=${usage.input_tokens ?? '?'} out=${usage.output_tokens ?? '?'} tokens`);

    const raw = claudeRes.content?.[0]?.text ?? '';
    const parsed = extractJSON(raw);

    send(res, 200, {
      name: parsed.name ?? 'Unknown Plant',
      scientificName: parsed.scientificName ?? 'N/A',
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0,
      watering: parsed.watering ?? '',
      light: parsed.light ?? '',
      temperature: parsed.temperature ?? '',
      toxicity: parsed.toxicity ?? '',
      funFact: parsed.funFact ?? '',
      guideTopics: Array.isArray(parsed.guideTopics) ? parsed.guideTopics : [],
    });
  } catch (e) {
    console.error('[/identify]', e.message);
    send(res, 500, { error: e.message });
  }
}

async function handleGuide(req, res) {
  const start = Date.now();
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { error: 'Invalid JSON body' });
  }

  const { plantLatinName, topicId, language = 'en' } = body;
  if (!plantLatinName || !topicId) {
    return send(res, 400, { error: 'plantLatinName and topicId are required' });
  }

  const FALLBACK_TITLES = {
    watering: 'Watering', pruning: 'Pruning', propagation: 'Propagation',
    repotting: 'Repotting', fertilizing: 'Fertilizing', sunlight: 'Sunlight',
    temperature: 'Temperature', soil: 'Soil', commonProblems: 'Common Problems',
  };
  const topicTitle = body.topicTitle ?? FALLBACK_TITLES[topicId] ?? topicId;

  try {
    const claudeRes = await callClaude({
      model: FAST_MODEL,
      max_tokens: 700,
      system: buildGuidePrompt(plantLatinName, topicTitle, language),
      messages: [
        {
          role: 'user',
          content: `Write the ${topicTitle} guide for ${plantLatinName}.`,
        },
      ],
    });

    const elapsed = Date.now() - start;
    const usage = claudeRes.usage ?? {};
    console.log(`[/guide] ${elapsed}ms | in=${usage.input_tokens ?? '?'} out=${usage.output_tokens ?? '?'} tokens | ${FAST_MODEL}`);

    const raw = claudeRes.content?.[0]?.text ?? '';
    const parsed = extractJSON(raw);

    send(res, 200, {
      title: parsed.title ?? topicTitle,
      seasonOrKeyFacts: parsed.seasonOrKeyFacts ?? '',
      benefits: Array.isArray(parsed.benefits) ? parsed.benefits : [],
      detailedText: parsed.detailedText ?? '',
      tips: Array.isArray(parsed.tips) ? parsed.tips : [],
    });
  } catch (e) {
    console.error('[/guide]', e.message);
    send(res, 500, { error: e.message });
  }
}

// ─── Diagnose prompt ─────────────────────────────────────────────────────────
const DIAGNOSE_BASE = `You are a plant pathologist. Be concise. Return only the JSON, no extra text.
{
  "isPlant": true,
  "plantName": "Common Plant Name",
  "isHealthy": false,
  "healthScore": 45,
  "severity": "moderate",
  "diagnosis": {
    "problemName": "Root rot",
    "problemType": "disease",
    "confidence": 82,
    "visibleSymptoms": ["symptom 1", "symptom 2", "symptom 3"]
  },
  "cause": {
    "summary": "One concise sentence.",
    "contributingFactors": ["factor 1", "factor 2"]
  },
  "treatment": {
    "urgency": "Short urgency note",
    "steps": [
      { "step": 1, "title": "Step title", "detail": "1-2 concrete sentences with exact amounts.", "timeframe": "Today" },
      { "step": 2, "title": "Step title", "detail": "1-2 concrete sentences with exact amounts.", "timeframe": "1 week" },
      { "step": 3, "title": "Step title", "detail": "1-2 concrete sentences with exact amounts.", "timeframe": "Ongoing" }
    ],
    "materialsNeeded": ["item 1", "item 2", "item 3"]
  },
  "prevention": {
    "summary": "One sentence.",
    "tips": ["tip 1", "tip 2", "tip 3"]
  },
  "expectedRecovery": "One short sentence."
}
Rules:
- JSON keys stay in English. severity: "none"|"mild"|"moderate"|"severe". problemType: "disease"|"pest"|"nutrient"|"watering"|"light"|"environment".
- Max 3 visibleSymptoms, max 3 treatment steps, max 3 prevention tips. Each field one short sentence.
- If healthy: isHealthy=true, severity="none", healthScore 80-100, treatment.steps=[], prevention tips still filled.
- If no plant: return {"isPlant":false,"plantName":"","isHealthy":false,"healthScore":0,"severity":"none","diagnosis":{"problemName":"","problemType":"disease","confidence":0,"visibleSymptoms":[]},"cause":{"summary":"","contributingFactors":[]},"treatment":{"urgency":"","steps":[],"materialsNeeded":[]},"prevention":{"summary":"","tips":[]},"expectedRecovery":""}
- Steps must be concrete: include amounts, product types, clear actions.`;

function buildDiagnosePrompt(locale) {
  const lang = langName(locale);
  if (lang === 'English') return DIAGNOSE_BASE;
  return (
    DIAGNOSE_BASE +
    `\nIMPORTANT: Translate ALL text VALUES into ${lang}. Keep every JSON key in English. Keep plantName and any scientific names in their standard form. The severity and problemType values must remain in English exactly as specified.`
  );
}

async function handleDiagnose(req, res) {
  const start = Date.now();
  console.log(`[/diagnose] ← request received`);

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { error: 'Invalid JSON body' });
  }

  const { image, language = 'en' } = body;
  if (!image) return send(res, 400, { error: 'image (base64) is required' });
  console.log(`[/diagnose] image=${image.length}chars lang=${language}`);

  const mediaType = body.mediaType ?? 'image/jpeg';

  try {
    const claudeRes = await callClaude({
      model: MODEL,
      max_tokens: 1200,
      system: buildDiagnosePrompt(language),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: 'Diagnose this plant. Is it healthy? If not, what is wrong and how do I fix it?' },
          ],
        },
      ],
    }, 55000);

    const elapsed = Date.now() - start;
    const usage = claudeRes.usage ?? {};
    console.log(`[/diagnose] ${elapsed}ms | in=${usage.input_tokens ?? '?'} out=${usage.output_tokens ?? '?'} tokens`);
    const raw = claudeRes.content?.[0]?.text ?? '';
    const parsed = extractJSON(raw);
    send(res, 200, {
      isPlant:   typeof parsed.isPlant === 'boolean' ? parsed.isPlant : true,
      plantName: parsed.plantName ?? '',
      isHealthy: typeof parsed.isHealthy === 'boolean' ? parsed.isHealthy : false,
      healthScore: typeof parsed.healthScore === 'number' ? Math.min(100, Math.max(0, parsed.healthScore)) : 0,
      severity:   ['none','mild','moderate','severe'].includes(parsed.severity) ? parsed.severity : 'moderate',
      diagnosis: {
        problemName:     parsed.diagnosis?.problemName ?? '',
        problemType:     parsed.diagnosis?.problemType ?? 'disease',
        confidence:      typeof parsed.diagnosis?.confidence === 'number' ? parsed.diagnosis.confidence : 0,
        visibleSymptoms: Array.isArray(parsed.diagnosis?.visibleSymptoms) ? parsed.diagnosis.visibleSymptoms : [],
      },
      cause: {
        summary:              parsed.cause?.summary ?? '',
        contributingFactors:  Array.isArray(parsed.cause?.contributingFactors) ? parsed.cause.contributingFactors : [],
      },
      treatment: {
        urgency:          parsed.treatment?.urgency ?? '',
        steps:            Array.isArray(parsed.treatment?.steps) ? parsed.treatment.steps : [],
        materialsNeeded:  Array.isArray(parsed.treatment?.materialsNeeded) ? parsed.treatment.materialsNeeded : [],
      },
      prevention: {
        summary: parsed.prevention?.summary ?? '',
        tips:    Array.isArray(parsed.prevention?.tips) ? parsed.prevention.tips : [],
      },
      expectedRecovery: parsed.expectedRecovery ?? '',
    });
  } catch (e) {
    console.error(`[/diagnose] error after ${Date.now() - start}ms:`, e.message);
    send(res, 500, { error: e.message });
  }
}

// ─── Static HTML pages ────────────────────────────────────────────────────────
function sendHtml(res, html) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

const PRIVACY_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PlantLens Privacy Policy</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#F3F6F1;color:#0D1F15;padding:24px 20px 60px}
  .card{background:#fff;border-radius:16px;padding:24px;max-width:640px;margin:0 auto;box-shadow:0 2px 12px rgba(0,0,0,.07)}
  h1{font-size:22px;font-weight:700;color:#1B4332;margin-bottom:4px}
  .date{font-size:13px;color:#7A9080;margin-bottom:24px}
  h2{font-size:15px;font-weight:700;color:#2D6A4F;margin:20px 0 8px}
  p,li{font-size:14px;line-height:1.65;color:#3D5247}
  ul{padding-left:18px;margin-top:4px}
  li{margin-bottom:4px}
  a{color:#2D6A4F}
  .divider{height:1px;background:#D8E4DC;margin:20px 0}
</style>
</head>
<body>
<div class="card">
  <h1>PlantLens Privacy Policy</h1>
  <p class="date">Effective date: November 28, 2026</p>

  <p>PlantLens identifies plants and diagnoses plant health from photos. We collect as little data as possible.</p>

  <h2>What we process</h2>
  <ul>
    <li><strong>Photos you take or choose:</strong> sent to our server and forwarded to our AI provider (Anthropic) only to identify the plant or diagnose its health. We do not store your photos on our server.</li>
    <li><strong>App language:</strong> sent with each request so results come back in your language.</li>
    <li><strong>Technical logs:</strong> request time, size and errors. Logs contain no photos and nothing that identifies you.</li>
  </ul>

  <h2>What stays on your device</h2>
  <p>Your plant collection, saved photos, care guides, statistics and settings are stored only on your device. Deleting the app deletes them.</p>

  <h2>What we do not do</h2>
  <ul>
    <li>No account or registration — we do not collect your name, email or phone number.</li>
    <li>No ads, no tracking, no analytics profiles, no sale or sharing of data for marketing.</li>
  </ul>

  <h2>Permissions</h2>
  <ul>
    <li><strong>Camera and Photo Library:</strong> to take or choose plant photos.</li>
    <li><strong>Notifications (optional):</strong> care reminders, scheduled on your device.</li>
  </ul>

  <h2>Third parties</h2>
  <p>Anthropic (AI analysis of photos) and Railway (server hosting) process data on our behalf.</p>

  <h2>Children</h2>
  <p>PlantLens is not directed to children under 13 and we do not knowingly collect their data.</p>

  <h2>Your choices</h2>
  <p>You can delete all app data by deleting the app. Since we keep no personal data on our servers, there is nothing to delete there. Questions: <a href="mailto:aabdulazanov88@gmail.com">aabdulazanov88@gmail.com</a>.</p>

  <div class="divider"></div>

  <h2>Changes</h2>
  <p>We may update this policy; the date above shows the latest version.</p>
</div>
</body>
</html>`;

const SUPPORT_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PlantLens Support</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#F3F6F1;color:#0D1F15;padding:24px 20px 60px}
  .card{background:#fff;border-radius:16px;padding:24px;max-width:640px;margin:0 auto;box-shadow:0 2px 12px rgba(0,0,0,.07)}
  h1{font-size:22px;font-weight:700;color:#1B4332;margin-bottom:16px}
  p{font-size:14px;line-height:1.65;color:#3D5247;margin-bottom:12px}
  a{color:#2D6A4F;font-weight:600;text-decoration:none}
  a:hover{text-decoration:underline}
  .leaf{font-size:32px;margin-bottom:12px;display:block}
</style>
</head>
<body>
<div class="card">
  <span class="leaf">🌿</span>
  <h1>PlantLens Support</h1>
  <p>Have a question or run into a problem? We&rsquo;re here to help.</p>
  <p>Email us at <a href="mailto:aabdulazanov88@gmail.com">aabdulazanov88@gmail.com</a> and we&rsquo;ll reply within a few days.</p>
  <p>Please include a brief description of the issue and, if relevant, the device and OS version you&rsquo;re using.</p>
</div>
</body>
</html>`;

// ─── Server ───────────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    });
    return res.end();
  }
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { status: 'ok' });
  if (req.method === 'GET' && req.url === '/privacy') return sendHtml(res, PRIVACY_HTML);
  if (req.method === 'GET' && req.url === '/support') return sendHtml(res, SUPPORT_HTML);
  if (req.method === 'POST' && req.url === '/identify') return handleIdentify(req, res);
  if (req.method === 'POST' && req.url === '/guide') return handleGuide(req, res);
  if (req.method === 'POST' && req.url === '/diagnose') return handleDiagnose(req, res);
  // Static marketing site — serves "/" (index.html) and assets in public/
  if (req.method === 'GET') return serveStatic(req, res);
  send(res, 404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🌿  PlantLens server → http://0.0.0.0:${PORT}`);
  console.log(`    POST /identify   plant identification`);
  console.log(`    POST /guide      topic deep-dive`);
  console.log(`    POST /diagnose   plant health diagnosis`);
});
