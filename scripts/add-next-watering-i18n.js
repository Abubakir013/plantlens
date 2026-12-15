#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const LOCALES_DIR = path.join(__dirname, '..', 'src', 'i18n', 'locales');
const MOJIBAKE_RE = /РѕС|Р°|РёС|РіС|РЅС|СЃ|РµС/;
const KNOWN_CORRUPTED = new Set(['uk', 'bg', 'sr']);

// "Today at {time}" / "Tomorrow at {time}" for every locale
const TRANSLATIONS = {
  en: { today: 'Today at {time}',              tomorrow: 'Tomorrow at {time}'            },
  ru: { today: 'Сегодня в {time}',             tomorrow: 'Завтра в {time}'               },
  uk: { today: 'Сьогодні о {time}',            tomorrow: 'Завтра о {time}'               },
  es: { today: 'Hoy a las {time}',             tomorrow: 'Mañana a las {time}'           },
  fr: { today: "Aujourd'hui à {time}",         tomorrow: 'Demain à {time}'               },
  de: { today: 'Heute um {time}',              tomorrow: 'Morgen um {time}'              },
  it: { today: 'Oggi alle {time}',             tomorrow: 'Domani alle {time}'            },
  pt: { today: 'Hoje às {time}',               tomorrow: 'Amanhã às {time}'              },
  zh: { today: '今天 {time}',                   tomorrow: '明天 {time}'                   },
  ja: { today: '今日 {time}',                   tomorrow: '明日 {time}'                   },
  ko: { today: '오늘 {time}',                   tomorrow: '내일 {time}'                   },
  ar: { today: 'اليوم في {time}',              tomorrow: 'غداً في {time}'                },
  hi: { today: 'आज {time} को',                 tomorrow: 'कल {time} को'                  },
  nl: { today: 'Vandaag om {time}',            tomorrow: 'Morgen om {time}'              },
  pl: { today: 'Dziś o {time}',               tomorrow: 'Jutro o {time}'               },
  tr: { today: 'Bugün {time}',                 tomorrow: 'Yarın {time}'                  },
  sv: { today: 'Idag kl. {time}',              tomorrow: 'Imorgon kl. {time}'            },
  no: { today: 'I dag kl. {time}',             tomorrow: 'I morgen kl. {time}'           },
  da: { today: 'I dag kl. {time}',             tomorrow: 'I morgen kl. {time}'           },
  fi: { today: 'Tänään klo {time}',            tomorrow: 'Huomenna klo {time}'           },
  cs: { today: 'Dnes v {time}',               tomorrow: 'Zítra v {time}'               },
  sk: { today: 'Dnes o {time}',               tomorrow: 'Zajtra o {time}'              },
  hu: { today: 'Ma {time}',                    tomorrow: 'Holnap {time}'                 },
  ro: { today: 'Azi la {time}',               tomorrow: 'Mâine la {time}'              },
  bg: { today: 'Днес в {time}',               tomorrow: 'Утре в {time}'                },
  hr: { today: 'Danas u {time}',              tomorrow: 'Sutra u {time}'               },
  sr: { today: 'Данас у {time}',              tomorrow: 'Сутра у {time}'               },
  el: { today: 'Σήμερα {time}',               tomorrow: 'Αύριο {time}'                 },
  he: { today: 'היום ב-{time}',               tomorrow: 'מחר ב-{time}'                 },
  th: { today: 'วันนี้เวลา {time}',            tomorrow: 'พรุ่งนี้เวลา {time}'           },
  vi: { today: 'Hôm nay {time}',              tomorrow: 'Ngày mai {time}'              },
  id: { today: 'Hari ini pukul {time}',       tomorrow: 'Besok pukul {time}'           },
  ms: { today: 'Hari ini {time}',             tomorrow: 'Esok {time}'                  },
  tl: { today: 'Ngayon ng {time}',            tomorrow: 'Bukas ng {time}'              },
  bn: { today: 'আজ {time}',                   tomorrow: 'আগামীকাল {time}'               },
  ur: { today: 'آج {time} بجے',               tomorrow: 'کل {time} بجے'                },
  fa: { today: 'امروز ساعت {time}',           tomorrow: 'فردا ساعت {time}'             },
  sw: { today: 'Leo saa {time}',              tomorrow: 'Kesho saa {time}'             },
  af: { today: 'Vandag om {time}',            tomorrow: 'Môre om {time}'               },
  ca: { today: 'Avui a les {time}',           tomorrow: "Demà a les {time}"            },
};

let errors = 0;

for (const [locale, tr] of Object.entries(TRANSLATIONS)) {
  const filePath = path.join(LOCALES_DIR, `${locale}.json`);
  if (!fs.existsSync(filePath)) { console.warn(`[skip] ${locale}.json not found`); continue; }

  let raw = fs.readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);

  let obj;
  try { obj = JSON.parse(raw); } catch (e) {
    console.error(`[FAIL] ${locale}.json parse error:`, e.message); errors++; continue;
  }

  if (!obj.care) obj.care = {};
  obj.care.nextWateringToday = tr.today;
  obj.care.nextWateringTomorrow = tr.tomorrow;

  const newSection = JSON.stringify({ nextWateringToday: tr.today, nextWateringTomorrow: tr.tomorrow });
  if (MOJIBAKE_RE.test(newSection)) {
    console.error(`[FAIL] ${locale} — new values contain mojibake`); errors++; continue;
  }
  if (KNOWN_CORRUPTED.has(locale)) console.warn(`[warn] ${locale}.json has pre-existing mojibake in other sections`);

  const out = JSON.stringify(obj, null, 2) + '\n';
  fs.writeFileSync(filePath, out, 'utf8');
  console.log(`[ok]   ${locale}.json`);
}

if (errors > 0) { console.error(`\n${errors} error(s).`); process.exit(1); }
else console.log('\nAll locales updated.');
