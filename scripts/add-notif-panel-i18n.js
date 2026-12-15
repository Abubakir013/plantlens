#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const LOCALES_DIR = path.join(__dirname, '..', 'src', 'i18n', 'locales');
const MOJIBAKE_RE = /РѕС|Р°|РёС|РіС|РЅС|СЃ|РµС/;
const KNOWN_CORRUPTED = new Set(['uk', 'bg', 'sr']);

const TRANSLATIONS = {
  en: { notifUpcoming: 'Upcoming',          notifRecent: 'Recent',              notifAddReminder: 'Add reminder' },
  ru: { notifUpcoming: 'Скоро',             notifRecent: 'Недавние',            notifAddReminder: 'Добавить напоминание' },
  uk: { notifUpcoming: 'Незабаром',         notifRecent: 'Останні',             notifAddReminder: 'Додати нагадування' },
  es: { notifUpcoming: 'Próximas',          notifRecent: 'Recientes',           notifAddReminder: 'Agregar recordatorio' },
  fr: { notifUpcoming: 'À venir',           notifRecent: 'Récentes',            notifAddReminder: 'Ajouter un rappel' },
  de: { notifUpcoming: 'Demnächst',         notifRecent: 'Kürzlich',            notifAddReminder: 'Erinnerung hinzufügen' },
  it: { notifUpcoming: 'In arrivo',         notifRecent: 'Recenti',             notifAddReminder: 'Aggiungi promemoria' },
  pt: { notifUpcoming: 'Em breve',          notifRecent: 'Recentes',            notifAddReminder: 'Adicionar lembrete' },
  zh: { notifUpcoming: '即将到来',           notifRecent: '最近',                notifAddReminder: '添加提醒' },
  ja: { notifUpcoming: '近日中',             notifRecent: '最近',                notifAddReminder: 'リマインダーを追加' },
  ko: { notifUpcoming: '예정',              notifRecent: '최근',                notifAddReminder: '알림 추가' },
  ar: { notifUpcoming: 'القادمة',           notifRecent: 'الأخيرة',             notifAddReminder: 'إضافة تذكير' },
  hi: { notifUpcoming: 'आगामी',             notifRecent: 'हाल के',              notifAddReminder: 'रिमाइंडर जोड़ें' },
  nl: { notifUpcoming: 'Binnenkort',        notifRecent: 'Recent',              notifAddReminder: 'Herinnering toevoegen' },
  pl: { notifUpcoming: 'Nadchodzące',       notifRecent: 'Ostatnie',            notifAddReminder: 'Dodaj przypomnienie' },
  tr: { notifUpcoming: 'Yaklaşan',          notifRecent: 'Son',                 notifAddReminder: 'Hatırlatıcı ekle' },
  sv: { notifUpcoming: 'Kommande',          notifRecent: 'Senaste',             notifAddReminder: 'Lägg till påminnelse' },
  no: { notifUpcoming: 'Kommende',          notifRecent: 'Siste',               notifAddReminder: 'Legg til påminnelse' },
  da: { notifUpcoming: 'Kommende',          notifRecent: 'Seneste',             notifAddReminder: 'Tilføj påmindelse' },
  fi: { notifUpcoming: 'Tulevat',           notifRecent: 'Viimeisimmät',        notifAddReminder: 'Lisää muistutus' },
  cs: { notifUpcoming: 'Nadcházející',      notifRecent: 'Nedávné',             notifAddReminder: 'Přidat připomínku' },
  sk: { notifUpcoming: 'Nadchádzajúce',     notifRecent: 'Nedávne',             notifAddReminder: 'Pridať pripomienku' },
  hu: { notifUpcoming: 'Közelgő',           notifRecent: 'Legutóbbi',           notifAddReminder: 'Emlékeztető hozzáadása' },
  ro: { notifUpcoming: 'Viitoare',          notifRecent: 'Recente',             notifAddReminder: 'Adaugă memento' },
  bg: { notifUpcoming: 'Предстоящи',        notifRecent: 'Последни',            notifAddReminder: 'Добавяне на напомняне' },
  hr: { notifUpcoming: 'Nadolazeći',        notifRecent: 'Nedavne',             notifAddReminder: 'Dodaj podsjetnik' },
  sr: { notifUpcoming: 'Предстојећи',       notifRecent: 'Недавне',             notifAddReminder: 'Додај подсетник' },
  el: { notifUpcoming: 'Επερχόμενες',       notifRecent: 'Πρόσφατες',           notifAddReminder: 'Προσθήκη υπενθύμισης' },
  he: { notifUpcoming: 'הקרובות',           notifRecent: 'אחרונות',             notifAddReminder: 'הוסף תזכורת' },
  th: { notifUpcoming: 'กำลังจะมา',         notifRecent: 'ล่าสุด',              notifAddReminder: 'เพิ่มการแจ้งเตือน' },
  vi: { notifUpcoming: 'Sắp tới',          notifRecent: 'Gần đây',             notifAddReminder: 'Thêm nhắc nhở' },
  id: { notifUpcoming: 'Mendatang',         notifRecent: 'Terbaru',             notifAddReminder: 'Tambah pengingat' },
  ms: { notifUpcoming: 'Akan datang',       notifRecent: 'Terkini',             notifAddReminder: 'Tambah peringatan' },
  tl: { notifUpcoming: 'Paparating',        notifRecent: 'Kamakailan',          notifAddReminder: 'Magdagdag ng paalala' },
  bn: { notifUpcoming: 'আসন্ন',             notifRecent: 'সাম্প্রতিক',          notifAddReminder: 'রিমাইন্ডার যোগ করুন' },
  ur: { notifUpcoming: 'آنے والے',          notifRecent: 'حالیہ',               notifAddReminder: 'یاد دہانی شامل کریں' },
  fa: { notifUpcoming: 'آینده',             notifRecent: 'اخیر',                notifAddReminder: 'افزودن یادآوری' },
  sw: { notifUpcoming: 'Zijazo',            notifRecent: 'Za hivi karibuni',    notifAddReminder: 'Ongeza ukumbusho' },
  af: { notifUpcoming: 'Aanstaande',        notifRecent: 'Onlangs',             notifAddReminder: 'Voeg herinnering by' },
  ca: { notifUpcoming: 'Properes',          notifRecent: 'Recents',             notifAddReminder: 'Afegir recordatori' },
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

  if (!obj.home) obj.home = {};
  obj.home.notifUpcoming    = tr.notifUpcoming;
  obj.home.notifRecent      = tr.notifRecent;
  obj.home.notifAddReminder = tr.notifAddReminder;

  const newSection = JSON.stringify({ notifUpcoming: tr.notifUpcoming, notifRecent: tr.notifRecent, notifAddReminder: tr.notifAddReminder });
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
