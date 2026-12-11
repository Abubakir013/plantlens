#!/usr/bin/env node
'use strict';

/**
 * Adds common.networkError.{title,body,retry,cancel} to all locale files.
 * Uses fs.readFileSync/writeFileSync with 'utf8' — never PowerShell JSON tools.
 * Run: node scripts/add-network-error-i18n.js
 */

const fs = require('fs');
const path = require('path');

const LOCALES_DIR = path.join(__dirname, '..', 'src', 'i18n', 'locales');

const TRANSLATIONS = {
  en: { title: 'Connection Error',    body: 'Could not reach the server. Check your internet or disable VPN and try again.',                                                           retry: 'Retry',              cancel: 'Cancel'       },
  ru: { title: 'Нет соединения',       body: 'Не удалось связаться с сервером. Проверьте интернет или отключите VPN и попробуйте ещё раз.',                                              retry: 'Повторить',          cancel: 'Отмена'       },
  uk: { title: 'Немає зʼєднання',       body: 'Не вдалося зʼєднатися з сервером. Перевірте інтернет або вимкніть VPN і спробуйте ще раз.',                                               retry: 'Повторити',          cancel: 'Скасувати'    },
  es: { title: 'Sin conexión',         body: 'No se pudo conectar con el servidor. Comprueba tu conexión o desactiva la VPN e inténtalo de nuevo.',                                       retry: 'Reintentar',         cancel: 'Cancelar'     },
  fr: { title: 'Pas de connexion',     body: 'Impossible de joindre le serveur. Vérifiez votre connexion ou désactivez le VPN et réessayez.',                                             retry: 'Réessayer',          cancel: 'Annuler'      },
  de: { title: 'Keine Verbindung',     body: 'Der Server konnte nicht erreicht werden. Prüfe deine Verbindung oder deaktiviere das VPN und versuche es erneut.',                          retry: 'Wiederholen',        cancel: 'Abbrechen'    },
  it: { title: 'Nessuna connessione',  body: 'Impossibile raggiungere il server. Controlla la connessione o disabilita la VPN e riprova.',                                                retry: 'Riprova',            cancel: 'Annulla'      },
  pt: { title: 'Sem conexão',          body: 'Não foi possível contactar o servidor. Verifique a ligação ou desative a VPN e tente novamente.',                                           retry: 'Tentar novamente',   cancel: 'Cancelar'     },
  zh: { title: '无网络连接',              body: '无法连接到服务器。请检查网络连接或关闭 VPN 后重试。',                                                                                                      retry: '重试',               cancel: '取消'         },
  ja: { title: '接続エラー',              body: 'サーバーに接続できませんでした。インターネット接続を確認するか VPN をオフにして再試行してください。',                                                                   retry: '再試行',             cancel: 'キャンセル'   },
  ko: { title: '연결 오류',               body: '서버에 연결할 수 없습니다. 인터넷 연결을 확인하거나 VPN을 비활성화한 후 다시 시도하세요.',                                                                      retry: '다시 시도',          cancel: '취소'         },
  ar: { title: 'لا يوجد اتصال',        body: 'تعذّر الوصول إلى الخادم. تحقق من اتصالك بالإنترنت أو عطّل VPN وحاول مجدداً.',                                                               retry: 'إعادة المحاولة',     cancel: 'إلغاء'        },
  hi: { title: 'कनेक्शन त्रुटि',      body: 'सर्वर से कनेक्ट नहीं हो सका। अपना इंटरनेट जाँचें या VPN बंद करके पुनः प्रयास करें।',                                                        retry: 'पुनः प्रयास',       cancel: 'रद्द करें'   },
  nl: { title: 'Geen verbinding',      body: 'Kan de server niet bereiken. Controleer je internetverbinding of schakel de VPN uit en probeer opnieuw.',                                   retry: 'Opnieuw proberen',   cancel: 'Annuleren'    },
  pl: { title: 'Brak połączenia',      body: 'Nie można połączyć się z serwerem. Sprawdź internet lub wyłącz VPN i spróbuj ponownie.',                                                    retry: 'Spróbuj ponownie',   cancel: 'Anuluj'       },
  tr: { title: 'Bağlantı yok',         body: 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin veya VPN\'i kapatıp tekrar deneyin.',                                              retry: 'Tekrar dene',        cancel: 'İptal'        },
  sv: { title: 'Ingen anslutning',     body: 'Kunde inte nå servern. Kontrollera din internetanslutning eller inaktivera VPN och försök igen.',                                           retry: 'Försök igen',        cancel: 'Avbryt'       },
  no: { title: 'Ingen tilkobling',     body: 'Kunne ikke nå serveren. Sjekk internettilkoblingen din eller deaktiver VPN og prøv igjen.',                                                 retry: 'Prøv igjen',         cancel: 'Avbryt'       },
  da: { title: 'Ingen forbindelse',    body: 'Kunne ikke nå serveren. Tjek din internetforbindelse eller deaktiver VPN og prøv igen.',                                                    retry: 'Prøv igen',          cancel: 'Annuller'     },
  fi: { title: 'Ei yhteyttä',          body: 'Palvelimeen ei saatu yhteyttä. Tarkista internet-yhteys tai poista VPN käytöstä ja yritä uudelleen.',                                       retry: 'Yritä uudelleen',    cancel: 'Peruuta'      },
  cs: { title: 'Žádné připojení',      body: 'Nepodařilo se spojit se serverem. Zkontrolujte internet nebo vypněte VPN a zkuste to znovu.',                                               retry: 'Zkusit znovu',       cancel: 'Zrušit'       },
  sk: { title: 'Žiadne pripojenie',    body: 'Nepodarilo sa spojiť so serverom. Skontrolujte internet alebo vypnite VPN a skúste znova.',                                                 retry: 'Skúsiť znova',       cancel: 'Zrušiť'       },
  hu: { title: 'Nincs kapcsolat',      body: 'Nem sikerült elérni a szervert. Ellenőrizd az internetkapcsolatot, vagy kapcsold ki a VPN-t, és próbáld újra.',                             retry: 'Újra próbálni',      cancel: 'Mégse'        },
  ro: { title: 'Fără conexiune',       body: 'Nu s-a putut contacta serverul. Verifică internetul sau dezactivează VPN-ul și încearcă din nou.',                                          retry: 'Reîncearcă',         cancel: 'Anulează'     },
  bg: { title: 'Няма връзка',          body: 'Не може да се свърже с сървъра. Проверете интернет или изключете VPN и опитайте отново.',                                                   retry: 'Опитай отново',      cancel: 'Отказ'        },
  hr: { title: 'Nema veze',            body: 'Nije moguće dosegnuti poslužitelj. Provjerite internet ili onemogućite VPN i pokušajte ponovo.',                                            retry: 'Pokušaj ponovo',     cancel: 'Odustani'     },
  sr: { title: 'Нема везе',            body: 'Није могуће доћи до сервера. Проверите интернет или искључите VPN и покушајте поново.',                                                     retry: 'Покушај поново',     cancel: 'Откажи'       },
  el: { title: 'Χωρίς σύνδεση',       body: 'Δεν ήταν δυνατή η επικοινωνία με τον διακομιστή. Ελέγξτε το ίντερνετ ή απενεργοποιήστε το VPN και δοκιμάστε ξανά.',                       retry: 'Δοκιμάστε ξανά',    cancel: 'Ακύρωση'      },
  he: { title: 'אין חיבור',           body: 'לא ניתן להגיע לשרת. בדוק את החיבור לאינטרנט או כבה את ה-VPN ונסה שוב.',                                                                    retry: 'נסה שוב',            cancel: 'ביטול'        },
  th: { title: 'ไม่มีการเชื่อมต่อ',   body: 'ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ตหรือปิด VPN แล้วลองใหม่อีกครั้ง',                                            retry: 'ลองใหม่',            cancel: 'ยกเลิก'       },
  vi: { title: 'Không có kết nối',    body: 'Không thể kết nối với máy chủ. Kiểm tra kết nối internet hoặc tắt VPN rồi thử lại.',                                                       retry: 'Thử lại',            cancel: 'Hủy'          },
  id: { title: 'Tidak ada koneksi',   body: 'Tidak dapat menghubungi server. Periksa internet Anda atau nonaktifkan VPN dan coba lagi.',                                                  retry: 'Coba lagi',          cancel: 'Batal'        },
  ms: { title: 'Tiada sambungan',     body: 'Tidak dapat menghubungi pelayan. Semak internet anda atau nyahaktifkan VPN dan cuba lagi.',                                                   retry: 'Cuba lagi',          cancel: 'Batal'        },
  tl: { title: 'Walang koneksyon',    body: 'Hindi makontak ang server. Suriin ang internet o i-disable ang VPN at subukan ulit.',                                                        retry: 'Subukan ulit',       cancel: 'Kanselahin'   },
  bn: { title: 'কোনো সংযোগ নেই',    body: 'সার্ভারের সাথে যোগাযোগ করা যায়নি। আপনার ইন্টারনেট পরীক্ষা করুন বা VPN বন্ধ করে আবার চেষ্টা করুন।',                                       retry: 'আবার চেষ্টা করুন', cancel: 'বাতিল'        },
  ur: { title: 'کوئی کنیکشن نہیں',  body: 'سرور سے رابطہ نہیں ہو سکا۔ اپنا انٹرنیٹ چیک کریں یا VPN بند کر کے دوبارہ کوشش کریں۔',                                                      retry: 'دوبارہ کوشش کریں', cancel: 'منسوخ'        },
  fa: { title: 'اتصال برقرار نشد',   body: 'امکان ارتباط با سرور وجود ندارد. اتصال اینترنت را بررسی کنید یا VPN را خاموش کرده و دوباره امتحان کنید.',                                  retry: 'تلاش مجدد',          cancel: 'لغو'          },
  sw: { title: 'Hakuna muunganiko',   body: 'Haikuwezekana kufikia seva. Angalia muunganiko wa intaneti au zima VPN kisha jaribu tena.',                                                  retry: 'Jaribu tena',        cancel: 'Ghairi'       },
  af: { title: 'Geen verbinding',     body: 'Kon nie die bediener bereik nie. Gaan internet na of skakel VPN af en probeer weer.',                                                        retry: 'Probeer weer',       cancel: 'Kanselleer'   },
  ca: { title: 'Sense connexió',      body: 'No s\'ha pogut contactar amb el servidor. Comprova la connexió o desactiva la VPN i torna-ho a provar.',                                     retry: 'Torna a provar',     cancel: 'Cancel·la'    },
};

