// Omar Focus — options
"use strict";
const $ = (s) => document.querySelector(s);
let settings;

function msg(id, text, isErr) {
  const el = $(id); el.textContent = text || "";
  el.classList.toggle("err", !!isErr);
}
function sendBg(message) {
  if (OF.hasChrome && chrome.runtime && chrome.runtime.sendMessage) {
    return chrome.runtime.sendMessage(message).catch(() => null);
  }
  return Promise.resolve(null);
}
function syncCustomField() {
  $("#customAdhanField").style.display = $("#adhanChoice").value === "custom" ? "block" : "none";
}
$("#adhanChoice").addEventListener("change", syncCustomField);

async function load() {
  settings = await OF.getSettings();
  $("#city").value = settings.city;
  $("#country").value = settings.country;
  $("#method").value = String(settings.method);
  $("#prayerNotify").checked = settings.prayerNotify;
  $("#adhanEnabled").checked = settings.adhanEnabled;
  $("#adhanVolume").value = settings.adhanVolume;
  const known = Array.from($("#adhanChoice").options).map((o) => o.value);
  if (known.includes(settings.adhanUrl)) {
    $("#adhanChoice").value = settings.adhanUrl;
  } else if (settings.adhanUrl) {
    $("#adhanChoice").value = "custom";
    $("#adhanUrl").value = settings.adhanUrl;
  }
  syncCustomField();
  $("#todoistToken").value = settings.todoistToken || "";
  $("#notionToken").value = settings.notionToken || "";
  $("#notionDbId").value = settings.notionDbId || "";
  $("#focusMin").value = settings.focusMin;
  $("#breakMin").value = settings.breakMin;
  $("#pomodoroNotify").checked = settings.pomodoroNotify;
  $("#captureToNotion").checked = settings.captureToNotion;
  $("#notionCaptureDbId").value = settings.notionCaptureDbId || "";
  $("#obsidianVault").value = settings.obsidianVault || "";
  $("#obsidianFolder").value = settings.obsidianFolder || "Clippings";
  $("#reviewNotify").checked = settings.reviewNotify;
  $("#dailyReviewTime").value = settings.dailyReviewTime;
  $("#autoStartBreak").checked = settings.autoStartBreak;
  $("#focusBlocker").checked = settings.focusBlocker;
  $("#blockSites").value = settings.blockSites;
  $("#prePrayerMin").value = settings.prePrayerMin;
  $("#prayerRemind").checked = settings.prayerRemind !== false;
  $("#prayerVoice").checked = settings.prayerVoice !== false;
  $("#prayerRemindEveryMin").value = settings.prayerRemindEveryMin || 10;
  $("#newTabDashboard").checked = settings.newTabDashboard !== false;
  $("#updateNotify").checked = settings.updateNotify;
  $("#updateHubUrl").value = settings.updateHubUrl || "";
}

function collect() {
  const choice = $("#adhanChoice").value;
  return {
    city: $("#city").value.trim() || "Cairo",
    country: $("#country").value.trim() || "Egypt",
    method: Number($("#method").value),
    prayerNotify: $("#prayerNotify").checked,
    adhanEnabled: $("#adhanEnabled").checked,
    adhanUrl: choice === "custom" ? $("#adhanUrl").value.trim() : choice,
    adhanVolume: Math.min(1, Math.max(0, Number($("#adhanVolume").value) || 0.9)),
    todoistToken: $("#todoistToken").value.trim(),
    notionToken: $("#notionToken").value.trim(),
    notionDbId: OF.extractNotionId($("#notionDbId").value),
    focusMin: Math.min(180, Math.max(1, Number($("#focusMin").value) || 25)),
    breakMin: Math.min(60, Math.max(1, Number($("#breakMin").value) || 5)),
    pomodoroNotify: $("#pomodoroNotify").checked,
    captureToNotion: $("#captureToNotion").checked,
    notionCaptureDbId: OF.extractNotionId($("#notionCaptureDbId").value),
    obsidianVault: $("#obsidianVault").value.trim(),
    obsidianFolder: $("#obsidianFolder").value.trim() || "Clippings",
    reviewNotify: $("#reviewNotify").checked,
    dailyReviewTime: $("#dailyReviewTime").value.trim() || "21:00",
    autoStartBreak: $("#autoStartBreak").checked,
    focusBlocker: $("#focusBlocker").checked,
    blockSites: $("#blockSites").value.trim(),
    prePrayerMin: Math.min(60, Math.max(0, Number($("#prePrayerMin").value) || 0)),
    prayerRemind: $("#prayerRemind").checked,
    prayerVoice: $("#prayerVoice").checked,
    prayerRemindEveryMin: Math.min(60, Math.max(1, Number($("#prayerRemindEveryMin").value) || 10)),
    newTabDashboard: $("#newTabDashboard").checked,
    updateNotify: $("#updateNotify").checked,
    updateHubUrl: $("#updateHubUrl").value.trim().replace(/\/+$/, "")
  };
}

