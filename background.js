// Omar Focus — background service worker: alarms, notifications, adhan, badge
importScripts("lib.js");
"use strict";

async function ensureOffscreen() {
  if (!chrome.offscreen) return false;
  const existing = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (existing.length) return true;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["AUDIO_PLAYBACK"],
    justification: "تشغيل الأذان وتنبيه انتهاء جلسة البومودورو"
  });
  return true;
}
async function playAudio(kind) {
  const settings = await OF.getSettings();
  const ok = await ensureOffscreen().catch(() => false);
  if (!ok) return false;
  await chrome.runtime.sendMessage({
    type: "offscreen-play",
    kind,
    url: kind === "adhan" ? settings.adhanUrl : "",
    volume: settings.adhanVolume
  }).catch(() => null);
  return true;
}
async function stopAudio() {
  await chrome.runtime.sendMessage({ type: "offscreen-stop" }).catch(() => null);
}
function notify(id, title, message, buttons) {
  const opts = { type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 2 };
  if (buttons) opts.buttons = buttons;
  chrome.notifications.create(id, opts);
}

/* ---------- prayer alarms ---------- */
async function schedulePrayers() {
  const settings = await OF.getSettings();
  const all = await chrome.alarms.getAll();
  await Promise.all(all.filter((a) => a.name.startsWith("prayer-")).map((a) => chrome.alarms.clear(a.name)));
  let info;
  try { info = await OF.getPrayerInfo(settings, false); } catch (e) { return; }
  const now = Date.now();
  info.list.filter((p) => !p.noAdhan && p.date.getTime() > now).forEach((p) => {
    chrome.alarms.create("prayer-" + p.key, { when: p.date.getTime() });
    if (settings.prePrayerMin > 0 && p.date.getTime() - settings.prePrayerMin * 60000 > now) {
      chrome.alarms.create("prayer-pre-" + p.key, { when: p.date.getTime() - settings.prePrayerMin * 60000 });
    }
  });
  if (info.next && info.next.tomorrow) {
    chrome.alarms.create("prayer-Fajr", { when: info.next.date.getTime() });
  }
  // refresh daily shortly after midnight
  const midnight = new Date(); midnight.setHours(24, 2, 0, 0);
  chrome.alarms.create("daily-refresh", { when: midnight.getTime() });
  await schedulePrayerReminder(info);
}

/* ---------- pomodoro ---------- */
async function updateBadge() {
  const { pomodoro } = await OF.store.get(["pomodoro"]);
  if (pomodoro && pomodoro.running && pomodoro.endsAt) {
    const rem = Math.max(0, Math.round((pomodoro.endsAt - Date.now()) / 60000));
    chrome.action.setBadgeText({ text: String(rem) });
    chrome.action.setBadgeBackgroundColor({ color: pomodoro.mode === "break" ? "#FF6B2C" : "#0E7C86" });
  } else {
    const captures = await OF.getCaptures();
    const n = OF.unreviewed(captures).length;
    chrome.action.setBadgeText({ text: n ? String(n) : "" });
    if (n) chrome.action.setBadgeBackgroundColor({ color: "#FF6B2C" });
  }
}
async function schedulePomodoro() {
  const { pomodoro } = await OF.store.get(["pomodoro"]);
  await chrome.alarms.clear("pomodoro-end");
  await chrome.alarms.clear("badge-tick");
  if (pomodoro && pomodoro.running && pomodoro.endsAt > Date.now()) {
    chrome.alarms.create("pomodoro-end", { when: pomodoro.endsAt });
    chrome.alarms.create("badge-tick", { periodInMinutes: 1 });
  }
  updateBadge();
}
async function pomodoroFinished() {
  const settings = await OF.getSettings();
  const { pomodoro } = await OF.store.get(["pomodoro"]);
  if (!pomodoro) return;
  const wasFocus = pomodoro.mode === "focus";
  if (wasFocus) {
    if (pomodoro.dateKey !== OF.dateKey()) { pomodoro.sessions = 0; pomodoro.dateKey = OF.dateKey(); }
    pomodoro.sessions = (pomodoro.sessions || 0) + 1;
    OF.logEvent("focus");
    pomodoro.mode = "break";
    pomodoro.durationMin = settings.breakMin;
  } else {
    pomodoro.mode = "focus";
    pomodoro.durationMin = settings.focusMin;
  }
  pomodoro.remainingSec = pomodoro.durationMin * 60;
  if (wasFocus && settings.autoStartBreak) {
    pomodoro.running = true;
    pomodoro.startedAt = Date.now();
    pomodoro.endsAt = Date.now() + pomodoro.remainingSec * 1000;
  } else {
    pomodoro.running = false;
    pomodoro.endsAt = null;
    pomodoro.startedAt = null;
  }
  await OF.store.set({ pomodoro });
  if (pomodoro.running) { await schedulePomodoro(); }
  else await chrome.alarms.clear("badge-tick");
  updateBadge();
  if (settings.pomodoroNotify) {
    notify("pomodoro-" + Date.now(),
      wasFocus ? "خلصت جلسة التركيز" : "خلصت الراحة",
      wasFocus ? "قوم اتحرك واشرب مية. الراحة " + settings.breakMin + " دقايق جاهزة في الإضافة."
               : "ارجع لمهمة واحدة بس. جلسة " + settings.focusMin + " دقيقة جاهزة.");
    playAudio("chime");
  }
}

