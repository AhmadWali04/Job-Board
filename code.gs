/**
 * Internship Job Hunt Dashboard — single-file Google Apps Script (v2)
 *
 * Paste this whole file into Extensions > Apps Script in a BLANK Google Sheet, save,
 * run `setup`, add your keys in Project Settings > Script Properties, then
 * Job Hunt > Install automatic triggers.
 *
 * Keeps the sheet light so it always opens fast:
 *   • Postings never exceeds 1,000 rows. Extra postings are removed automatically
 *     (closed first, then the oldest). Postings you checked "Applied" are never removed.
 *   • No per-row formulas: every cell is a plain value the script refreshes.
 *
 * Optional Script Properties (keys never go in the sheet):
 *   JEV_API_KEY, SERPER_API_KEY, HUNTER_API_KEY,
 *   TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM, ALERT_PHONE, ALERT_EMAIL
 */

// ═════════════════════════════ Config ═════════════════════════════

var TZ = 'America/Toronto';
var TIME_BUDGET_MS = 5 * 60 * 1000;   // Apps Script hard limit is 6 minutes
var HARD_MAX_POSTINGS = 1000;

var SHEET = { POSTINGS: 'Postings', CONTACTS: 'Contacts', TEMPLATES: 'Templates',
  BIGTECH: 'Big Tech', WATCH: 'Watchlist', SETTINGS: 'Settings', CACHE: '_Cache' };

var RAW = 'https://raw.githubusercontent.com/';
var SOURCES = [
  { name: 'Simplify', type: 'json', mode: 'terms',
    urls: [RAW + 'SimplifyJobs/Summer2027-Internships/HEAD/.github/scripts/listings.json'] },
  { name: 'vanshb03', type: 'json', mode: 'season',
    urls: [RAW + 'vanshb03/Summer2027-Internships/HEAD/.github/scripts/listings.json'] },
  { name: 'speedyapply-SWE', type: 'md',
    urls: [RAW + 'speedyapply/2027-SWE-College-Jobs/HEAD/README.md',
           RAW + 'speedyapply/2027-SWE-College-Jobs/HEAD/INTERN_INTL.md'] },
  { name: 'speedyapply-AI', type: 'md', ai: true,
    urls: [RAW + 'speedyapply/2027-AI-College-Jobs/HEAD/README.md',
           RAW + 'speedyapply/2027-AI-College-Jobs/HEAD/INTERN_INTL.md'] },
  // Canadian list, CC BY 4.0 (https://coawp.com)
  { name: 'coawp', type: 'coawp',
    urls: [RAW + 'coawp-com/Canadian-Tech-Internships-2027/HEAD/listings.json'] }
];

// Postings columns. 1–8 visible, 9+ hidden helpers.
var P = { COMPANY: 1, ROLE: 2, LOCATION: 3, POSTING: 4, TIER: 5, APPLIED: 6, DAYS: 7, COUNTRY: 8,
  ID: 9, DATE_ADDED: 10, DEDUPE: 11, URLKEY: 12, URL: 13, SOURCES: 14, OPEN: 15,
  TIER_REASON: 16, MISS: 17, CONTACTS: 18, SECTION: 19, CATEGORY: 20, POSTED: 21 };
var P_HEADERS = ['Company', 'Role', 'Location', 'Posting', 'Tier', 'Applied', 'Days Since Added', 'Country',
  'Posting ID', 'Date Added', 'Dedupe Key', 'URL Key', 'URL', 'Sources', 'Open',
  'Tier Reason', 'Miss Count', 'Contacts', 'Section', 'Category', 'Posted'];

// Contacts columns. 1–15 visible, 16+ hidden helpers.
var C = { POSTING_ID: 1, COMPANY: 2, ROLE: 3, TYPE: 4, NAME: 5, LINKEDIN: 6, EMAIL: 7,
  EMAIL_MSG: 8, LI_MSG: 9, DRAFT_LINK: 10, EMAIL_STATUS: 11, LI_STATUS: 12,
  FIRST_SENT: 13, LAST_SENT: 14, DUE: 15, CONF: 16, DRAFT_ID: 17, AUTO_STATUS: 18,
  FOLLOWUP_DRAFT: 19, LOCATION: 20 };
var C_HEADERS = ['Posting ID', 'Company', 'Role', 'Contact Type', 'Name', 'LinkedIn', 'Email',
  'Email Message', 'LinkedIn Message', 'Gmail Draft', 'Email Status', 'LinkedIn Status',
  'First Sent', 'Last Sent', 'Follow-up Due', 'Email Confidence', 'Draft ID', 'Auto Status',
  'Follow-up Draft ID', 'Location'];

var STATUS = { NONE: 'Not contacted', REPLIED: 'Replied', W1: 'Waiting on 1st response',
  W2: 'Waiting on 2nd response', CNC: 'Could not contact' };
var STATUS_LIST = [STATUS.NONE, STATUS.W1, STATUS.W2, STATUS.REPLIED, STATUS.CNC];

var MODE_API = 'API keys (Serper + Hunter)';
var MODE_GOOGLE = 'Google links (no keys)';
var COUNTRIES_OPTIONS = ['USA + Canada', 'Canada only', 'USA only', 'All countries'];

var DEFAULT_SETTINGS = [
  ['Max postings (up to 1000)', 1000],
  ['Include countries', 'USA + Canada'],
  ['Jev model', 'jev-latest'],
  ['Jev threshold', 0.6],
  ['Find contacts for', 'Applied'],
  ['Contact search mode', MODE_API],
  ['Recruiters per company', 3],
  ['Alumni per company', 3],
  ['School', 'Wilfrid Laurier'],
  ['Follow-up business days', 5],
  ['Quiet hours start (0-23)', 23],
  ['Quiet hours end (0-23)', 7]
];
var SETTING_OPTIONS = {
  'Include countries': COUNTRIES_OPTIONS,
  'Find contacts for': ['Applied', 'Applied + Tier A'],
  'Contact search mode': [MODE_API, MODE_GOOGLE]
};

var DEFAULT_TEMPLATES = [
  ['Email Subject', 'REPLACE ME: Laurier student interested in the [ROLE] role at [COMPANY]'],
  ['Email Body', 'REPLACE ME\n\nHi [NAME],\n\nI\'m a student at Wilfrid Laurier University and recently applied to the [ROLE] position at [COMPANY] ([LOCATION]). Would you be open to a quick 15-minute chat?\n\nThanks,\n<Your name>'],
  ['LinkedIn Message', 'REPLACE ME: Hi [NAME], I\'m a Laurier student who just applied to the [ROLE] role at [COMPANY]. Would love to connect and hear about your experience there!'],
  ['Follow-up Subject', 'Re: REPLACE ME: Laurier student interested in the [ROLE] role at [COMPANY]'],
  ['Follow-up Body', 'REPLACE ME\n\nHi [NAME],\n\nJust following up on my note below about the [ROLE] role at [COMPANY]. Happy to work around your schedule.\n\nThanks,\n<Your name>']
];

var DEFAULT_BIG_TECH = ['Google', 'Alphabet', 'Google DeepMind', 'Meta', 'Apple', 'Amazon',
  'Amazon Web Services', 'Microsoft', 'Netflix', 'Nvidia', 'Salesforce', 'Adobe', 'Oracle',
  'IBM', 'Intel', 'AMD', 'Qualcomm', 'Cisco', 'Uber', 'Airbnb', 'LinkedIn', 'Stripe', 'Tesla',
  'Spotify', 'Shopify', 'Snap', 'Pinterest', 'Databricks', 'OpenAI', 'Anthropic', 'Palantir',
  'Bloomberg', 'ByteDance', 'TikTok', 'DoorDash', 'Coinbase', 'Figma', 'Datadog', 'Snowflake'];

// Career sites checked directly. This only fills a new Watchlist tab; edit the tab after that.
var W = { COMPANY: 1, LINK: 2, ON: 3, CHECKED: 4, FOUND: 5, STATUS: 6 };
var W_HEADERS = ['Company', 'Careers link', 'On', 'Last check', 'Internships found', 'Status'];
var DEFAULT_WATCHLIST = [
  ['BMO', 'https://bmo.wd3.myworkdayjobs.com/Campus'],
  ['RBC', 'https://rbc.wd3.myworkdayjobs.com/RBCEARLYTALENT1'],
  ['TD', 'https://td.wd3.myworkdayjobs.com/TD_Bank_Careers'],
  ['CIBC', 'https://cibc.wd3.myworkdayjobs.com/campus'],
  ['TMX Group', 'https://tmx.wd3.myworkdayjobs.com/TMX_Careers'],
  ['Sun Life', 'https://sunlife.wd3.myworkdayjobs.com/Campus'],
  ['Manulife', 'https://manulife.wd3.myworkdayjobs.com/MFCJH_Jobs'],
  ['Interac', 'https://interac.wd3.myworkdayjobs.com/Interac'],
  ['OMERS', 'https://omers.wd3.myworkdayjobs.com/omers_external'],
  ['Canadian Tire', 'https://canadiantirecorporation.wd3.myworkdayjobs.com/Enterprise_External_Careers_Site'],
  ['Wealthsimple', 'https://jobs.ashbyhq.com/wealthsimple'],
  ['1Password', 'https://jobs.ashbyhq.com/1password'],
  ['Cohere', 'https://jobs.ashbyhq.com/cohere'],
  ['Georgian', 'https://jobs.ashbyhq.com/georgian'],
  ['Rivian VW Tech', 'https://jobs.ashbyhq.com/rivianvw.tech'],
  ['Faire', 'https://boards.greenhouse.io/faire'],
  ['Geotab', 'https://boards.greenhouse.io/internshiplist2000'],
  ['DoorDash Canada', 'https://boards.greenhouse.io/doordashcanada'],
  ['Kepler Communications', 'https://jobs.lever.co/kepler'],
  ['Waabi', 'https://jobs.lever.co/waabi']
];