$("#save").addEventListener("click", async () => {
  const patch = collect();
  // If the Notion database changed, forget the detected schema.
  if (patch.notionDbId !== settings.notionDbId) patch.notionSchema = null;
  if (patch.notionCaptureDbId !== settings.notionCaptureDbId) patch.captureSchema = null;
  settings = await OF.saveSettings(patch);
  await OF.store.set({ prayerCache: null });
  // Ask Chrome for permission to play a custom adhan host, if needed.
  if (patch.adhanUrl && OF.hasChrome && chrome.permissions) {
    try {
      const origin = new URL(patch.adhanUrl).origin + "/*";
      const has = await chrome.permissions.contains({ origins: [origin] });
      if (!has) await chrome.permissions.request({ origins: [origin] });
    } catch (e) { /* built-in hosts already permitted */ }
  }
  await sendBg({ type: "reschedule-all" });
  msg("#saveMsg", "اتحفظت. أوقات الصلاة والتنبيهات اتحدثت.");
});

$("#testAdhan").addEventListener("click", async () => {
  settings = await OF.saveSettings(collect());
  await sendBg({ type: "play-adhan", test: true });
});
$("#stopAdhan").addEventListener("click", () => sendBg({ type: "stop-audio" }));

$("#testTodoist").addEventListener("click", async () => {
  const token = $("#todoistToken").value.trim();
  if (!token) { msg("#todoistMsg", "حط التوكن الأول", true); return; }
  msg("#todoistMsg", "بختبر…");
  try {
    const res = await fetch("https://api.todoist.com/api/v1/tasks?limit=1", {
      headers: { "Authorization": "Bearer " + token }
    });
    if (!res.ok) throw new Error("HTTP " + res.status + " — راجع التوكن");
    msg("#todoistMsg", "تمام، الاتصال بـTodoist شغال. دوس حفظ.");
  } catch (e) { msg("#todoistMsg", "فشل: " + e.message, true); }
});