/* ---------- events ---------- */
chrome.runtime.onInstalled.addListener(async () => {
  await schedulePrayers();
  checkForUpdate();
  await schedulePomodoro();
  chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(async () => {
  await schedulePrayers();
  checkForUpdate();
  prayerReminderCheck();
  await schedulePomodoro();
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "pomodoro-end") { await pomodoroFinished(); return; }
  if (alarm.name === "badge-tick") { updateBadge(); return; }
  if (alarm.name === "daily-refresh") { await schedulePrayers(); await scheduleCaptureAlarms(); return; }
  if (alarm.name === "capture-review" || alarm.name === "capture-due") { await captureReminder(alarm.name); return; }
  if (alarm.name === "update-check") { await checkForUpdate(); return; }
  if (alarm.name === "prayer-reminder") { await prayerReminderCheck(); return; }
  if (alarm.name.startsWith("prayer-pre-")) {
    const key = alarm.name.slice("prayer-pre-".length);
    const prayer = OF.PRAYERS.find((p) => p.key === key);
    const settings = await OF.getSettings();
    notify("prayer-pre-" + key + "-" + Date.now(),
      "صلاة " + (prayer ? prayer.ar : key) + " بعد " + settings.prePrayerMin + " دقائق",
      "خلّص اللي في إيدك على مهلك واستعد.");
    return;
  }
  if (alarm.name.startsWith("prayer-")) {
    const key = alarm.name.slice("prayer-".length);
    const prayer = OF.PRAYERS.find((p) => p.key === key);
    const settings = await OF.getSettings();
    if (settings.prayerNotify) {
      notify("prayer-" + key + "-" + Date.now(),
        "حان وقت صلاة " + (prayer ? prayer.ar : key),
        settings.city + " • " + OF.fmtTime(new Date()));
    }
    if (settings.adhanEnabled) playAudio("adhan");
    // reschedule (covers tomorrow's Fajr after Isha, and next day)
    setTimeout(schedulePrayers, 60 * 1000);
  }
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (!message || !message.type) return sendResponse(null);
    if (message.type === "reschedule-all") { await schedulePrayers(); await schedulePomodoro(); }
    if (message.type === "check-prayer-reminder") { await prayerReminderCheck(); }
    if (message.type === "test-prayer-voice") { await playVoiceFile("Asr", 1); }
    if (message.type === "clip-metadata") {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const data = tabs && tabs[0] ? await extractPage(tabs[0]) : null;
      if (sendResponse) sendResponse(data ? { ok: true, title: data.title, url: data.url,
        author: data.author || "", published: (data.published || "").slice(0, 10) } : { ok: false });
      return;
    }
    else if (message.type === "clip-soulations") {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const result = tabs && tabs[0] ? await clipToSoulations(tabs[0], message.note || {})
        : { ok: false, error: "مفيش صفحة نشطة" };
      if (sendResponse) sendResponse(result);
      return;
    }
    else if (message.type === "quick-note-save") {
      const result = await saveQuickNote(message.text || "", { title: message.title, url: message.url });
      if (sendResponse) sendResponse(result);
      return;
    }
    else if (message.type === "pomodoro-schedule" || message.type === "pomodoro-clear") await schedulePomodoro();
    else if (message.type === "play-adhan") await playAudio("adhan");
    else if (message.type === "stop-audio") await stopAudio();
    sendResponse({ ok: true });
  })();
  return true; // async response
});