// ═════════════════════════════ Menu & triggers ═════════════════════════════

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Job Hunt')
    .addItem('1. Set up sheets (safe to re-run)', 'setup')
    .addItem('2. Install automatic triggers', 'installTriggers')
    .addSeparator()
    .addItem('Scrape postings now', 'scrapeJob')
    .addItem('Find contacts now', 'contactsJob')
    .addItem('Check replies now', 'morningJob')
    .addItem('Send test alert', 'testAlert')
    .addToUi();
}

function installTriggers() {
  var names = ['scrapeJob', 'morningJob', 'onEditInstalled', 'refreshCountrySlicer'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (names.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('scrapeJob').timeBased().everyHours(6).create();
  ScriptApp.newTrigger('morningJob').timeBased().atHour(7).everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger('onEditInstalled').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  toast_('Triggers installed: scrape every 6h, reply check daily ~7 AM, Applied watcher.');
}

/** Every 6 hours: scrape, cap, tier, alert, then contacts + drafts with leftover time. */
function scrapeJob() {
  runLocked_('scrapeJob', function (deadline) {
    scrapeAll_(deadline);
    findContacts_(deadline);
    buildDrafts_(deadline);
    flushSmsQueue_();
  });
}

function contactsJob() {
  runLocked_('contactsJob', function (deadline) {
    findContacts_(deadline);
    buildDrafts_(deadline);
  });
}

/** Daily ~7 AM: reply check, follow-up pages, day counts, overnight texts. */
function morningJob() {
  runLocked_('morningJob', function (deadline) {
    checkReplies_(deadline);
    refreshDays_();
    flushSmsQueue_();
  });
}

/** Installable onEdit. */
function onEditInstalled(e) {
  try {
    var sh = e.range.getSheet();
    if (e.range.getRow() < 2) return;
    var single = e.range.getNumRows() === 1 && e.range.getNumColumns() === 1;

    if (sh.getName() === SHEET.CONTACTS && single) {
      if (e.range.getColumn() === C.LINKEDIN) handleLinkedInPaste_(sh, e.range.getRow(), e.value);
      if (e.range.getColumn() === C.EMAIL && e.value) { buildDrafts_(Date.now() + 60 * 1000); toast_('Gmail draft created.'); }
      return;
    }
    if (sh.getName() !== SHEET.POSTINGS || e.range.getNumColumns() !== 1) return;

    if (e.range.getColumn() === P.TIER) {
      var n = e.range.getNumRows();
      var vals = []; for (var i = 0; i < n; i++) vals.push(['Manual']);
      sh.getRange(e.range.getRow(), P.TIER_REASON, n, 1).setValues(vals);
    }
    if (e.range.getColumn() === P.APPLIED && single && String(e.value).toUpperCase() === 'TRUE') {
      var lock = LockService.getScriptLock();
      if (!lock.tryLock(2000)) { toast_('A job is running; contacts will be found on the next run.'); return; }
      try {
        var deadline = Date.now() + TIME_BUDGET_MS;
        toast_('Finding contacts…');
        findContacts_(deadline, [e.range.getRow()]);
        buildDrafts_(deadline);
        toast_('Contacts updated.');
      } finally { lock.releaseLock(); }
    }
  } catch (err) {
    notifyError_('onEditInstalled', err);
  }
}

function runLocked_(name, fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) { console.log(name + ': another job is running, skipping'); return; }
  try {
    fn(Date.now() + TIME_BUDGET_MS);
  } catch (err) {
    console.error(err);
    notifyError_(name, err);
  } finally {
    lock.releaseLock();
  }
}

// ═════════════════════════════ Setup ═════════════════════════════

function setup() {
  var ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  ensureSettings_(getOrCreate_(ss, SHEET.SETTINGS));
  var cap = maxPostings_();

  // Postings
  var p = getOrCreate_(ss, SHEET.POSTINGS);
  if (p.getMaxColumns() < P_HEADERS.length) p.insertColumnsAfter(p.getMaxColumns(), P_HEADERS.length - p.getMaxColumns());
  p.getRange(1, 1, 1, P_HEADERS.length).setValues([P_HEADERS]).setFontWeight('bold')
    .setBackground('#1f2937').setFontColor('#ffffff');
  p.setFrozenRows(1);
  p.hideColumns(P.ID, P_HEADERS.length - P.ID + 1);
  [[P.COMPANY, 180], [P.ROLE, 340], [P.LOCATION, 220], [P.POSTING, 70], [P.TIER, 50],
   [P.APPLIED, 70], [P.DAYS, 120], [P.COUNTRY, 110]].forEach(function (w) { p.setColumnWidth(w[0], w[1]); });
  if (p.getLastRow() <= cap + 1) sizeRows_(p, cap + 1);
  p.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=AND($O2<>"",$O2=FALSE)')
      .setFontColor('#9ca3af').setBackground('#f3f4f6').setRanges([p.getRange('A2:H')]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('A')
      .setBackground('#dcfce7').setBold(true).setRanges([p.getRange('E2:E')]).build()
  ]);
  addCountrySlicer_(p, cap);

  // Contacts
  var c = getOrCreate_(ss, SHEET.CONTACTS);
  if (c.getMaxColumns() < C_HEADERS.length) c.insertColumnsAfter(c.getMaxColumns(), C_HEADERS.length - c.getMaxColumns());
  c.getRange(1, 1, 1, C_HEADERS.length).setValues([C_HEADERS]).setFontWeight('bold')
    .setBackground('#1f2937').setFontColor('#ffffff');
  c.setFrozenRows(1);
  c.hideColumns(C.CONF, C_HEADERS.length - C.CONF + 1);
  [[C.ROLE, 260], [C.LINKEDIN, 230], [C.EMAIL_MSG, 320], [C.LI_MSG, 320],
   [C.EMAIL_STATUS, 190], [C.LI_STATUS, 190]].forEach(function (w) { c.setColumnWidth(w[0], w[1]); });
  var colors = {};
  colors[STATUS.REPLIED] = '#dcfce7'; colors[STATUS.W1] = '#fef9c3';
  colors[STATUS.W2] = '#fed7aa'; colors[STATUS.CNC] = '#fecaca';
  c.setConditionalFormatRules(Object.keys(colors).map(function (s) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(s)
      .setBackground(colors[s]).setRanges([c.getRange('K2:L')]).build();
  }));
  if (c.getMaxRows() > 200 && c.getLastRow() < 2) c.deleteRows(201, c.getMaxRows() - 200);

  // Templates, Big Tech, Cache
  var t = getOrCreate_(ss, SHEET.TEMPLATES);
  if (t.getLastRow() < 2) {
    t.getRange(1, 1, 1, 2).setValues([['Template', 'Text (placeholders: [NAME] [COMPANY] [ROLE] [LOCATION])']]).setFontWeight('bold');
    t.getRange(2, 1, DEFAULT_TEMPLATES.length, 2).setValues(DEFAULT_TEMPLATES).setWrap(true);
    t.setColumnWidth(1, 160); t.setColumnWidth(2, 600);
  }
  var b = getOrCreate_(ss, SHEET.BIGTECH);
  if (b.getLastRow() < 2) {
    b.getRange(1, 1).setValue('Company (always Tier A)').setFontWeight('bold');
    b.getRange(2, 1, DEFAULT_BIG_TECH.length, 1).setValues(DEFAULT_BIG_TECH.map(function (x) { return [x]; }));
    b.setColumnWidth(1, 240);
  }
  var w = getOrCreate_(ss, SHEET.WATCH);
  if (w.getLastRow() < 1) {
    w.getRange(1, 1, 1, W_HEADERS.length).setValues([W_HEADERS]).setFontWeight('bold')
      .setBackground('#1f2937').setFontColor('#ffffff');
    w.setFrozenRows(1);
    w.getRange(2, 1, DEFAULT_WATCHLIST.length, 3).setValues(DEFAULT_WATCHLIST.map(function (x) { return [x[0], x[1], true]; }));
    w.getRange(2, W.ON, DEFAULT_WATCHLIST.length, 1).insertCheckboxes();
    [[W.COMPANY, 180], [W.LINK, 480], [W.CHECKED, 130], [W.FOUND, 130], [W.STATUS, 300]].forEach(function (x) { w.setColumnWidth(x[0], x[1]); });
  }
  var cache = getOrCreate_(ss, SHEET.CACHE);
  if (cache.getLastRow() < 1) cache.getRange(1, 1, 1, 3).setValues([['Company', 'Contacts JSON', 'Updated']]);
  cache.hideSheet();

  var def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
  ss.setActiveSheet(p);
  toast_('Sheets ready. Next: add API keys in Script Properties (optional), then Job Hunt > Install automatic triggers.');
}

function ensureSettings_(s) {
  if (s.getLastRow() < 1) {
    s.getRange(1, 1, 1, 2).setValues([['Setting', 'Value']]).setFontWeight('bold');
    s.setColumnWidth(1, 230); s.setColumnWidth(2, 240);
  }
  var have = {};
  if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, 1).getValues()
    .forEach(function (r, i) { have[r[0]] = i + 2; });
  DEFAULT_SETTINGS.forEach(function (kv) {
    if (!have[kv[0]]) { var row = s.getLastRow() + 1; s.getRange(row, 1, 1, 2).setValues([kv]); have[kv[0]] = row; }
  });
  Object.keys(SETTING_OPTIONS).forEach(function (k) {
    s.getRange(have[k], 2).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(SETTING_OPTIONS[k], true).build());
  });
}

/** Checkbox slicer on Country; falls back to a normal filter if slicers aren't available. */
function addCountrySlicer_(sh, cap) {
  var range = sh.getRange(1, 1, cap + 1, P_HEADERS.length);
  try {
    var mine = sh.getSlicers().filter(function (s) { return s.getTitle() === 'Country'; });
    if (mine.length) { mine.forEach(function (s) { s.setRange(range); }); return; }
    sh.insertSlicer(range, 1, P.COUNTRY + 2)
      .setColumnFilterCriteria(P.COUNTRY, SpreadsheetApp.newFilterCriteria().setHiddenValues([]).build())
      .setTitle('Country');
  } catch (err) {
    console.log('Slicer unavailable, using a filter instead: ' + err);
    if (!sh.getFilter()) range.createFilter();
  }
}