$("#testNotion").addEventListener("click", async () => {
  const token = $("#notionToken").value.trim();
  const dbId = OF.extractNotionId($("#notionDbId").value);
  if (!token || !dbId) { msg("#notionMsg", "حط التوكن ورابط/ID القاعدة الأول", true); return; }
  msg("#notionMsg", "بختبر وبكتشف الأعمدة…");
  try {
    const res = await fetch("https://api.notion.com/v1/databases/" + dbId, {
      headers: { "Authorization": "Bearer " + token, "Notion-Version": "2022-06-28" }
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error((json && json.message) || ("HTTP " + res.status));
    const props = json.properties || {};
    const names = Object.entries(props).map(([n, p]) => n + " (" + p.type + ")");
    const titleProp = Object.entries(props).find(([, p]) => p.type === "title");
    if (!titleProp) throw new Error("القاعدة دي مفيهاش عمود عنوان");
    settings = await OF.saveSettings(Object.assign(collect(), { notionSchema: null }));
    msg("#notionMsg", "تمام. عمود العنوان: «" + titleProp[0] + "». الأعمدة: " + names.join("، ") + ". دوس حفظ.");
  } catch (e) {
    msg("#notionMsg", "فشل: " + e.message + " — اتأكد إنك عملت Share للقاعدة مع الـIntegration", true);
  }
});

$("#testCaptureNotion").addEventListener("click", async () => {
  const token = $("#notionToken").value.trim();
  const dbId = OF.extractNotionId($("#notionCaptureDbId").value);
  if (!token || !dbId) { msg("#captureNotionMsg", "حط توكن Notion ورابط/ID قاعدة الالتقاط الأول", true); return; }
  msg("#captureNotionMsg", "بختبر اتصال Soulations…");
  try {
    const res = await fetch("https://api.notion.com/v1/databases/" + dbId, {
      headers: { "Authorization": "Bearer " + token, "Notion-Version": "2022-06-28" }
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error((json && json.message) || ("HTTP " + res.status));
    const titleProp = Object.entries(json.properties || {}).find(([, p]) => p.type === "title");
    if (!titleProp) throw new Error("القاعدة دي مفيهاش عمود عنوان");
    settings = await OF.saveSettings(Object.assign(collect(), { captureSchema: null }));
    msg("#captureNotionMsg", "تمام، Soulations متصلة وعمود العنوان «" + titleProp[0] + "». دوس حفظ، وكل التقاط هيتبعت نسخة منه هناك.");
  } catch (e) {
    msg("#captureNotionMsg", "فشل: " + e.message + " — اعمل Share لقاعدة Soulations مع Integration باسم omar-focus وبعدين جرّب تاني", true);
  }
});

load();

/* ---- backup export/import (tokens never exported) ---- */
$("#exportBackup").addEventListener("click", async () => {
  const data = await OF.store.get(["settings", "tasks", "focusTaskId", "captures", "pomodoro", "azkar"]);
  if (data.settings) {
    data.settings = Object.assign({}, data.settings,
      { notionToken: "", todoistToken: "", notionSchema: null, captureSchema: null });
  }
  const blob = new Blob([JSON.stringify({ app: "omar-focus", version: 2, exportedAt: new Date().toISOString(), data }, null, 2)],
    { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "omar-focus-backup.json"; a.click();
  URL.revokeObjectURL(a.href);
  msg("#backupMsg", "اتصدّرت النسخة من غير أي توكنات.");
});
$("#importBackupBtn").addEventListener("click", () => $("#importBackup").click());
$("#importBackup").addEventListener("change", async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || parsed.app !== "omar-focus" || !parsed.data) throw new Error("الملف ده مش نسخة Omar Focus");
    const current = await OF.getSettings();
    const incoming = parsed.data;
    if (incoming.settings) {
      incoming.settings = Object.assign({}, incoming.settings,
        { notionToken: current.notionToken, todoistToken: current.todoistToken });
    }
    await OF.store.set(incoming);
    await sendBg({ type: "reschedule-all" });
    msg("#backupMsg", "اتستوردت النسخة، وتوكناتك الحالية فضلت زي ما هي. حدّث الصفحة.");
    load();
  } catch (err) { msg("#backupMsg", "الاستيراد فشل: " + err.message, true); }
});

$("#checkUpdateNow").addEventListener("click", async () => {
  const url = $("#updateHubUrl").value.trim();
  if (!url) { msg("#updateMsg", "حط رابط مركز التحديثات الأول واحفظ.", true); return; }
  try {
    const info = await OF.checkUpdateHub(url);
    msg("#updateMsg", info.hasUpdate
      ? "في نسخة جديدة " + info.latest + " (أنت على " + info.current + "): " + info.downloadUrl
      : "أنت على أحدث نسخة (" + info.current + ").");
  } catch (e) { msg("#updateMsg", "الفحص فشل: " + e.message, true); }
});

const _tpv = document.querySelector("#testPrayerVoice");
if (_tpv) _tpv.addEventListener("click", () => {
  try { chrome.runtime.sendMessage({ type: "test-prayer-voice" }); } catch (e) {}
});