/* ---------- Omar Capture: context menu, shortcut, anti-forget reminders ---------- */
/* ---------- quick note (Alt+Shift+Q) -> Soulations, never silently lost ---------- */
async function saveQuickNote(rawText, opts) {
  opts = opts || {};
  const text = String(rawText || "").trim();
  if (!text) return { ok: false, error: "اكتب حاجة الأول" };
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const title = String(opts.title || lines[0] || "نوت سريعة").slice(0, 120);
  try {
    const page = await OF.sendNoteToSoulations({
      title, date: OF.dateKey(), url: opts.url || "", extra: "", author: "", published: "",
      category: "idea", tag: opts.url ? "clippings" : "quick-note", content: text
    });
    await OF.logEvent("note");
    if (page && page._partial) {
      return { ok: true, partial: true, title,
        message: "اتحفظت في Soulations، بس آخر جزء ما وصلش — افتحها قبل ما تحفظها تاني" };
    }
    if (page && page._schemaWarning) {
      return { ok: true, title,
        message: "اتحفظت في Soulations، بس عمود Link ما اتعملش: " + page._schemaWarning };
    }
    return { ok: true, title, message: "اتحفظت في Soulations ✓" };
  } catch (e) {
    // Soulations refused (not linked/shared, offline...): keep the idea
    // locally in Omar Capture with a tomorrow reminder instead of losing it.
    try {
      await OF.addCapture({ title, url: opts.url || "", note: text, selection: text.slice(0, 2000),
        category: "idea", remindAt: defaultRemind(), source: "quick-note" });
      updateBadge(); scheduleCaptureAlarms();
      return { ok: true, local: true, title,
        message: "اتحفظت محليًا في Omar Capture وهفكّرك بيها بكرة، بس Soulations رفضت: " + String(e && e.message || e) };
    } catch (e2) {
      return { ok: false, error: "ما اتحفظتش: " + String(e && e.message || e) };
    }
  }
}
async function captureAndNotify(input) {
  const { capture, duplicate } = await OF.addCapture(input);
  updateBadge();
  scheduleCaptureAlarms();
  notify("capture-" + capture.id,
    duplicate ? "محفوظة عندك أصلًا" : "اتحفظت في Omar Capture",
    capture.title + (duplicate ? " — من " + OF.ageAr(capture.createdAt) : " — هفكّرك بيها بكرة"));
  if (!duplicate && !capture.notionId) {
    // Local copy is the source of truth, but a Notion failure must never be
    // silent — otherwise Omar thinks the capture reached Soulations.
    OF.sendCaptureToNotion(capture).catch((e) => {
      notify("capture-notion-" + capture.id,
        "اتحفظت محليًا، بس Notion رفض",
        "اعمل Share لقاعدة Soulations مع Integration باسم omar-focus، وبعدين احفظها تاني من تبويب الالتقاط. (" + e.message + ")");
    });
  }
  return capture;
}
function defaultRemind() {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0);
  return d.getTime();
}
function setupContextMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    // One entry only — no category submenu to get lost in.
    chrome.contextMenus.create({ id: "of-note-form", title: "احفظ كنوت في Soulations…",
      contexts: ["page", "selection", "link"] });
  });
}
async function openNoteForm(pending) {
  await OF.store.set({ pendingCapture: pending });
  chrome.windows.create({ url: chrome.runtime.getURL("captureform.html"),
    type: "popup", width: 520, height: 640 });
}
if (chrome.contextMenus) {
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== "of-note-form") return;
    await openNoteForm({
      title: (tab && tab.title) || "",
      text: info.selectionText || "",
      url: info.linkUrl || (tab && tab.url) || info.pageUrl || ""
    });
  });
}
if (chrome.commands) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command === "quick-note") {
      chrome.windows.create({ url: chrome.runtime.getURL("quicknote.html"),
        type: "popup", width: 440, height: 340 });
      return;
    }
    if (command !== "capture-page") return;
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (tab && tab.url && !tab.url.startsWith("chrome")) {
      await captureAndNotify({ title: tab.title, url: tab.url, category: "link",
        remindAt: defaultRemind(), source: "shortcut" });
    }
  });
}
async function scheduleCaptureAlarms() {
  const settings = await OF.getSettings();
  await chrome.alarms.clear("capture-review");
  await chrome.alarms.clear("capture-due");
  if (settings.reviewNotify) {
    const [h, m] = String(settings.dailyReviewTime || "21:00").split(":").map(Number);
    const when = new Date(); when.setHours(h || 21, m || 0, 0, 0);
    if (when.getTime() <= Date.now()) when.setDate(when.getDate() + 1);
    chrome.alarms.create("capture-review", { when: when.getTime() });
  }
  const captures = await OF.getCaptures();
  const dueTimes = OF.unreviewed(captures).map((c) => c.remindAt).filter((t) => t && t > Date.now());
  if (dueTimes.length) chrome.alarms.create("capture-due", { when: Math.min.apply(null, dueTimes) });
  updateBadge();
}
async function captureReminder(kind) {
  const captures = await OF.getCaptures();
  const inbox = OF.unreviewed(captures).slice().sort((a, b) => a.createdAt - b.createdAt);
  if (inbox.length) {
    const oldest = inbox[0];
    notify("capture-review-" + Date.now(),
      "عندك " + inbox.length + " حاجة محفوظة مستنية مراجعة",
      "أقدم واحدة " + OF.ageAr(oldest.createdAt) + ": " + oldest.title + " — راجع واحدة بس.");
  }
  await scheduleCaptureAlarms();
}
chrome.notifications.onClicked.addListener(async (id) => {
  if (id.startsWith("capture")) chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html#capture") });
  if (id.startsWith("update-")) {
    const { pendingUpdateUrl } = await OF.store.get(["pendingUpdateUrl"]);
    if (pendingUpdateUrl) chrome.tabs.create({ url: pendingUpdateUrl });
  }
});