function getOrCreate_(ss, name) { return ss.getSheetByName(name) || ss.insertSheet(name); }

// ═════════════════════════════ Scraping + 1,000-row cap ═════════════════════════════

function scrapeAll_(deadline) {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POSTINGS);
  if (!sh) throw new Error('Run setup first.');
  var cap = maxPostings_();
  var include = getSettings_()['Include countries'] || 'USA + Canada';

  // 1. Fetch + parse
  var scraped = [], failures = [];
  SOURCES.forEach(function (src) {
    try {
      var resps = UrlFetchApp.fetchAll(src.urls.map(function (u) { return { url: u, muteHttpExceptions: true }; }));
      resps.forEach(function (r, i) {
        if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode() + ' for ' + src.urls[i]);
        var text = r.getContentText();
        var items = src.type === 'json'
          ? parseSimplifyJson_(JSON.parse(text), src.name, src.mode)
          : src.type === 'coawp' ? parseCoawp_(JSON.parse(text), src.name)
          : parseSpeedyMarkdown_(text, src.name);
        if (src.ai) items.forEach(function (x) { x.ai = true; });
        scraped = scraped.concat(items);
      });
    } catch (err) { failures.push(src.name + ': ' + err.message); }
  });

  var watch = scrapeWatchlist_(deadline);
  scraped = scraped.concat(watch.items);

  // 2. Merge with what's already in the sheet
  var existing = readPostings_(sh);
  var merged = mergePostings_(existing, scraped);
  merged.updates.forEach(function (u) {
    if (u.sources) existing[u.index][P.SOURCES - 1] = u.sources;
    if (u.location) existing[u.index][P.LOCATION - 1] = u.location;
  });
  existing.forEach(function (row, i) {
    if (merged.seen[i]) { row[P.MISS - 1] = 0; row[P.OPEN - 1] = true; }
    // Don't count a miss when the career site it came from couldn't be read this time
    else if (!failures.length && !String(row[P.SOURCES - 1]).split(/,\s*/).some(function (n) { return watch.failed[n]; })) {
      var miss = Number(row[P.MISS - 1] || 0) + 1;
      row[P.MISS - 1] = miss;
      if (miss >= 2) row[P.OPEN - 1] = false;
    }
    row[P.COUNTRY - 1] = countryOf_(row[P.LOCATION - 1]);
  });

  // 3. Rows for new postings that match the country setting
  var bigTech = getBigTech_();
  var now = new Date();
  var candidates = merged.newPostings
    .filter(function (x) { return countryAllowed_(countryOf_(x.locations.join('; ')), include); })
    .map(function (x) { return postingRow_(x, rulesTier_(x, bigTech), now); });

  // 4. Apply the cap and rewrite the sheet in one pass
  var picked = applyCap_(existing, candidates, cap, include);
  writePostings_(sh, picked.rows, cap);
  if (picked.evictedIds.length) removeUnstartedContacts_(picked.evictedIds);

  // 5. Tier new rows with Jev
  tierPending_(sh, deadline);

  // 6. Alerts
  if (failures.length) notifyError_('scrape', new Error('Some sources failed; closed-posting check skipped this run.\n' + failures.join('\n')));
  if (picked.addedIds.length) alertNewPostings_(sh, picked.addedIds);
}

/**
 * Keeps at most `cap` rows. Applied rows always stay. The rest compete for the remaining
 * slots: open, country-allowed postings, newest posting date first. Closed or filtered-out
 * postings lose their slot first. Returns { rows, addedIds, evictedIds }.
 */
function applyCap_(existing, candidates, cap, include) {
  var applied = [], pool = [], evicted = [];
  existing.forEach(function (r) {
    if (r[P.APPLIED - 1] === true) applied.push(r);
    else if (r[P.OPEN - 1] !== false && countryAllowed_(r[P.COUNTRY - 1], include)) pool.push(r);
    else evicted.push(r);
  });
  pool = pool.concat(candidates);
  pool.sort(function (a, b) { return postedTime_(b) - postedTime_(a); });
  var slots = Math.max(0, cap - applied.length);
  var keep = pool.slice(0, slots);
  var dropped = pool.slice(slots);

  var candIds = {};
  candidates.forEach(function (r) { candIds[r[P.ID - 1]] = true; });
  var addedIds = keep.filter(function (r) { return candIds[r[P.ID - 1]]; }).map(function (r) { return r[P.ID - 1]; });
  var evictedIds = evicted.concat(dropped)
    .filter(function (r) { return !candIds[r[P.ID - 1]]; })
    .map(function (r) { return r[P.ID - 1]; });

  var rows = applied.concat(keep);
  rows.sort(function (a, b) {
    var d = toTime_(b[P.DATE_ADDED - 1]) - toTime_(a[P.DATE_ADDED - 1]);
    return d !== 0 ? d : postedTime_(b) - postedTime_(a);
  });
  return { rows: rows, addedIds: addedIds, evictedIds: evictedIds };
}

function postedTime_(r) { return toTime_(r[P.POSTED - 1]) || toTime_(r[P.DATE_ADDED - 1]); }
function toTime_(v) { if (!v) return 0; var t = (v instanceof Date) ? v.getTime() : new Date(v).getTime(); return isNaN(t) ? 0 : t; }

function countryAllowed_(country, include) {
  if (include === 'All countries') return true;
  if (include === 'Canada only') return country === 'Canada' || country === 'USA + Canada';
  if (include === 'USA only') return country === 'USA' || country === 'USA + Canada';
  return country !== 'Other';
}

function readPostings_(sh) {
  var last = sh.getLastRow();
  return last > 1 ? sh.getRange(2, 1, last - 1, P_HEADERS.length).getValues() : [];
}

/** Rewrites the whole Postings body in one pass and trims the sheet to exactly cap+1 rows. */
function writePostings_(sh, rows, cap) {
  sizeRows_(sh, cap + 1);
  var body = sh.getRange(2, 1, cap, P_HEADERS.length);
  body.clearContent();
  body.clearDataValidations();
  var n = rows.length;
  if (!n) return;
  var today = dayStr_(new Date());
  rows.forEach(function (r) {
    r[P.POSTING - 1] = 'Apply';
    r[P.DAYS - 1] = daysBetween_(r[P.DATE_ADDED - 1], today);
    r[P.APPLIED - 1] = r[P.APPLIED - 1] === true;
  });
  sh.getRange(2, 1, n, P_HEADERS.length).setValues(rows);
  sh.getRange(2, P.POSTING, n, 1).setRichTextValues(rows.map(function (r) { return [link_('Apply', r[P.URL - 1])]; }));
  sh.getRange(2, P.TIER, n, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['A', 'B'], true).build());
  sh.getRange(2, P.APPLIED, n, 1).insertCheckboxes();
  sh.getRange(2, 1, n, P.COUNTRY).setFontWeight('normal').setFontColor('#111827');
  sh.getRange(2, P.DATE_ADDED, n, 1).setNumberFormat('yyyy-mm-dd hh:mm');
  sh.getRange(2, P.POSTED, n, 1).setNumberFormat('yyyy-mm-dd');
}

/** Daily refresh of Days Since Added without rewriting anything else. */
function refreshDays_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POSTINGS);
  var last = sh.getLastRow();
  if (last < 2) return;
  var today = dayStr_(new Date());
  var added = sh.getRange(2, P.DATE_ADDED, last - 1, 1).getValues();
  sh.getRange(2, P.DAYS, last - 1, 1).setValues(added.map(function (r) { return [daysBetween_(r[0], today)]; }));
}

function daysBetween_(date, todayStr) {
  if (!date) return '';
  var d = (date instanceof Date) ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  return Math.round((Date.parse(todayStr) - Date.parse(dayStr_(d))) / 86400000);
}

function sizeRows_(sh, want) {
  var max = sh.getMaxRows();
  if (max < want) sh.insertRowsAfter(max, want - max);
  else if (max > want) sh.deleteRows(want + 1, max - want);
}

function postingRow_(x, tier, now) {
  var row = new Array(P_HEADERS.length).fill('');
  row[P.COMPANY - 1] = x.company;
  row[P.ROLE - 1] = x.role;
  row[P.LOCATION - 1] = x.locations.join('; ');
  row[P.POSTING - 1] = 'Apply';
  row[P.TIER - 1] = tier.tier;
  row[P.APPLIED - 1] = false;
  row[P.COUNTRY - 1] = countryOf_(row[P.LOCATION - 1]);
  row[P.ID - 1] = 'P-' + Utilities.getUuid().slice(0, 8);
  row[P.DATE_ADDED - 1] = now;
  row[P.DEDUPE - 1] = x.dedupe;
  row[P.URLKEY - 1] = x.urlKey;
  row[P.URL - 1] = x.url;
  row[P.SOURCES - 1] = x.sources.join(', ');
  row[P.OPEN - 1] = true;
  row[P.TIER_REASON - 1] = tier.reason;
  row[P.MISS - 1] = 0;
  row[P.SECTION - 1] = x.section || '';
  row[P.CATEGORY - 1] = x.category || '';
  row[P.POSTED - 1] = x.posted ? new Date(x.posted) : '';
  return row;
}

// ── Parsing / dedupe (pure functions) ──

function parseSimplifyJson_(data, source, mode) {
  var out = [];
  (data || []).forEach(function (x) {
    if (!x || x.active !== true || x.is_visible === false) return;
    if (mode === 'terms') {
      if (!(x.terms || []).some(function (t) { return /summer\s*2027/i.test(t); })) return;
    } else if (!/summer/i.test(String(x.season || ''))) return;
    if (!x.url || !x.company_name || !x.title) return;
    out.push({ company: cleanText_(x.company_name), role: cleanText_(x.title),
      locations: (x.locations || []).map(cleanText_).filter(Boolean),
      url: String(x.url).trim(), source: source, section: '', category: x.category || '',
      posted: x.date_posted ? x.date_posted * 1000 : 0 });
  });
  return out;
}