// Checks only the newly added values for mojibake (pre-existing corruption in other keys is a separate issue)
const MOJIBAKE_RE = /РѕС|Р°|РёС|РіС|РЅС|СЃ|РµС/;

// Files with known pre-existing mojibake in some sections (do not block writes, log a warning)
const KNOWN_CORRUPTED = new Set(['uk', 'bg', 'sr']);

let errors = 0;

for (const [locale, translations] of Object.entries(TRANSLATIONS)) {
  const filePath = path.join(LOCALES_DIR, `${locale}.json`);
  if (!fs.existsSync(filePath)) {
    console.warn(`[skip] ${locale}.json not found`);
    continue;
  }

  // Strip BOM (U+FEFF) if present
  let raw = fs.readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);

  let obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    console.error(`[FAIL] ${locale}.json parse error:`, e.message);
    errors++;
    continue;
  }

  if (!obj.common) obj.common = {};
  obj.common.networkError = {
    title: translations.title,
    body: translations.body,
    retry: translations.retry,
    cancel: translations.cancel,
  };

  const out = JSON.stringify(obj, null, 2) + '\n';

  // Check only the newly added values for mojibake
  const newSection = JSON.stringify(obj.common.networkError);
  if (MOJIBAKE_RE.test(newSection)) {
    console.error(`[FAIL] ${locale}.json — new networkError values contain mojibake — check translations`);
    errors++;
    continue;
  }

  if (KNOWN_CORRUPTED.has(locale)) {
    console.warn(`[warn] ${locale}.json has pre-existing mojibake in other sections — networkError key added cleanly`);
  }

  fs.writeFileSync(filePath, out, 'utf8');
  console.log(`[ok]   ${locale}.json`);
}

if (errors > 0) {
  console.error(`\n${errors} file(s) had errors — fix them before committing.`);
  process.exit(1);
} else {
  console.log('\nAll locales updated successfully.');
}