/* ---------- focus blocker (opt-in, off by default) ---------- */
if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (!changeInfo.url || !tab.url || tab.url.startsWith("chrome")) return;
    const settings = await OF.getSettings();
    if (!settings.focusBlocker) return;
    const { pomodoro } = await OF.store.get(["pomodoro"]);
    if (!pomodoro || !pomodoro.running || pomodoro.mode !== "focus") return;
    const domain = OF.domainOf(tab.url);
    const blocked = String(settings.blockSites || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (blocked.some((b) => domain === b || domain.endsWith("." + b))) {
      chrome.tabs.update(tabId, { url: chrome.runtime.getURL("dashboard.html?blocked=" + encodeURIComponent(domain)) });
    }
  });
}

// wire capture alarms into install/startup/reschedule
const _origSchedulePrayers = schedulePrayers;
schedulePrayers = async function () { await _origSchedulePrayers(); await scheduleCaptureAlarms(); setupContextMenus(); };

/* ---------- daily update check against the free update hub ---------- */
async function checkForUpdate() {
  // Always re-arm the next check first, whatever happens below.
  chrome.alarms.create("update-check", { when: Date.now() + 6 * 3600 * 1000 });
  const settings = await OF.getSettings();
  if (!settings.updateNotify || !settings.updateHubUrl) return;
  try {
    const info = await OF.checkUpdateHub(settings.updateHubUrl);
    if (!info || !info.hasUpdate) return;
    const { lastNotifiedUpdate } = await OF.store.get(["lastNotifiedUpdate"]);
    if (lastNotifiedUpdate === info.latest) return;
    await OF.store.set({ lastNotifiedUpdate: info.latest, pendingUpdateUrl: info.downloadUrl });
    notify("update-" + info.latest,
      "في نسخة جديدة من Omar Focus: " + info.latest,
      (info.notes ? info.notes + " — " : "") + "دوس هنا للتنزيل، وبعدين استبدل الفولدر وReload.");
  } catch (e) { /* hub offline: stay silent, retry at next check */ }
}
const _origScheduleCaptureAlarms = scheduleCaptureAlarms;
scheduleCaptureAlarms = async function () {
  await _origScheduleCaptureAlarms();
  const existing = await chrome.alarms.get("update-check");
  if (!existing) chrome.alarms.create("update-check", { when: Date.now() + 6 * 3600 * 1000 });
};