function parseSpeedyMarkdown_(md, source, nowMs) {
  var now = nowMs || Date.now();
  var out = [], section = '', cols = null;
  String(md).split('\n').forEach(function (line) {
    var h = line.match(/^#{2,4}\s+(.*)$/);
    if (h) { section = h[1].replace(/:[a-z0-9_+-]+:/gi, '').trim(); cols = null; return; }
    if (line.charAt(0) !== '|') { if (line.trim()) cols = null; return; }
    var cells = line.split('|').slice(1, -1).map(function (s) { return s.trim(); });
    if (/^-+$/.test(cells[0].replace(/[:\s]/g, ''))) return;
    if (cells[0] === 'Company') { cols = {}; cells.forEach(function (n, i) { cols[n] = i; }); return; }
    if (!cols || cols.Posting === undefined) return;
    var href = (cells[cols.Posting] || '').match(/href="([^"]+)"/);
    if (!href) return;
    var company = cleanText_(stripTags_(cells[cols.Company]));
    var role = cleanText_(stripTags_(cells[cols.Position]));
    if (!company || !role) return;
    var loc = cleanText_(stripTags_(cells[cols.Location] || ''));
    out.push({ company: company, role: role, locations: loc ? [loc] : [],
      url: decodeEntities_(href[1]).trim(), source: source, section: section, category: '',
      posted: ageToTime_(cols.Age !== undefined ? cells[cols.Age] : '', now) });
  });
  return out;
}

/** coawp.com listings.json. Roles with no term listed are kept, since most just don't say. */
function parseCoawp_(data, source) {
  var skip = { design: true, product_project: true };
  return (data || []).filter(function (x) {
    if (!x || !x.apply_url || !x.company || !x.title || skip[x.category]) return false;
    return !(x.terms || []).length || x.terms.indexOf('Summer 2027') >= 0;
  }).map(function (x) {
    return { company: cleanText_(x.company), role: cleanText_(x.title),
      locations: (x.locations || []).map(function (l) { return cleanText_(l) + ', Canada'; }),
      url: String(x.apply_url).trim(), source: source, section: '', category: '',
      posted: x.posted ? Date.parse(x.posted + 'T12:00:00Z') : 0 };
  });
}

/** "5d" → timestamp 5 days ago. */
function ageToTime_(age, now) {
  var m = String(age || '').match(/(\d+)\s*(mo|h|d|w)/i);
  if (!m) return 0;
  var mult = { h: 3600e3, d: 86400e3, w: 7 * 86400e3, mo: 30 * 86400e3 }[m[2].toLowerCase()];
  return now - Number(m[1]) * mult;
}

function stripTags_(s) { return String(s || '').replace(/<br\s*\/?>/gi, '; ').replace(/<[^>]+>/g, ' '); }
function decodeEntities_(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}
function cleanText_(s) { return decodeEntities_(String(s || '')).replace(/\s+/g, ' ').trim(); }

var TRACKING_PARAM = /^(utm_[^=]*|ref|refs|referrer|source|src|gh_src|lever-source[^=]*|lever-origin|jobsource|trk)=/;

function urlKey_(url) {
  var u = String(url || '').trim().toLowerCase();
  var gh = u.match(/[?&]gh_jid=(\d+)/) || u.match(/greenhouse\.io\/.*?\/jobs\/(\d+)/);
  if (gh) return 'gh:' + gh[1];
  u = u.replace(/^https?:\/\//, '').replace(/^www\./, '').split('#')[0];
  var parts = u.split('?');
  var keep = (parts[1] || '').split('&').filter(function (p) { return p && !TRACKING_PARAM.test(p); }).sort();
  return parts[0].replace(/\/+$/, '') + (keep.length ? '?' + keep.join('&') : '');
}

function normCompany_(s) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ')
    .replace(/\b(inc|llc|ltd|corp|corporation|co|company|the)\b\.?/g, ' ').replace(/[^a-z0-9]/g, '');
}

