// Omar Focus — shared library (popup, options, background service worker)
(function (global) {
  "use strict";

  const DEFAULT_SETTINGS = {
    city: "Cairo",
    country: "Egypt",
    method: 5, // Egyptian General Authority of Survey
    prayerNotify: true,
    adhanEnabled: true,
    adhanUrl: "https://www.islamcan.com/audio/adhan/azan1.mp3",
    adhanVolume: 0.9,
    pomodoroNotify: true,
    focusMin: 25,
    breakMin: 5,
    notionToken: "",
    notionDbId: "",
    notionSchema: null,
    todoistToken: "",
    captureToNotion: true,
    notionCaptureDbId: "",
    obsidianVault: "",
    obsidianFolder: "Clippings",
    captureSchema: null,
    reviewNotify: true,
    dailyReviewTime: "21:00",
    updateHubUrl: "https://omar-focus-updates.vercel.app",
    updateNotify: true,
    newTabDashboard: true,
    prePrayerMin: 10,
    prayerRemind: true,
    prayerRemindEveryMin: 10,
  prayerVoice: true,
    autoStartBreak: false,
    focusBlocker: false,
    blockSites: "facebook.com, youtube.com, instagram.com, x.com, tiktok.com"
  };

  const CAPTURE_CATEGORIES = [
    { key: "idea", ar: "فكرة", notion: "للمراجعة" },
    { key: "client", ar: "عميل", notion: "شغل وعملاء" },
    { key: "content", ar: "محتوى", notion: "Prompts" },
    { key: "learn", ar: "تعلّم", notion: "روابط وأدوات" },
    { key: "link", ar: "رابط", notion: "روابط وأدوات" },
    { key: "personal", ar: "شخصي", notion: "شخصي" }
  ];

  const PRAYERS = [
    { key: "Fajr", ar: "الفجر" },
    { key: "Sunrise", ar: "الشروق", noAdhan: true },
    { key: "Dhuhr", ar: "الظهر" },
    { key: "Asr", ar: "العصر" },
    { key: "Maghrib", ar: "المغرب" },
    { key: "Isha", ar: "العشاء" }
  ];

  const hasChrome = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;

  const store = {
    async get(keys) {
      if (hasChrome) return chrome.storage.local.get(keys);
      const out = {};
      (Array.isArray(keys) ? keys : [keys]).forEach((k) => {
        try { out[k] = JSON.parse(localStorage.getItem("of_" + k)); } catch (e) { out[k] = undefined; }
      });
      return out;
    },
    async set(obj) {
      if (hasChrome) return chrome.storage.local.set(obj);
      Object.entries(obj).forEach(([k, v]) => localStorage.setItem("of_" + k, JSON.stringify(v)));
    }
  };

  async function getSettings() {
    const { settings } = await store.get(["settings"]);
    return Object.assign({}, DEFAULT_SETTINGS, settings || {});
  }
  async function saveSettings(patch) {
    const next = Object.assign(await getSettings(), patch);
    await store.set({ settings: next });
    return next;
  }

  function dateKey(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function aladhanDate(d) {
    return String(d.getDate()).padStart(2, "0") + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + d.getFullYear();
  }

  // "05:12 (EET)" -> Date today at 05:12 local
  function timingToDate(timing, baseDate) {
    const m = String(timing || "").match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const d = new Date(baseDate || new Date());
    d.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
    return d;
  }
  function fmtTime(d) {
    if (!d) return "--:--";
    let h = d.getHours();
    const suffix = h >= 12 ? "م" : "ص";
    h = h % 12 || 12;
    return h + ":" + String(d.getMinutes()).padStart(2, "0") + " " + suffix;
  }
  function fmtCountdown(ms) {
    if (ms < 0) ms = 0;
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h > 0) return h + " ساعة و" + m + " دقيقة";
    if (m > 0) return m + " دقيقة و" + sec + " ثانية";
    return sec + " ثانية";
  }

  async function fetchPrayerDay(settings, dateObj) {
    const url = "https://api.aladhan.com/v1/timingsByCity/" + aladhanDate(dateObj) +
      "?city=" + encodeURIComponent(settings.city) +
      "&country=" + encodeURIComponent(settings.country) +
      "&method=" + encodeURIComponent(settings.method);
    const res = await fetch(url);
    if (!res.ok) throw new Error("Aladhan HTTP " + res.status);
    const json = await res.json();
    if (!json.data || !json.data.timings) throw new Error("رد غير متوقع من خدمة أوقات الصلاة");
    return {
      dateKey: dateKey(dateObj),
      timings: json.data.timings,
      hijri: json.data.date && json.data.date.hijri
        ? json.data.date.hijri.day + " " + json.data.date.hijri.month.ar + " " + json.data.date.hijri.year + " هـ"
        : "",
      city: settings.city, country: settings.country, method: settings.method
    };
  }

  // Returns {today, tomorrowFajr(Date), list:[{key,ar,date,noAdhan}], next:{...}|null}
  async function getPrayerInfo(settings, force) {
    const now = new Date();
    const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
    const { prayerCache } = await store.get(["prayerCache"]);
    let cache = prayerCache;
    const fresh = cache && cache.today && cache.today.dateKey === dateKey(now) &&
      cache.today.city === settings.city && cache.today.country === settings.country &&
      Number(cache.today.method) === Number(settings.method);
    if (!fresh || force) {
      const today = await fetchPrayerDay(settings, now);
      let tomorrowDay = null;
      try { tomorrowDay = await fetchPrayerDay(settings, tomorrow); } catch (e) { /* fajr tomorrow optional */ }
      cache = { today, tomorrow: tomorrowDay };
      await store.set({ prayerCache: cache });
    }
    const list = PRAYERS.map((p) => ({
      key: p.key, ar: p.ar, noAdhan: !!p.noAdhan,
      date: timingToDate(cache.today.timings[p.key], now)
    })).filter((p) => p.date);
    let next = list.find((p) => !p.noAdhan && p.date > now) || null;
    if (!next && cache.tomorrow) {
      const fajr = timingToDate(cache.tomorrow.timings.Fajr, tomorrow);
      if (fajr) next = { key: "Fajr", ar: "الفجر", date: fajr, tomorrow: true };
    }
    return { today: cache.today, list, next };
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function extractNotionId(text) {
    const m = String(text || "").replace(/-/g, "").match(/[0-9a-fA-F]{32}/);
    return m ? m[0].toLowerCase() : String(text || "").trim();
  }

  /* ---------- Omar Capture: save it, then actually resurface it ---------- */
  function normalizeUrl(url) {
    try {
      const u = new URL(url);
      ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","fbclid","gclid","ref","source"]
        .forEach((k) => u.searchParams.delete(k));
      u.hash = "";
      if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1);
      return u.toString().toLowerCase();
    } catch (e) { return String(url || "").trim().toLowerCase(); }
  }
  function domainOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }
  async function getCaptures() {
    const { captures } = await store.get(["captures"]);
    return captures || [];
  }
  // Returns {capture, duplicate:boolean}
  async function addCapture(input) {
    const captures = await getCaptures();
    const norm = normalizeUrl(input.url || "");
    const existing = norm ? captures.find((c) => c.status !== "archived" && normalizeUrl(c.url) === norm) : null;
    if (existing) {
      if (input.note && !existing.note) existing.note = input.note;
      if (input.selection && !existing.selection) existing.selection = input.selection;
      existing.updatedAt = Date.now();
      await store.set({ captures });
      return { capture: existing, duplicate: true };
    }
    const capture = {
      id: uid(),
      title: (input.title || input.url || "بدون عنوان").slice(0, 300),
      url: input.url || "",
      note: input.note || "",
      selection: (input.selection || "").slice(0, 2000),
      category: input.category || "link",
      status: "inbox", // inbox = saved, not reviewed yet
      createdAt: Date.now(), updatedAt: Date.now(),
      remindAt: input.remindAt || null,
      openCount: 0, lastOpenedAt: null, reviewedAt: null,
      notionId: null, source: input.source || "popup"
    };
    captures.unshift(capture);
    await store.set({ captures });
    return { capture, duplicate: false };
  }
  async function updateCapture(id, patch) {
    if (patch && patch.status === "reviewed") OF.logEvent("reviewed");
    const captures = await getCaptures();
    const c = captures.find((x) => x.id === id);
    if (!c) return null;
    Object.assign(c, patch, { updatedAt: Date.now() });
    await store.set({ captures });
    return c;
  }
  function unreviewed(captures) { return (captures || []).filter((c) => c.status === "inbox"); }
  function ageAr(ts) {
    const days = Math.floor((Date.now() - ts) / 86400000);
    if (days <= 0) return "النهاردة";
    if (days === 1) return "من يوم";
    if (days === 2) return "من يومين";
    if (days < 30) return "من " + days + " أيام";
    return "من " + Math.floor(days / 30) + " شهر";
  }

  async function notionApi(settings, path, opts) {
    opts = opts || {};
    const res = await fetch("https://api.notion.com/v1" + path, {
      method: opts.method || "GET",
      headers: { "Authorization": "Bearer " + settings.notionToken,
                 "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error("Notion: " + ((json && json.message) || ("HTTP " + res.status)));
    return json;
  }
  // Send a capture to the Soulations-style database (Idea / code / التصنيف / Date),
  // detecting property names so another database shape still works.
  async function sendCaptureToNotion(capture) {
    const settings = await getSettings();
    if (!settings.captureToNotion || !settings.notionToken || !settings.notionCaptureDbId) return null;
    let schema = settings.captureSchema;
    // A schema cached before 2.7.1 has no Link column: refresh it (and
    // create Link/Date below) instead of silently saving without them.
    if (!schema || !schema.url || !schema.date) {
      const db = await notionApi(settings, "/databases/" + extractNotionId(settings.notionCaptureDbId));
      const props = db.properties || {};
      schema = { title: null, text: null, select: null, selectOptions: [], date: null, url: null };
      Object.entries(props).forEach(([name, p]) => {
        if (p.type === "title") schema.title = name;
        if (p.type === "rich_text" && (!schema.text || /code|note|ملاحظة|وصف/i.test(name))) schema.text = name;
        if (p.type === "select" && (!schema.select || /تصنيف|category/i.test(name))) {
          schema.select = name;
          schema.selectOptions = ((p.select || {}).options || []).map((o) => o.name);
        }
        if (p.type === "date" && !schema.date) schema.date = name;
        if (p.type === "url" && !schema.url) schema.url = name;
      });
      if (!schema.title) throw new Error("قاعدة الالتقاط في Notion مفيهاش عمود عنوان");
      const addProps = {};
      if (!schema.url) addProps["Link"] = { url: {} };
      if (!schema.date) addProps["Date"] = { date: {} };
      if (Object.keys(addProps).length) {
        try {
          await notionApi(settings, "/databases/" + extractNotionId(settings.notionCaptureDbId),
            { method: "PATCH", body: { properties: addProps } });
          if (!schema.url) schema.url = "Link";
          if (!schema.date) schema.date = "Date";
        } catch (e) { /* capture still saves; the note path reports this */ }
      }
      await saveSettings({ captureSchema: schema });
    }
    const cat = CAPTURE_CATEGORIES.find((c) => c.key === capture.category);
    const properties = {};
    properties[schema.title] = { title: [{ text: { content: capture.title.slice(0, 200) } }] };
    const bodyText = [capture.url, capture.note ? "ليه حفظته: " + capture.note : "", capture.selection]
      .filter(Boolean).join("\n").slice(0, 1900);
    if (schema.text && bodyText) properties[schema.text] = { rich_text: [{ text: { content: bodyText } }] };
    if (schema.url && /^https?:\/\//i.test(String(capture.url || ""))) {
      properties[schema.url] = { url: capture.url };
    }
    if (schema.select && cat && schema.selectOptions.includes(cat.notion)) {
      properties[schema.select] = { select: { name: cat.notion } };
    }
    if (schema.date) properties[schema.date] = { date: { start: dateKey() } };
    const page = await notionApi(settings, "/pages", { method: "POST",
      body: { parent: { database_id: extractNotionId(settings.notionCaptureDbId) }, properties } });
    if (page && page.id) await updateCapture(capture.id, { notionId: page.id });
    return page;
  }

  const CITY_AR = { cairo: "القاهرة", tanta: "طنطا", giza: "الجيزة", alexandria: "الإسكندرية",
                    mansoura: "المنصورة", "el-mahalla el-kubra": "المحلة الكبرى", zagazig: "الزقازيق" };
  function cityAr(city) { return CITY_AR[String(city || "").trim().toLowerCase()] || city; }

  global.OF = {
    DEFAULT_SETTINGS, PRAYERS, store, getSettings, saveSettings, cityAr,
    dateKey, timingToDate, fmtTime, fmtCountdown, getPrayerInfo,
    fetchPrayerDay, uid, extractNotionId, hasChrome,
    CAPTURE_CATEGORIES, normalizeUrl, domainOf, getCaptures, addCapture,
    updateCapture, unreviewed, ageAr, sendCaptureToNotion, notionApi
  };
})(typeof self !== "undefined" ? self : window);

/* ---------- update hub (free route: notify + one-click download) ---------- */
OF.compareVersions = function (a, b) {
  const pa = String(a || "0").split(".").map(Number);
  const pb = String(b || "0").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
};
OF.checkUpdateHub = async function (hubUrl) {
  const base = String(hubUrl || "").replace(/\/+$/, "");
  if (!base) return null;
  const res = await fetch(base + "/version.json", { cache: "no-store" });
  if (!res.ok) throw new Error("مركز التحديثات رد بـ" + res.status);
  const info = await res.json();
  const current = (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getManifest)
    ? chrome.runtime.getManifest().version : "0";
  return { current, latest: info.latestVersion, notes: info.notes || "",
    downloadUrl: info.download ? new URL(info.download, base + "/").href : base,
    hasUpdate: OF.compareVersions(info.latestVersion, current) > 0 };
};

/* ---------- prayer done tracking ---------- */
OF.getPrayerDone = async function () {
  const { prayerDone } = await OF.store.get(["prayerDone"]);
  if (!prayerDone || prayerDone.dateKey !== OF.dateKey()) return {};
  return prayerDone.done || {};
};
OF.setPrayerDone = async function (key, done) {
  if (done) OF.logEvent("prayer");
  const current = await OF.getPrayerDone();
  if (done) current[key] = Date.now(); else delete current[key];
  await OF.store.set({ prayerDone: { dateKey: OF.dateKey(), done: current } });
  return current;
};
// Latest prayer whose time has passed, not marked done, and whose window
// (until the next prayer, or midnight for Isha) is still open.
OF.pendingPrayer = function (list, doneMap, now) {
  now = now || Date.now();
  const prayers = list.filter((p) => !p.noAdhan);
  for (let i = prayers.length - 1; i >= 0; i--) {
    const p = prayers[i];
    if (p.date.getTime() > now) continue;
    const windowEnd = i + 1 < prayers.length ? prayers[i + 1].date.getTime()
      : new Date(p.date).setHours(24, 0, 0, 0);
    if (now >= windowEnd) return null;
    return doneMap[p.key] ? null : p;
  }
  return null;
};

/* ---------- spoken prayer reminder phrases ---------- */
OF.prayerPhrase = function (ar, minsSince, minsToNext) {
  const name = "صلاة " + ar;
  if (minsToNext != null && minsToNext <= 20) {
    return "انتبه، لم يتبقَّ على خروج وقت " + name + " إلا نحو " + minsToNext + " دقيقة. قم إلى صلاتك الآن.";
  }
  if (minsSince <= 15) return "حان وقت " + name + ". اترك ما في يدك دقائق، وقم إلى صلاتك.";
  if (minsSince <= 35) return name + " ما زالت تنتظرك. ركعات قليلة، وراحة كبيرة بعدها.";
  if (minsSince <= 60) return "مرّ على دخول وقت " + name + " أكثر من نصف ساعة. لا تؤجّلها أكثر، صلِّها الآن.";
  return "طال انتظار " + name + ". قم الآن، فالصلاة خيرٌ مما أنت فيه.";
};

/* ---------- clipper note -> Soulations (title + date + full markdown body) ---------- */
OF.sendNoteToSoulations = async function (note) {
  const settings = await OF.getSettings();
  if (!settings.notionToken || !settings.notionCaptureDbId) {
    throw new Error("اربط Notion وقاعدة Soulations من الإعدادات الأول");
  }
  let schema = null;
  let schemaWarning = "";
  if (!schema) {
    const db = await OF.notionApi(settings, "/databases/" + OF.extractNotionId(settings.notionCaptureDbId));
    const props = db.properties || {};
    schema = { title: null, text: null, select: null, selectOptions: [], date: null, url: null };
    Object.entries(props).forEach(([name, p]) => {
      if (p.type === "title") schema.title = name;
      if (p.type === "rich_text" && (!schema.text || /code|note|ملاحظة|وصف/i.test(name))) schema.text = name;
      if (p.type === "select" && (!schema.select || /تصنيف|category/i.test(name))) {
        schema.select = name; schema.selectOptions = ((p.select || {}).options || []).map((o) => o.name);
      }
      if (p.type === "date" && !schema.date) schema.date = name;
      if (p.type === "url" && !schema.url) schema.url = name;
    });
    // Omar asked for a real Link column (and Date) in Soulations:
    // create them once via the API if the database does not have them.
    const addProps = {};
    if (!schema.url) addProps["Link"] = { url: {} };
    if (!schema.date) addProps["Date"] = { date: {} };
    if (Object.keys(addProps).length) {
      try {
        await OF.notionApi(settings, "/databases/" + OF.extractNotionId(settings.notionCaptureDbId),
          { method: "PATCH", body: { properties: addProps } });
        if (!schema.url) schema.url = "Link";
        if (!schema.date) schema.date = "Date";
      } catch (e) {
        // Note still saves, but never silently: the caller tells Omar the
        // Link/Date column could not be created (usually schema permission).
        schemaWarning = String(e && e.message || e);
      }
    }
    await OF.saveSettings({ captureSchema: schema });
  }
  const properties = {};
  properties[schema.title] = { title: [{ text: { content: String(note.title || "نوت").slice(0, 200) } }] };
  if (schema.date) properties[schema.date] = { date: { start: note.date || OF.dateKey() } };
  if (schema.url && /^https?:\/\//i.test(String(note.url || ""))) properties[schema.url] = { url: note.url };
  const cat = OF.CAPTURE_CATEGORIES.find((c) => c.key === note.category);
  if (schema.select && cat && schema.selectOptions.includes(cat.notion)) {
    properties[schema.select] = { select: { name: cat.notion } };
  }
  const summary = [
    note.url ? "المصدر: " + note.url : "",
    note.author ? "الكاتب: " + note.author : "",
    note.published ? "تاريخ النشر: " + note.published : "",
    "تاريخ الحفظ: " + (note.date || OF.dateKey()),
    "التاج: " + (note.tag || "clippings"),
    note.extra ? "ملاحظاتي: " + note.extra : ""
  ].filter(Boolean).join("\n").slice(0, 1900);
  if (schema.text && summary) properties[schema.text] = { rich_text: [{ text: { content: summary } }] };

  // Markdown -> real Notion blocks: clickable links, bold/italic/code,
  // image blocks, numbered lists, code blocks and dividers — not raw
  // Markdown text. Rich text is chunked under Notion's 2000-char limit.
  const blocks = [];
  const inline = (text) => {
    const out = [];
    const push = (content, ann, link) => {
      let rest = String(content || "");
      while (rest.length) {
        const chunk = rest.slice(0, 1900); rest = rest.slice(1900);
        const item = { type: "text", text: { content: chunk } };
        if (link) item.text.link = { url: link };
        if (ann && Object.keys(ann).length) item.annotations = ann;
        out.push(item);
      }
    };
    const re = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\n]+)\*/g;
    let last = 0, m;
    while ((m = re.exec(String(text || "")))) {
      if (m.index > last) push(String(text).slice(last, m.index));
      if (m[1] !== undefined) push(m[1], null, m[2]);
      else if (m[3] !== undefined) push(m[3], { bold: true });
      else if (m[4] !== undefined) push(m[4], { code: true });
      else push(m[5], { italic: true });
      last = m.index + m[0].length;
    }
    if (last < String(text || "").length) push(String(text).slice(last));
    return out.length ? out : [{ type: "text", text: { content: "" } }];
  };
  const pushText = (type, text) => {
    // Split very long lines first so no single rich-text item is huge.
    let rest = String(text || "");
    if (!rest) rest = " ";
    while (rest.length) {
      const chunk = rest.slice(0, 1900); rest = rest.slice(1900);
      const b = { object: "block", type };
      b[type] = { rich_text: inline(chunk) };
      blocks.push(b);
    }
  };
  pushText("heading_2", "الخصائص");
  pushText("bulleted_list_item", "العنوان: " + (note.title || ""));
  if (note.url) pushText("bulleted_list_item", "المصدر: " + note.url);
  if (note.author) pushText("bulleted_list_item", "الكاتب: " + note.author);
  if (note.published) pushText("bulleted_list_item", "تاريخ النشر: " + note.published);
  pushText("bulleted_list_item", "تاريخ الحفظ: " + (note.date || OF.dateKey()));
  pushText("bulleted_list_item", "التاج: " + (note.tag || "clippings"));
  if (note.extra) { pushText("heading_2", "ملاحظاتي"); pushText("paragraph", note.extra); }
  const lines = String(note.content || "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    if (l.startsWith("```")) {
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) { code.push(lines[i]); i++; }
      const text = code.join("\n").trim();
      if (text) {
        let rest = text;
        while (rest.length) {
          const chunk = rest.slice(0, 1900); rest = rest.slice(1900);
          blocks.push({ object: "block", type: "code",
            code: { rich_text: [{ type: "text", text: { content: chunk } }], language: "plain text" } });
        }
      }
      continue;
    }
    const img = l.match(/^!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)$/);
    if (img) {
      blocks.push({ object: "block", type: "image",
        image: { type: "external", external: { url: img[2] },
                 caption: img[1] ? [{ type: "text", text: { content: img[1].slice(0, 1900) } }] : [] } });
    }
    else if (/^#{4,6} /.test(l)) pushText("heading_3", l.replace(/^#{4,6} /, ""));
    else if (l.startsWith("### ")) pushText("heading_3", l.slice(4));
    else if (l.startsWith("## ")) pushText("heading_2", l.slice(3));
    else if (l.startsWith("# ")) pushText("heading_1", l.slice(2));
    else if (l === "---" || l === "***") blocks.push({ object: "block", type: "divider", divider: {} });
    else if (/^\|[\s:|-]+\|$/.test(l)) continue; // table separator row
    else if (l.startsWith("|") && l.endsWith("|")) {
      pushText("paragraph", l.slice(1, -1).split("|").map((c) => c.trim()).filter(Boolean).join(" | "));
    }
    else if (/^\d+\. /.test(l)) pushText("numbered_list_item", l.replace(/^\d+\. /, ""));
    else if (l.startsWith("- ")) pushText("bulleted_list_item", l.slice(2));
    else if (l.startsWith("> ")) pushText("quote", l.slice(2));
    else pushText("paragraph", l);
  }
  const page = await OF.notionApi(settings, "/pages", { method: "POST",
    body: { parent: { database_id: OF.extractNotionId(settings.notionCaptureDbId) },
            properties, children: blocks.slice(0, 100) } });
  if (schemaWarning) page._schemaWarning = schemaWarning;
  // If a later append batch fails, the note already exists with its first
  // blocks — report partial success instead of "failed", so a retry does
  // not create a duplicate note.
  for (let i = 100; i < blocks.length; i += 100) {
    try {
      await OF.notionApi(settings, "/blocks/" + page.id + "/children", { method: "PATCH",
        body: { children: blocks.slice(i, i + 100) } });
    } catch (e) {
      page._partial = true;
      page._partialError = String(e && e.message || e);
      break;
    }
  }
  return page;
};

/* ---------- weekly stats log ---------- */
OF.logEvent = async function (type) {
  try {
    const { statsLog } = await OF.store.get(["statsLog"]);
    const log = Array.isArray(statsLog) ? statsLog : [];
    log.push({ d: OF.dateKey(), t: type });
    await OF.store.set({ statsLog: log.slice(-3000) });
  } catch (e) {}
};
OF.weeklyStats = async function () {
  const { statsLog } = await OF.store.get(["statsLog"]);
  const log = Array.isArray(statsLog) ? statsLog : [];
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const dayLog = log.filter((e) => e.d === key);
    days.push({ key, label: ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"][d.getDay()],
      focus: dayLog.filter((e) => e.t === "focus").length,
      prayers: dayLog.filter((e) => e.t === "prayer").length,
      reviewed: dayLog.filter((e) => e.t === "reviewed").length,
      notes: dayLog.filter((e) => e.t === "note").length });
  }
  const sum = (k) => days.reduce((a, d) => a + d[k], 0);
  return { days, focus: sum("focus"), prayers: sum("prayers"), reviewed: sum("reviewed"), notes: sum("notes") };
};