/* ---------- prayer done reminders: current prayer window only ---------- */
// Reminds every N minutes about the prayer whose time we are currently in,
// until Omar marks it done or the next prayer time starts.
async function schedulePrayerReminder(info) {
  // A repeating 1-minute check is far more robust than a single alarm:
  // it self-heals after installs, reloads and browser restarts.
  await chrome.alarms.clear("prayer-reminder");
  const settings = await OF.getSettings();
  if (!settings.prayerRemind) return;
  chrome.alarms.create("prayer-reminder", { delayInMinutes: 0.5, periodInMinutes: 1 });
}
async function prayerReminderCheck() {
  const settings = await OF.getSettings();
  if (!settings.prayerRemind) return;
  let info;
  try { info = await OF.getPrayerInfo(settings, false); } catch (e) { return; }
  const doneMap = await OF.getPrayerDone();
  const pending = OF.pendingPrayer(info.list, doneMap);
  if (!pending) return;
  const everyMs = Math.max(1, settings.prayerRemindEveryMin || 10) * 60000;
  const { lastPrayerRemind } = await OF.store.get(["lastPrayerRemind"]);
  const lastAt = (lastPrayerRemind && lastPrayerRemind.key === pending.key) ? lastPrayerRemind.at : 0;
  const anchor = Math.max(pending.date.getTime(), lastAt);
  if (Date.now() - anchor < everyMs - 30000) return; // not due yet
  const mins = Math.max(1, Math.round((Date.now() - pending.date.getTime()) / 60000));
  await OF.store.set({ lastPrayerRemind: { key: pending.key, at: Date.now() } });
  if (settings.prayerVoice !== false) {
    const toNext = info.next && !info.next.tomorrow ? Math.round((info.next.date.getTime() - Date.now()) / 60000) : null;
    const stage = (toNext != null && toNext <= 20) ? 4 : mins <= 15 ? 1 : mins <= 35 ? 2 : 3;
    playVoiceFile(pending.key, stage);
  }
  notify("prayer-remind-" + pending.key + "-" + Date.now(),
    "صلاة " + pending.ar + " — لسه ما علّمتش عليها",
    "دخل وقتها من " + mins + " دقيقة. صليتها؟ علّم عليها عشان التذكير يقف.",
    [{ title: "صليتها ✓" }]);
}
chrome.notifications.onButtonClicked.addListener(async (id, buttonIndex) => {
  const m = String(id).match(/^prayer-remind-([A-Za-z]+)-/);
  if (!m || buttonIndex !== 0) return;
  await OF.setPrayerDone(m[1], true);
  chrome.notifications.clear(id);
  await schedulePrayerReminder();
});