function normRole_(s) {
  return String(s || '').toLowerCase()
    .replace(/\b(summer|fall|winter|spring)\s*'?(20)?\d\d\b/g, ' ')
    .replace(/\b20\d\d\b/g, ' ')
    .replace(/\binternship\b/g, 'intern')
    .replace(/[-–(,]\s*(us|usa|u\.s\.|united states|canada|remote)\s*\)?\s*$/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function firstCity_(locs) {
  var l = (locs && locs[0]) || '';
  return l.replace(/\+\s*\d+/, '').split(',')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
}

function dedupeKey_(x) { return normCompany_(x.company) + '|' + normRole_(x.role) + '|' + firstCity_(x.locations); }

function mergePostings_(existingRows, scraped) {
  var byUrl = {}, byKey = {};
  existingRows.forEach(function (row, i) {
    if (row[P.URLKEY - 1]) byUrl[row[P.URLKEY - 1]] = { kind: 'row', index: i };
    if (row[P.DEDUPE - 1]) byKey[row[P.DEDUPE - 1]] = { kind: 'row', index: i };
  });
  var seen = {}, updatesByIndex = {}, newPostings = [];
  scraped.forEach(function (x) {
    x.urlKey = urlKey_(x.url);
    x.dedupe = dedupeKey_(x);
    var hit = byUrl[x.urlKey] || byKey[x.dedupe];
    if (hit && hit.kind === 'row') {
      seen[hit.index] = true;
      var row = existingRows[hit.index];
      var u = updatesByIndex[hit.index] || (updatesByIndex[hit.index] = { index: hit.index });
      var srcs = String(u.sources || row[P.SOURCES - 1] || '').split(/,\s*/).filter(Boolean);
      if (srcs.indexOf(x.source) < 0) { srcs.push(x.source); u.sources = srcs.join(', '); }
      var curLoc = String(u.location || row[P.LOCATION - 1] || '');
      var newLoc = x.locations.join('; ');
      if (newLoc && (!curLoc || (/\+\s*\d/.test(curLoc) && !/\+\s*\d/.test(newLoc) && newLoc.length > curLoc.length))) u.location = newLoc;
    } else if (hit && hit.kind === 'new') {
      var p = newPostings[hit.index];
      if (p.sources.indexOf(x.source) < 0) p.sources.push(x.source);
      if (x.ai) p.ai = true;
      if (!p.section && x.section) p.section = x.section;
      if (!p.category && x.category) p.category = x.category;
      if (x.posted && (!p.posted || x.posted > p.posted)) p.posted = x.posted;
      var pl = p.locations.join('; '), xl = x.locations.join('; ');
      if (xl && (!pl || (/\+\s*\d/.test(pl) && !/\+\s*\d/.test(xl)))) p.locations = x.locations;
    } else {
      x.sources = [x.source];
      newPostings.push(x);
      var ref = { kind: 'new', index: newPostings.length - 1 };
      byUrl[x.urlKey] = ref; byKey[x.dedupe] = ref;
    }
  });
  return { newPostings: newPostings,
    updates: Object.keys(updatesByIndex).map(function (k) { return updatesByIndex[k]; }), seen: seen };
}

// ═════════════════════════════ Watchlist ═════════════════════════════

var INTERN_TITLE = /\b(intern|interns|internship|co-?op|student)\b/i;
var TECH_TITLE = /\b(software|developer|engineer|engineering|full[- ]?stack|front[- ]?end|back[- ]?end|web|mobile|devops|cloud|data|analytics|analyst|ai|ml|machine learning|technology|technical|it|systems?|digital|automation|cyber\w*|security|qa|platform|quant\w*)\b/i;
var OTHER_TERM = /\b(fall|winter|spring)\s+20\d\d\b/i;

function wantedTitle_(title) {
  return INTERN_TITLE.test(title) && TECH_TITLE.test(title) && (/summer/i.test(title) || !OTHER_TERM.test(title));
}

/** Works out which job system a careers link uses, or null if it isn't one of the four supported. */
function careerSite_(link) {
  var m;
  if ((m = link.match(/^https?:\/\/(([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com)\/(?:[a-z]{2}-[a-z]{2}\/)?([^\/?#]+)/i))) {
    return { type: 'workday', home: 'https://' + m[1] + '/' + m[3], api: 'https://' + m[1] + '/wday/cxs/' + m[2] + '/' + m[3] + '/jobs' };
  }
  if ((m = link.match(/greenhouse\.io\/([\w-]+)/i))) return { type: 'greenhouse', api: 'https://boards-api.greenhouse.io/v1/boards/' + m[1] + '/jobs' };
  if ((m = link.match(/jobs\.lever\.co\/([^\/?#]+)/i))) return { type: 'lever', api: 'https://api.lever.co/v0/postings/' + m[1] + '?mode=json' };
  if ((m = link.match(/jobs\.ashbyhq\.com\/([^\/?#]+)/i))) return { type: 'ashby', api: 'https://api.ashbyhq.com/posting-api/job-board/' + m[1] };
  return null;
}

/** Workday only returns 20 jobs at a time, so search for the words that matter. The others return everything at once. */
function careerRequests_(site) {
  if (site.type !== 'workday') return [{ url: site.api, muteHttpExceptions: true }];
  var out = [];
  ['intern', 'co-op', 'student'].forEach(function (word) {
    [0, 20, 40].forEach(function (offset) {
      out.push({ url: site.api, method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        payload: JSON.stringify({ appliedFacets: {}, limit: 20, offset: offset, searchText: word }) });
    });
  });
  return out;
}

function parseCareerSite_(site, json, now) {
  if (site.type === 'workday') return (json.jobPostings || []).filter(function (j) { return j.externalPath; }).map(function (j) {
    // Jobs in several cities just say "3 Locations"; the link has the main one
    var loc = /^\d+ locations?$/i.test(j.locationsText || '')
      ? decodeURIComponent((j.externalPath.match(/^\/job\/([^\/]+)\//) || [])[1] || '').replace(/-+/g, ' ') : j.locationsText;
    return { role: j.title, locations: [loc], url: site.home + j.externalPath, posted: workdayPosted_(j.postedOn, now) };
  });
  if (site.type === 'greenhouse') return (json.jobs || []).map(function (j) {
    return { role: j.title, locations: [(j.location || {}).name], url: j.absolute_url, posted: Date.parse(j.first_published || '') || 0 };
  });
  if (site.type === 'lever') return json.map(function (j) {
    var c = j.categories || {};
    return { role: j.text, locations: c.allLocations || [c.location], url: j.hostedUrl, posted: j.createdAt || 0 };
  });
  return (json.jobs || []).filter(function (j) { return j.isListed !== false; }).map(function (j) {
    return { role: j.title, url: j.jobUrl, posted: Date.parse(j.publishedAt || '') || 0,
      locations: [j.location].concat((j.secondaryLocations || []).map(function (l) { return l.location; })) };
  });
}

/** "Posted 3 Days Ago" → timestamp. */
function workdayPosted_(text, now) {
  if (/today/i.test(text)) return now;
  if (/yesterday/i.test(text)) return now - 86400e3;
  var m = String(text || '').match(/(\d+)\+? day/i);
  return m ? now - Number(m[1]) * 86400e3 : 0;
}

/**
 * Checks every company ticked in the Watchlist tab. A site that fails shows its error in the Status
 * column instead of sending an email. Returns { items, failed: { sourceName: true } }.
 */
function scrapeWatchlist_(deadline) {
  var out = { items: [], failed: {} };
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.WATCH);
  if (!sh || sh.getLastRow() < 2) return out;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, W_HEADERS.length).getValues();
  rows.forEach(function (r) {
    if (!r[W.COMPANY - 1] || r[W.ON - 1] !== true) return;
    var source = 'Watchlist: ' + String(r[W.COMPANY - 1]).replace(/,/g, '');
    var now = Date.now(), found = {};
    try {
      if (now > deadline - 150 * 1000) throw new Error('Skipped, ran out of time');
      var site = careerSite_(String(r[W.LINK - 1]));
      if (!site) throw new Error('Not a Workday, Greenhouse, Lever or Ashby link');
      UrlFetchApp.fetchAll(careerRequests_(site)).forEach(function (resp) {
        if (resp.getResponseCode() !== 200) throw new Error('HTTP ' + resp.getResponseCode());
        parseCareerSite_(site, JSON.parse(resp.getContentText()), now).forEach(function (x) {
          if (!x.url || !wantedTitle_(x.role)) return;
          x.company = String(r[W.COMPANY - 1]); x.role = cleanText_(x.role); x.source = source;
          x.locations = x.locations.map(cleanText_).filter(Boolean);
          found[x.url] = x;
        });
      });
      r[W.STATUS - 1] = 'OK';
    } catch (err) {
      out.failed[source] = true;
      r[W.STATUS - 1] = err.message;
    }
    var items = Object.keys(found).map(function (u) { return found[u]; });
    out.items = out.items.concat(items);
    r[W.CHECKED - 1] = new Date();
    r[W.FOUND - 1] = items.length;
  });
  sh.getRange(2, W.CHECKED, rows.length, 3).setValues(rows.map(function (r) { return r.slice(W.CHECKED - 1, W.STATUS); }));
  return out;
}

// ═════════════════════════════ Country ═════════════════════════════

var US_STATES = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR'.split(' ');
var CA_PROVINCES = 'ON BC QC AB MB NS NB NL PE SK NT YT NU'.split(' ');
var US_WORDS = /\b(usa|u\.s\.a?\.?|united states|nyc|sf|south sf|bay area|silicon valley|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|seattle|boston|chicago|austin|atlanta|denver|los angeles)\b/i;
var CA_WORDS = /\b(canada|canadian|toronto|vancouver|montreal|montréal|ottawa|waterloo|kitchener|calgary|edmonton|mississauga|markham|halifax|winnipeg|quebec|québec|burnaby|brampton|vaughan|richmond hill|guelph|regina|saskatoon)\b/i;

/** "Toronto, ON; Seattle, WA" → "USA + Canada". Returns USA, Canada, USA + Canada, or Other. */
function countryOf_(location) {
  var us = false, ca = false;
  String(location || '').split(/;\s*/).forEach(function (part) {
    if (!part.trim()) return;
    if (/canada/i.test(part)) { ca = true; return; }
    var found = false;
    (part.match(/,\s*([A-Z]{2})\b/g) || []).forEach(function (c) {
      var code = c.replace(/[^A-Z]/g, '');
      if (CA_PROVINCES.indexOf(code) >= 0) { ca = true; found = true; }
      else if (US_STATES.indexOf(code) >= 0) { us = true; found = true; }
    });
    if (found) return;
    if (/^\s*(LA|DC)\s*$/.test(part)) { us = true; return; }
    if (CA_WORDS.test(part)) ca = true;
    else if (US_WORDS.test(part)) us = true;
  });
  return us && ca ? 'USA + Canada' : ca ? 'Canada' : us ? 'USA' : 'Other';
}

// ═════════════════════════════ Tiering ═════════════════════════════

function isNYC_(locs) {
  return (locs || []).some(function (l) {
    return String(l).split(/;\s*/).some(function (part) {
      return /^\s*(new york( city)?|nyc|manhattan|brooklyn)\b/i.test(part);
    });
  });
}

function rulesTier_(x, bigTechSet) {
  if (isNYC_(x.locations)) return { tier: 'A', reason: 'NYC' };
  if (x.ai) return { tier: 'A', reason: 'AI repo' };
  if (bigTechSet[normCompany_(x.company)]) return { tier: 'A', reason: 'Big Tech list' };
  return { tier: 'B', reason: 'Jev pending' };
}

function getBigTech_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.BIGTECH);
  var set = {};
  if (!sh || sh.getLastRow() < 2) return set;
  sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) {
    var k = normCompany_(r[0]); if (k) set[k] = true;
  });
  return set;
}

function jevRequest_(row, model, key) {
  var body = {
    model: model,
    state: { company: row[P.COMPANY - 1], role: row[P.ROLE - 1], locations: row[P.LOCATION - 1],
      source: row[P.SOURCES - 1], list_section: row[P.SECTION - 1], category: row[P.CATEGORY - 1] },
    questions: {
      big_tech: { type: 'noul', instructions: 'Is `company` a big tech company?',
        criteria: { 'true': 'A large, widely known technology company, e.g. Google, Meta, Apple, Amazon, Microsoft, Nvidia, Netflix, Salesforce, Uber.',
          'false': 'A startup, a mid-size tech company, or a company outside the tech industry.' } },
      ml_ai: { type: 'noul', instructions: 'Is the internship described by `role` focused on machine learning or AI?',
        criteria: { 'true': 'The role centers on ML, AI, deep learning, LLMs, computer vision, NLP, or ML infrastructure.',
          'false': 'General software, data analytics, hardware, product, quant, or other work that is not ML/AI-focused.' } }
    }
  };
  return { url: 'https://api.typesafe.ai/v1/systemone', method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify(body), muteHttpExceptions: true };
}

function tierPending_(sh, deadline) {
  var key = prop_('JEV_API_KEY');
  if (!key) return;
  var rows = readPostings_(sh);
  var pending = [];
  rows.forEach(function (r, i) { if (r[P.TIER_REASON - 1] === 'Jev pending') pending.push(i); });
  if (!pending.length) return;
  var settings = getSettings_();
  var threshold = numSetting_(settings, 'Jev threshold', 0.6);
  var model = settings['Jev model'] || 'jev-latest';
  var tiers = rows.map(function (r) { return [r[P.TIER - 1]]; });
  var reasons = rows.map(function (r) { return [r[P.TIER_REASON - 1]]; });
  for (var b = 0; b < pending.length; b += 25) {
    if (Date.now() > deadline - 30 * 1000) break;
    var idx = pending.slice(b, b + 25);
    UrlFetchApp.fetchAll(idx.map(function (i) { return jevRequest_(rows[i], model, key); })).forEach(function (resp, j) {
      var i = idx[j];
      if (resp.getResponseCode() !== 200) return;
      var a = JSON.parse(resp.getContentText()).answers || {};
      var bt = a.big_tech ? Number(a.big_tech.noul) : 0;
      var ml = a.ml_ai ? Number(a.ml_ai.noul) : 0;
      if (bt >= threshold) { tiers[i] = ['A']; reasons[i] = ['Big tech ' + bt.toFixed(2)]; }
      else if (ml >= threshold) { tiers[i] = ['A']; reasons[i] = ['ML/AI ' + ml.toFixed(2)]; }
      else { tiers[i] = ['B']; reasons[i] = ['Jev B (big tech ' + bt.toFixed(2) + ', ML/AI ' + ml.toFixed(2) + ')']; }
    });
  }
  sh.getRange(2, P.TIER, tiers.length, 1).setValues(tiers);
  sh.getRange(2, P.TIER_REASON, reasons.length, 1).setValues(reasons);
}

// ═════════════════════════════ Contacts ═════════════════════════════

function findContacts_(deadline, onlyRows) {
  var ss = SpreadsheetApp.getActive();
  var ps = ss.getSheetByName(SHEET.POSTINGS);
  var cs = ss.getSheetByName(SHEET.CONTACTS);
  var rows = readPostings_(ps);
  if (!rows.length) return;
  var settings = getSettings_();
  var wantTierA = String(settings['Find contacts for'] || '').indexOf('Tier A') >= 0;
  var googleMode = String(settings['Contact search mode'] || '').indexOf('Google') >= 0;

  var targets = [];
  rows.forEach(function (r, i) {
    if (onlyRows && onlyRows.indexOf(i + 2) < 0) return;
    if (r[P.OPEN - 1] === false || r[P.CONTACTS - 1] === 'done' || !r[P.ID - 1]) return;
    if (r[P.APPLIED - 1] === true || (wantTierA && r[P.TIER - 1] === 'A')) targets.push(i);
  });

  if (targets.length && googleMode) {
    findContactsGoogle_(ps, cs, rows, targets, settings, deadline);
  } else if (targets.length) {
    if (!prop_('SERPER_API_KEY')) {
      var props = PropertiesService.getScriptProperties();
      if (!props.getProperty('WARNED_SERPER')) {
        notifyError_('findContacts', new Error('Add SERPER_API_KEY in Script Properties, or set Contact search mode to "' + MODE_GOOGLE + '".'));
        props.setProperty('WARNED_SERPER', '1');
      }
      toast_('No SERPER_API_KEY. Add it, or switch Contact search mode to Google links.');
    } else {
      var templates = getTemplates_();
      var cache = loadCache_();
      var hunterState = { exhausted: false };
      var marks = rows.map(function (r) { return [r[P.CONTACTS - 1]]; });
      var items = [];
      for (var t = 0; t < targets.length; t++) {
        if (Date.now() > deadline - 45 * 1000) break;
        var r = rows[targets[t]];
        getCompanyContacts_(r[P.COMPANY - 1], cache, settings, hunterState)
          .forEach(function (c) { items.push(contactItem_(r, c, templates)); });
        marks[targets[t]] = ['done'];
      }
      appendContacts_(cs, items);
      ps.getRange(2, P.CONTACTS, marks.length, 1).setValues(marks);
      saveCache_(cache);
      if (hunterState.exhausted) notifyError_('Hunter', new Error('Hunter credits ran out or the key was rejected. Contacts were saved without emails and will be retried.'));
    }
  }
  retryPendingEmails_(deadline);
}

function getCompanyContacts_(company, cache, settings, hunterState) {
  var k = normCompany_(company);
  if (cache[k]) return cache[k];
  var nRec = numSetting_(settings, 'Recruiters per company', 3);
  var nAlum = numSetting_(settings, 'Alumni per company', 3);
  var school = settings['School'] || 'Wilfrid Laurier';
  var rec = nRec > 0 ? linkedInResults_(serperSearch_(recruiterQuery_(company)), nRec) : [];
  var alum = nAlum > 0 ? linkedInResults_(serperSearch_(alumniQuery_(company, school)), nAlum + 3)
    .filter(function (a) { return !rec.some(function (r) { return r.url === a.url; }); }).slice(0, nAlum) : [];
  var out = [];
  rec.forEach(function (r) { out.push(buildContact_('Recruiter', r, company, hunterState)); });
  alum.forEach(function (r) { out.push(buildContact_('Alumni', r, company, hunterState)); });
  cache[k] = out;
  return out;
}

function buildContact_(type, result, company, hunterState) {
  var n = parseName_(result.title);
  var h = hunterFind_(n.first, n.last, company, hunterState);
  return { type: type, name: n.full, first: n.first, last: n.last, linkedin: result.url, email: h.email, conf: h.conf };
}

function recruiterQuery_(company) {
  return 'site:linkedin.com/in ("university recruiter" OR "campus recruiter" OR "technical recruiter" OR "talent acquisition") "' + String(company).replace(/"/g, '') + '"';
}
function alumniQuery_(company, school) {
  return 'site:linkedin.com/in "' + school + '" "' + String(company).replace(/"/g, '') + '"';
}
function googleUrl_(q) { return 'https://www.google.com/search?q=' + encodeURIComponent(q); }

function serperSearch_(query) {
  var resp = UrlFetchApp.fetch('https://google.serper.dev/search', {
    method: 'post', contentType: 'application/json', headers: { 'X-API-KEY': prop_('SERPER_API_KEY') },
    payload: JSON.stringify({ q: query, num: 10 }), muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw new Error('Serper HTTP ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 200));
  return JSON.parse(resp.getContentText()).organic || [];
}

var LINKEDIN_PROFILE = /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\/in\/[^/?#]+/i;

function linkedInResults_(organic, n) {
  var out = [], seen = {};
  (organic || []).forEach(function (o) {
    if (out.length >= n || !o || !LINKEDIN_PROFILE.test(o.link || '')) return;
    var url = o.link.split('?')[0].replace(/\/+$/, '');
    if (seen[url]) return;
    seen[url] = true;
    out.push({ url: url, title: o.title || '' });
  });
  return out;
}

function parseName_(title) {
  var raw = String(title || '').split(/\s+[-–—|]\s+/)[0];
  raw = raw.replace(/\(.*?\)/g, ' ').split(',')[0]
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ'’\-.\s]/g, ' ').replace(/\s+/g, ' ').trim();
  var parts = raw.split(' ').filter(function (p) { return p && !/^(mr|ms|mrs|dr)\.?$/i.test(p); });
  return { full: parts.join(' '), first: parts[0] || '',
    last: parts.length > 1 ? parts[parts.length - 1].replace(/\.$/, '') : '' };
}

/** "jane-doe-4b2a19" → "Jane Doe" */
function nameFromSlug_(url) {
  var slug = decodeURIComponent(String(url).split('/in/')[1] || '').split('/')[0];
  return slug.split('-').filter(function (p) { return p && !/\d/.test(p); })
    .map(function (p) { return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase(); }).join(' ');
}

function hunterFind_(first, last, company, hunterState) {
  var key = prop_('HUNTER_API_KEY');
  if (!key) return { email: '', conf: 'manual' };
  if (hunterState.exhausted) return { email: '', conf: 'pending' };
  if (!first || !last) return { email: '', conf: 'none' };
  var resp = UrlFetchApp.fetch('https://api.hunter.io/v2/email-finder?company=' + encodeURIComponent(company) +
    '&first_name=' + encodeURIComponent(first) + '&last_name=' + encodeURIComponent(last) +
    '&api_key=' + encodeURIComponent(key), { muteHttpExceptions: true });
  var code = resp.getResponseCode();
  if (code === 401 || code === 403 || code === 429) { hunterState.exhausted = true; return { email: '', conf: 'pending' }; }
  if (code !== 200) return { email: '', conf: 'none' };
  var d = (JSON.parse(resp.getContentText()) || {}).data || {};
  return d.email ? { email: d.email, conf: d.score == null ? '' : d.score } : { email: '', conf: 'none' };
}

function retryPendingEmails_(deadline) {
  if (!prop_('HUNTER_API_KEY')) return;
  var cs = SpreadsheetApp.getActive().getSheetByName(SHEET.CONTACTS);
  var data = readContacts_(cs);
  if (!data.length) return;
  var hunterState = { exhausted: false }, changed = false;
  data.forEach(function (r) {
    if (r[C.CONF - 1] !== 'pending' || hunterState.exhausted || Date.now() > deadline - 20 * 1000) return;
    var n = parseName_(r[C.NAME - 1]);
    var h = hunterFind_(n.first, n.last, r[C.COMPANY - 1], hunterState);
    if (h.conf === 'pending') return;
    r[C.EMAIL - 1] = h.email; r[C.CONF - 1] = h.conf;
    if (!h.email) { r[C.EMAIL_STATUS - 1] = STATUS.CNC; r[C.AUTO_STATUS - 1] = STATUS.CNC; }
    changed = true;
  });
  if (changed) writeColumns_(cs, data, [C.EMAIL, C.CONF, C.EMAIL_STATUS, C.AUTO_STATUS]);
}

/** Google links mode: reuse contacts you already filled for the company, else add one-click search placeholders. */
function findContactsGoogle_(ps, cs, rows, targets, settings, deadline) {
  var nRec = numSetting_(settings, 'Recruiters per company', 3);
  var nAlum = numSetting_(settings, 'Alumni per company', 3);
  var school = settings['School'] || 'Wilfrid Laurier';
  var templates = getTemplates_();
  var filled = {};
  readContacts_(cs).forEach(function (r) {
    var url = String(r[C.LINKEDIN - 1] || '');
    if (!LINKEDIN_PROFILE.test(url)) return;
    var k = normCompany_(r[C.COMPANY - 1]);
    var list = filled[k] || (filled[k] = []);
    if (!list.some(function (c) { return c.linkedin === url; })) {
      var n = parseName_(r[C.NAME - 1]);
      list.push({ type: r[C.TYPE - 1], name: r[C.NAME - 1], first: n.first, last: n.last,
        linkedin: url, email: r[C.EMAIL - 1], conf: r[C.CONF - 1] || 'manual' });
    }
  });
  var marks = rows.map(function (r) { return [r[P.CONTACTS - 1]]; });
  var items = [];
  targets.forEach(function (i) {
    if (Date.now() > deadline - 15 * 1000) return;
    var r = rows[i], company = r[P.COMPANY - 1];
    var have = filled[normCompany_(company)] || [];
    [['Recruiter', nRec, recruiterQuery_(company)], ['Alumni', nAlum, alumniQuery_(company, school)]].forEach(function (spec) {
      var reuse = have.filter(function (c) { return c.type === spec[0]; }).slice(0, spec[1]);
      reuse.forEach(function (c) { items.push(contactItem_(r, c, templates)); });
      for (var k = reuse.length; k < spec[1]; k++) {
        items.push(contactItem_(r, { type: spec[0], name: '', first: '', last: '', linkedin: '', email: '',
          conf: 'manual', searchUrl: googleUrl_(spec[2]),
          searchLabel: '🔎 Search Google (use result ' + (k + 1) + ')' }, templates));
      }
    });
    marks[i] = ['done'];
  });
  appendContacts_(cs, items);
  ps.getRange(2, P.CONTACTS, marks.length, 1).setValues(marks);
}

/** In the Contacts LinkedIn column: keep only LinkedIn profile URLs, then fill name, messages, and email if possible. */
function handleLinkedInPaste_(sh, rowNum, value) {
  var v = String(value || '').trim();
  if (!v) return;
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  var cell = sh.getRange(rowNum, C.LINKEDIN);
  if (!LINKEDIN_PROFILE.test(v)) {
    cell.setValue('');
    toast_('Not saved: only LinkedIn profile URLs (linkedin.com/in/…) are allowed.');
    return;
  }
  v = v.split('?')[0].split('#')[0].replace(/\/+$/, '');
  var r = sh.getRange(rowNum, 1, 1, C_HEADERS.length).getValues()[0];
  var name = String(r[C.NAME - 1] || '').trim() || nameFromSlug_(v);
  var n = parseName_(name);
  var templates = getTemplates_();
  var vars = { NAME: n.first || 'there', COMPANY: r[C.COMPANY - 1], ROLE: r[C.ROLE - 1], LOCATION: r[C.LOCATION - 1] };
  var email = r[C.EMAIL - 1], conf = r[C.CONF - 1];
  if (!email && prop_('HUNTER_API_KEY')) {
    var h = hunterFind_(n.first, n.last, r[C.COMPANY - 1], { exhausted: false });
    email = h.email; conf = h.email ? h.conf : 'manual';
  }
  cell.setRichTextValue(link_(v, v));
  sh.getRange(rowNum, C.NAME).setValue(name);
  sh.getRange(rowNum, C.EMAIL).setValue(email || '');
  sh.getRange(rowNum, C.CONF).setValue(conf || 'manual');
  if (!r[C.DRAFT_ID - 1]) {
    sh.getRange(rowNum, C.EMAIL_MSG).setValue('Subject: ' + fillTemplate_(templates['Email Subject'], vars) + '\n\n' + fillTemplate_(templates['Email Body'], vars));
    sh.getRange(rowNum, C.LI_MSG).setValue(fillTemplate_(templates['LinkedIn Message'], vars));
  }
  if (email) buildDrafts_(Date.now() + 60 * 1000);
  toast_(email ? 'Saved ' + name + ' and created a Gmail draft.' : 'Saved ' + name + '. Add an email to get a Gmail draft, or use LinkedIn.');
}

/** Returns { row, link } for one contact. */
function contactItem_(posting, c, templates) {
  var vars = { NAME: c.first || 'there', COMPANY: posting[P.COMPANY - 1], ROLE: posting[P.ROLE - 1], LOCATION: posting[P.LOCATION - 1] };
  var row = new Array(C_HEADERS.length).fill('');
  var status = c.email ? STATUS.NONE : ((c.conf === 'pending' || c.conf === 'manual') ? STATUS.NONE : STATUS.CNC);
  row[C.POSTING_ID - 1] = posting[P.ID - 1];
  row[C.COMPANY - 1] = posting[P.COMPANY - 1];
  row[C.ROLE - 1] = posting[P.ROLE - 1];
  row[C.TYPE - 1] = c.type;
  row[C.NAME - 1] = c.name;
  row[C.LINKEDIN - 1] = c.searchUrl ? c.searchLabel : c.linkedin;
  row[C.EMAIL - 1] = c.email;
  row[C.EMAIL_MSG - 1] = 'Subject: ' + fillTemplate_(templates['Email Subject'], vars) + '\n\n' + fillTemplate_(templates['Email Body'], vars);
  row[C.LI_MSG - 1] = fillTemplate_(templates['LinkedIn Message'], vars);
  row[C.EMAIL_STATUS - 1] = status;
  row[C.LI_STATUS - 1] = STATUS.NONE;
  row[C.CONF - 1] = c.conf;
  row[C.AUTO_STATUS - 1] = status;
  row[C.LOCATION - 1] = posting[P.LOCATION - 1];
  return { row: row, link: c.searchUrl || c.linkedin || '' };
}

function appendContacts_(cs, items) {
  if (!items.length) return;
  var start = cs.getLastRow() + 1, n = items.length;
  var max = cs.getMaxRows();
  if (start + n - 1 > max) cs.insertRowsAfter(max, start + n - 1 - max + 50);
  cs.getRange(start, 1, n, C_HEADERS.length).setValues(items.map(function (i) { return i.row; }));
  cs.getRange(start, C.LINKEDIN, n, 1).setRichTextValues(items.map(function (i) { return [link_(i.row[C.LINKEDIN - 1], i.link)]; }));
  cs.getRange(start, 1, n, 15).setFontWeight('normal').setFontColor('#111827').setBackground(null);
  cs.getRange(start, C.TYPE, n, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Recruiter', 'Alumni'], true).build());
  cs.getRange(start, C.EMAIL_STATUS, n, 2).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(STATUS_LIST, true).build());
  cs.getRange(start, C.EMAIL_MSG, n, 2).setWrap(true);
  cs.getRange(start, C.FIRST_SENT, n, 3).setNumberFormat('yyyy-mm-dd');
}

/** Deletes contacts for removed postings, but only if outreach never started. */
function removeUnstartedContacts_(postingIds) {
  var cs = SpreadsheetApp.getActive().getSheetByName(SHEET.CONTACTS);
  var data = readContacts_(cs);
  var ids = {};
  postingIds.forEach(function (id) { ids[id] = true; });
  for (var i = data.length - 1; i >= 0; i--) {
    var r = data[i];
    var untouched = !r[C.FIRST_SENT - 1] && r[C.LI_STATUS - 1] === STATUS.NONE &&
      (r[C.EMAIL_STATUS - 1] === STATUS.NONE || r[C.EMAIL_STATUS - 1] === STATUS.CNC);
    if (ids[r[C.POSTING_ID - 1]] && untouched) cs.deleteRow(i + 2);
  }
}

function fillTemplate_(tpl, vars) {
  return String(tpl || '').replace(/\[(NAME|COMPANY|ROLE|LOCATION)\]/g, function (_, k) { return vars[k] == null ? '' : vars[k]; });
}

function buildDrafts_(deadline) {
  var cs = SpreadsheetApp.getActive().getSheetByName(SHEET.CONTACTS);
  var data = readContacts_(cs);
  var links = [];
  data.forEach(function (r, i) {
    if (Date.now() > deadline - 15 * 1000) return;
    if (!r[C.EMAIL - 1] || r[C.DRAFT_ID - 1] || r[C.EMAIL_STATUS - 1] !== STATUS.NONE) return;
    var msg = String(r[C.EMAIL_MSG - 1]);
    var m = msg.match(/^Subject: (.*)\n\n([\s\S]*)$/);
    var draft = GmailApp.createDraft(r[C.EMAIL - 1], m ? m[1] : '', m ? m[2] : msg);
    r[C.DRAFT_ID - 1] = draft.getId();
    links.push([i + 2, draftUrl_(draft)]);
  });
  if (links.length) {
    writeColumns_(cs, data, [C.DRAFT_ID]);
    links.forEach(function (l) { cs.getRange(l[0], C.DRAFT_LINK).setRichTextValue(link_('Open draft', l[1])); });
  }
}

function draftUrl_(draft) { return 'https://mail.google.com/mail/u/0/#drafts?compose=' + draft.getMessage().getId(); }

// ═════════════════════════════ Outreach tracking ═════════════════════════════

function checkReplies_(deadline) {
  var cs = SpreadsheetApp.getActive().getSheetByName(SHEET.CONTACTS);
  var data = readContacts_(cs);
  if (!data.length) return;
  var settings = getSettings_();
  var bizDays = numSetting_(settings, 'Follow-up business days', 5);
  var templates = getTemplates_();
  var me = Session.getEffectiveUser().getEmail().toLowerCase();
  var today = dayStr_(new Date());
  var infoCache = {}, followupMade = {}, dueList = [], coldList = [], links = [];

  data.forEach(function (r, i) {
    if (Date.now() > deadline - 20 * 1000) return;
    var email = String(r[C.EMAIL - 1] || '').trim().toLowerCase();
    var status = r[C.EMAIL_STATUS - 1], auto = r[C.AUTO_STATUS - 1];
    if (!email || status === STATUS.REPLIED || status === STATUS.CNC) return;
    if (auto && status !== auto) return; // your manual change wins
    var info = infoCache[email] || (infoCache[email] = gmailInfo_(email, me));
    if (!info.sent.length) return;

    var lastSent = info.sent[info.sent.length - 1];
    var dueDate = addBusinessDays_(lastSent, bizDays);
    var due = dayStr_(dueDate);
    r[C.FIRST_SENT - 1] = info.sent[0];
    r[C.LAST_SENT - 1] = lastSent;
    r[C.DUE - 1] = dueDate;

    var next;
    if (info.replied) next = STATUS.REPLIED;
    else if (info.bounced) next = STATUS.CNC;
    else if (info.sent.length >= 2) next = today >= due ? STATUS.CNC : STATUS.W2;
    else next = STATUS.W1;

    if (next === STATUS.W1 && today >= due) {
      dueList.push(r);
      if (!r[C.FOLLOWUP_DRAFT - 1] && !followupMade[email]) {
        var vars = { NAME: parseName_(r[C.NAME - 1]).first || 'there', COMPANY: r[C.COMPANY - 1], ROLE: r[C.ROLE - 1], LOCATION: r[C.LOCATION - 1] };
        var subj = fillTemplate_(templates['Follow-up Subject'], vars) || ('Re: ' + info.subject);
        var d = GmailApp.createDraft(email, subj, fillTemplate_(templates['Follow-up Body'], vars));
        r[C.FOLLOWUP_DRAFT - 1] = d.getId();
        links.push([i + 2, draftUrl_(d)]);
        followupMade[email] = true;
      }
    }
    if (next === STATUS.CNC && status !== STATUS.CNC) {
      coldList.push(r);
      if (r[C.LI_STATUS - 1] !== STATUS.REPLIED) r[C.LI_STATUS - 1] = STATUS.CNC;
    }
    if (next === STATUS.REPLIED || next === STATUS.CNC) r[C.DUE - 1] = '';
    r[C.EMAIL_STATUS - 1] = next;
    r[C.AUTO_STATUS - 1] = next;
  });

  writeColumns_(cs, data, [C.FIRST_SENT, C.LAST_SENT, C.DUE, C.EMAIL_STATUS, C.LI_STATUS, C.AUTO_STATUS, C.FOLLOWUP_DRAFT]);
  links.forEach(function (l) { cs.getRange(l[0], C.DRAFT_LINK).setRichTextValue(link_('Open follow-up draft', l[1])); });

  if (dueList.length || coldList.length) {
    var sms = [];
    if (dueList.length) sms.push(dueList.length + ' follow-up' + (dueList.length > 1 ? 's' : '') + ' due today');
    if (coldList.length) sms.push(coldList.length + ' contact' + (coldList.length > 1 ? 's' : '') + ' went cold');
    var html = '';
    if (dueList.length) html += '<h3>Follow-ups due (drafts are ready in Gmail)</h3>' + contactTable_(dueList);
    if (coldList.length) html += '<h3>Marked "Could not contact"</h3>' + contactTable_(coldList);
    notify_('Job Hunt: ' + sms.join(', '), 'Job Hunt: ' + sms.join(', '), html + sheetLink_());
  }
}

function gmailInfo_(email, me) {
  var sent = [], subject = '';
  GmailApp.search('in:sent to:' + email, 0, 20).forEach(function (th) {
    th.getMessages().forEach(function (m) {
      var to = (m.getTo() + ',' + m.getCc()).toLowerCase();
      if (m.getFrom().toLowerCase().indexOf(me) >= 0 && to.indexOf(email) >= 0 && !m.isDraft()) {
        sent.push(m.getDate());
        if (!subject) subject = m.getSubject();
      }
    });
  });
  sent.sort(function (a, b) { return a - b; });
  var info = { sent: sent, subject: subject, replied: false, bounced: false };
  if (!sent.length) return info;
  var after = Utilities.formatDate(new Date(sent[0].getTime() - 86400000), TZ, 'yyyy/MM/dd');
  GmailApp.search('from:' + email + ' after:' + after, 0, 10).forEach(function (th) {
    th.getMessages().forEach(function (m) {
      if (m.getFrom().toLowerCase().indexOf(email) >= 0 && m.getDate() > sent[0]) info.replied = true;
    });
  });
  info.bounced = GmailApp.search('from:(mailer-daemon OR postmaster) "' + email + '" after:' + after, 0, 1).length > 0;
  return info;
}

function addBusinessDays_(date, n) {
  var d = new Date(date.getTime()), added = 0;
  while (added < n) { d.setDate(d.getDate() + 1); var w = d.getDay(); if (w !== 0 && w !== 6) added++; }
  return d;
}

function dayStr_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }

// ═════════════════════════════ Notifications ═════════════════════════════

function alertNewPostings_(sh, ids) {
  var idSet = {};
  ids.forEach(function (id) { idSet[id] = true; });
  var fresh = readPostings_(sh).filter(function (r) { return idSet[r[P.ID - 1]]; });
  fresh.sort(function (a, b) { return a[P.TIER - 1] < b[P.TIER - 1] ? -1 : a[P.TIER - 1] > b[P.TIER - 1] ? 1 : 0; });
  var nA = fresh.filter(function (r) { return r[P.TIER - 1] === 'A'; }).length;
  var props = PropertiesService.getScriptProperties();
  var initial = !props.getProperty('INITIAL_LOAD_DONE');
  props.setProperty('INITIAL_LOAD_DONE', '1');
  var headline = (initial ? 'Initial load: ' : '') + fresh.length + ' new posting' + (fresh.length === 1 ? '' : 's') + ' (' + nA + ' Tier A)';
  var shown = fresh.slice(0, 100);
  var html = '<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:13px">' +
    '<tr style="background:#1f2937;color:#fff"><th>Tier</th><th>Company</th><th>Role</th><th>Location</th><th>Country</th><th></th></tr>' +
    shown.map(function (r) {
      return '<tr style="border-bottom:1px solid #e5e7eb"><td><b>' + r[P.TIER - 1] + '</b></td><td>' + esc_(r[P.COMPANY - 1]) +
        '</td><td>' + esc_(r[P.ROLE - 1]) + '</td><td>' + esc_(r[P.LOCATION - 1]) + '</td><td>' + esc_(r[P.COUNTRY - 1]) +
        '</td><td><a href="' + esc_(r[P.URL - 1]) + '">Apply</a></td></tr>';
    }).join('') + '</table>' +
    (fresh.length > shown.length ? '<p>…and ' + (fresh.length - shown.length) + ' more in the sheet.</p>' : '');
  notify_('Job Hunt: ' + headline, 'Job Hunt: ' + headline, html + sheetLink_());
}

function contactTable_(rows) {
  return '<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:13px">' +
    '<tr style="background:#1f2937;color:#fff"><th>Name</th><th>Type</th><th>Company</th><th>Role</th><th>Email</th></tr>' +
    rows.map(function (r) {
      return '<tr style="border-bottom:1px solid #e5e7eb"><td>' + esc_(r[C.NAME - 1]) + '</td><td>' + esc_(r[C.TYPE - 1]) +
        '</td><td>' + esc_(r[C.COMPANY - 1]) + '</td><td>' + esc_(r[C.ROLE - 1]) + '</td><td>' + esc_(r[C.EMAIL - 1]) + '</td></tr>';
    }).join('') + '</table>';
}

function notify_(smsText, subject, html) {
  MailApp.sendEmail({ to: prop_('ALERT_EMAIL') || Session.getEffectiveUser().getEmail(), subject: subject, htmlBody: html });
  queueOrSendSms_(smsText);
}

function notifyError_(where, err) {
  try {
    MailApp.sendEmail(prop_('ALERT_EMAIL') || Session.getEffectiveUser().getEmail(), 'Job Hunt error: ' + where,
      String(err && err.stack || err) + '\n\n' + SpreadsheetApp.getActive().getUrl());
  } catch (e) { console.error(e); }
}

function queueOrSendSms_(text) {
  if (!prop_('TWILIO_SID') || !prop_('ALERT_PHONE')) return;
  var props = PropertiesService.getScriptProperties();
  var q = JSON.parse(props.getProperty('SMS_QUEUE') || '[]');
  q.push(text);
  props.setProperty('SMS_QUEUE', JSON.stringify(q.slice(-10)));
  if (!isQuietHours_()) flushSmsQueue_();
}

function flushSmsQueue_() {
  if (isQuietHours_()) return;
  var props = PropertiesService.getScriptProperties();
  var q = JSON.parse(props.getProperty('SMS_QUEUE') || '[]');
  if (!q.length) return;
  sendSms_(q.join('\n').slice(0, 600));
  props.setProperty('SMS_QUEUE', '[]');
}

function isQuietHours_() {
  var s = getSettings_();
  var start = numSetting_(s, 'Quiet hours start (0-23)', 23), end = numSetting_(s, 'Quiet hours end (0-23)', 7);
  if (start === end) return false;
  var h = Number(Utilities.formatDate(new Date(), TZ, 'H'));
  return start > end ? (h >= start || h < end) : (h >= start && h < end);
}

function sendSms_(body) {
  var sid = prop_('TWILIO_SID'), token = prop_('TWILIO_TOKEN');
  var resp = UrlFetchApp.fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json', {
    method: 'post', headers: { Authorization: 'Basic ' + Utilities.base64Encode(sid + ':' + token) },
    payload: { To: prop_('ALERT_PHONE'), From: prop_('TWILIO_FROM'), Body: body }, muteHttpExceptions: true });
  if (resp.getResponseCode() >= 300) throw new Error('Twilio HTTP ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 300));
}

function testAlert() {
  notify_('Job Hunt test: texts are working.', 'Job Hunt test alert', '<p>Email alerts are working.</p>' + sheetLink_());
  toast_(isQuietHours_() ? 'Test email sent. Text is queued until quiet hours end.' : 'Test email and text sent.');
}

// ═════════════════════════════ Utilities ═════════════════════════════

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }

function getSettings_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.SETTINGS);
  var out = {};
  DEFAULT_SETTINGS.forEach(function (kv) { out[kv[0]] = kv[1]; });
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .forEach(function (r) { if (r[0] !== '' && r[1] !== '') out[r[0]] = r[1]; });
  return out;
}

/** Numeric setting that respects 0 (e.g. "Alumni per company" = 0). */
function numSetting_(settings, key, def) {
  var v = settings[key];
  if (v === '' || v == null) return def;
  var n = Number(v);
  return isNaN(n) ? def : n;
}

function maxPostings_() {
  var n = numSetting_(getSettings_(), 'Max postings (up to 1000)', HARD_MAX_POSTINGS);
  return Math.max(1, Math.min(HARD_MAX_POSTINGS, Math.floor(n)));
}

function getTemplates_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.TEMPLATES);
  var out = {};
  DEFAULT_TEMPLATES.forEach(function (kv) { out[kv[0]] = kv[1]; });
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .forEach(function (r) { if (r[0] !== '') out[r[0]] = r[1]; });
  return out;
}

function loadCache_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.CACHE);
  var out = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    try { out[r[0]] = JSON.parse(r[1]); } catch (e) { /* skip bad row */ }
  });
  return out;
}

function saveCache_(cache) {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET.CACHE);
  var keys = Object.keys(cache);
  if (!keys.length) return;
  var rows = keys.map(function (k) { return [k, JSON.stringify(cache[k]), new Date()]; });
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
  if (sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
}

function readContacts_(cs) {
  var last = cs.getLastRow();
  return last > 1 ? cs.getRange(2, 1, last - 1, C_HEADERS.length).getValues() : [];
}

/** Writes selected columns of a full-width 2D array back to rows 2..n. Never used for link columns. */
function writeColumns_(sh, data, cols) {
  if (!data.length) return;
  cols.forEach(function (col) {
    sh.getRange(2, col, data.length, 1).setValues(data.map(function (r) { return [r[col - 1]]; }));
  });
}

function link_(text, url) {
  var b = SpreadsheetApp.newRichTextValue().setText(String(text == null ? '' : text) || ' ');
  if (url && /^https?:\/\//i.test(url)) b.setLinkUrl(url);
  return b.build();
}

function esc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function sheetLink_() { return '<p><a href="' + SpreadsheetApp.getActive().getUrl() + '">Open the dashboard</a></p>'; }
function toast_(msg) { try { SpreadsheetApp.getActive().toast(msg, 'Job Hunt', 8); } catch (e) { console.log(msg); } }
