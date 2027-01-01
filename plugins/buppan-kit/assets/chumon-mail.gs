/**
 * 店から届く「売れました」のメールを見て、作業の表の「お知らせ」に1行足す。
 *
 * 置く人: 店の注文メールが届く Gmail の持ち主、1人だけ。使う人の全員が置く必要はない。
 * 置き方: run-buppan-mujaiko の references/sources.md「注文のメールから知る」。
 *
 * - 書くのは、店の名前、注文番号、届いた日時だけ。お客の名前、住所、電話、本文は書かない。
 * - メールは読むだけ。消さない、返事をしない、印も付けない。仕入れも、店の在庫の変更もしない。
 * - 置いただけでは動かない。tamesu で見てから、hajimeru を1回動かすと、15分ごとに見始める。やめるときは yameru。
 */

// 店ごとの決まり。使う店だけ use を true にする。
// from は、送り元のアドレスの @ より後ろだけを書く。ほかの人も使う gmail.com などのときは、アドレス全体を書く。
// from と、番号の探し方は、実際に届いたメール1通で必ず確かめる。店の側が変えることがある。
var SHOPS = [
  { name: 'STORES', use: false, from: 'stores.jp', subject: /購入されました/, number: /オーダー番号\s*[：:]\s*([A-Za-z0-9-]{4,40})/ },
  { name: 'メルカリShops', use: false, from: 'mercari-shops.com', subject: /購入されました/, number: /注文(?:番号|ID)\s*[：:]?\s*([A-Za-z0-9_-]{4,40})/ },
  { name: 'BASE', use: false, from: '', subject: /注文|購入/, number: /注文(?:番号|ID)\s*[：:]?\s*([A-Za-z0-9-]{4,40})/ }, // from は、届いたメールを見て入れる
  { name: 'Shopify', use: false, from: '', subject: /注文|[Oo]rder/, number: /#([0-9]{3,20})/ }, // from は、届いたメールを見て入れる
];
var SHEET = 'お知らせ';
var HEAD = ['日時', '何が起きたか', '商品の番号', 'AIの案', '見る人', '終わったか'];
var DAYS_BACK = 3; // 動かなかった日があっても、3日前までは拾い直す

// メール → 表に足す行。表や Gmail に触らないので、ここだけを試験できる
function rowsFrom(mails, shops, had) {
  var seen = {}, rows = [];
  had.forEach(function (v) { seen[String(v)] = true; });
  mails.forEach(function (m) {
    var shop = shops.filter(function (s) { return s.use && s.from && sentBy(m.from, s.from) && s.subject.test(m.subject); })[0];
    if (!shop) return;
    var hit = shop.number.exec(m.subject) || shop.number.exec(m.body);
    // 番号が読めなくても、売れたことは知らせる。黙って落とすと、仕入れが遅れる
    var what = hit ? shop.name + 'で売れた（注文番号 ' + hit[1] + '）' : shop.name + 'で売れたらしい。注文番号は読めない（' + m.at + ' のメール）';
    if (seen[what]) return;
    seen[what] = true;
    rows.push([m.at.slice(0, 16), what, '', '店の画面で商品と売値を見て、AIに「売れた」と話す', '', 'まだ']);
  });
  return rows;
}
function sentBy(from, want) {
  var address = addressOf(from), w = want.toLowerCase();
  return w.indexOf('@') > 0 ? address === w : address.slice(address.lastIndexOf('@') + 1) === w;
}
function addressOf(from) {
  var m = /<([^<>]+)>\s*$/.exec(from);
  return (m ? m[1] : from).trim().toLowerCase();
}

function look_() {
  var shops = SHOPS.filter(function (s) { return s.use; });
  if (!shops.length) throw new Error('SHOPS の、使う店の use を true にする');
  shops.forEach(function (s) { if (!s.from) throw new Error(s.name + ' の from が空。届いたメールの送り元を入れる'); });
  var query = 'from:(' + shops.map(function (s) { return s.from; }).join(' OR ') + ') newer_than:' + DAYS_BACK + 'd', mails = [];
  for (var start = 0; start < 500; start += 100) {
    var threads = GmailApp.search(query, start, 100);
    threads.forEach(function (t) {
      t.getMessages().forEach(function (m) {
        mails.push({ from: m.getFrom(), subject: m.getSubject(), body: m.getPlainBody(), at: Utilities.formatDate(m.getDate(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss') });
      });
    });
    if (threads.length < 100) break;
  }
  return mails.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
}
function sheet_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET);
  if (!sheet) throw new Error('「' + SHEET + '」のシートが無い。作業の表の「拡張機能」から開いたかを確かめる');
  var head = sheet.getRange(2, 1, 1, HEAD.length).getValues()[0];
  if (head.join() !== HEAD.join()) throw new Error('「' + SHEET + '」の2行目の見出しが、この道具と違う。表の版を確かめる');
  return sheet;
}
function had_(sheet) {
  var last = sheet.getLastRow();
  return last < 3 ? [] : sheet.getRange(3, 2, last - 2, 1).getValues().map(function (r) { return r[0]; });
}

/** 試す。表には書かず、足すはずの行を「実行ログ」に出す。 */
function tamesu() {
  var rows = rowsFrom(look_(), SHOPS, had_(sheet_()));
  console.log(rows.length ? rows.map(function (r) { return r[0] + ' ' + r[1]; }).join('\n') : '足す行は無い');
}
/** 15分ごとに動く本体。 */
function miru() {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) return; // 前の回がまだ動いている。次の回で拾う
  try {
    var sheet = sheet_(), rows = rowsFrom(look_(), SHOPS, had_(sheet));
    if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HEAD.length).setValues(rows);
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
}
/** 始める。2回動かしても、二重にはならない。 */
function hajimeru() {
  look_(); sheet_(); // 足りない設定があれば、始める前にここで止まる
  yameru();
  ScriptApp.newTrigger('miru').timeBased().everyMinutes(15).create();
}
/** やめる。 */
function yameru() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'miru') ScriptApp.deleteTrigger(t); });
}