async function playVoiceFile(prayerKey, stage) {
  const ok = await ensureOffscreen().catch(() => false);
  if (!ok) return;
  const file = "audio/" + String(prayerKey).toLowerCase() + "-" + stage + ".mp3";
  await chrome.runtime.sendMessage({
    type: "offscreen-play", kind: "voice",
    url: chrome.runtime.getURL(file), volume: 1
  }).catch(() => null);
}

/* ---------- Obsidian Web Clipper ---------- */
async function extractPage(tab) {
  if (!tab || !tab.id || !tab.url || /^(chrome|edge|about|chrome-extension):/.test(tab.url)) return null;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["clipper.js"] });
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: () => window.__ofExtract && window.__ofExtract()
    });
    return (results && results[0] && results[0].result) || null;
  } catch (e) { return null; }
}
async function clipToSoulations(tab, form) {
  if (!tab || !tab.id || !tab.url || /^(chrome|edge|about|chrome-extension):/.test(tab.url)) {
    notify("clip-fail-" + Date.now(), "مش هينفع أحفظ الصفحة دي", "افتح صفحة ويب عادية وجرّب تاني.");
    return { ok: false, error: "صفحة غير قابلة للحفظ" };
  }
  const data = await extractPage(tab);
  if (!data) {
    notify("clip-fail-" + Date.now(), "معرفتش أقرأ الصفحة", "جرّب تحدّث الصفحة وبعدين احفظها تاني.");
    return { ok: false, error: "تعذّرت قراءة الصفحة" };
  }
  const safeTitle = (data.title || "نوت محفوظة").replace(/\s+/g, " ").trim().slice(0, 120) || "نوت محفوظة";
  const title = String(form.title || "").trim() || safeTitle;
  let content = "";
  if (data.description) content += "> " + data.description + "\n\n";
  if (data.selection) content += "## النص المحدد\n\n> " + data.selection + "\n\n";
  if (data.video) {
    const mm = Math.floor(data.video.time / 60), ss = String(Math.floor(data.video.time % 60)).padStart(2, "0");
    content += "## الفيديو\n\n- القناة: " + (data.video.channel || "") +
      "\n- وقفت عند: " + mm + ":" + ss +
      "\n- أكمل من هنا: " + data.video.resumeUrl + "\n\n";
  }
  content += data.body || "";
  let truncated = false;
  if (content.length > 90000) { content = content.slice(0, 90000); truncated = true; }
  let page;
  try {
    page = await OF.sendNoteToSoulations({
      title, date: form.date || OF.dateKey(),
      url: String(form.url || "").trim() || data.url,
      extra: String(form.extra || "").trim(),
      author: String(form.author || "").trim() || data.author || "",
      published: String(form.published || "").trim() || (data.published || "").slice(0, 10),
      category: form.category || "link", content
    });
  } catch (e) {
    notify("clip-fail-" + Date.now(), "النوت ما اتحفظتش في Soulations", String(e && e.message || e));
    return { ok: false, error: String(e && e.message || e) };
  }
  await OF.logEvent("note");
  if (page && page._partial) {
    notify("clip-partial-" + Date.now(), "النوت اتحفظت، بس آخر جزء من المحتوى ما وصلش",
      title + " — افتحها في Soulations قبل ما تحفظها تاني عشان ما تتكررش.");
    return { ok: true, partial: true, title, truncated };
  }
  if (page && page._schemaWarning) {
    notify("clip-warn-" + Date.now(), "النوت اتحفظت، بس عمود Link ما اتعملش",
      title + " — " + page._schemaWarning);
    return { ok: true, title, truncated, schemaWarning: page._schemaWarning };
  }
  notify("clip-ok-" + Date.now(), "اتحفظت نوت في Soulations ✓", title);
  return { ok: true, title, truncated };
}
