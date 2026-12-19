// Omar Focus — popup
"use strict";
const $ = (s) => document.querySelector(s);
let settings, tasks = [], focusTaskId = null, pomodoro = null, prayerInfo = null;
let azkarPeriod = new Date().getHours() < 15 ? "morning" : "evening";
let azkarCounts = {};

function msg(id, text, isErr) {
  const el = $(id); if (!el) return;
  el.textContent = text || "";
  el.classList.toggle("err", !!isErr);
  if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 6000);
}
function sendBg(message) {
  if (OF.hasChrome && chrome.runtime && chrome.runtime.sendMessage) {
    return chrome.runtime.sendMessage(message).catch(() => null);
  }
  return Promise.resolve(null);
}

/* ---------------- tabs ---------------- */
$("#tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-tab]"); if (!btn) return;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b === btn));
  document.querySelectorAll(".tab-page").forEach((p) => p.classList.toggle("active", p.id === "tab-" + btn.dataset.tab));
});
$("#openOptions").addEventListener("click", () => {
  if (OF.hasChrome && chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
  else window.open("options.html", "_blank");
});

/* ---------------- pomodoro ---------------- */
const RING_C = 2 * Math.PI * 88;
$("#ringFg").style.strokeDasharray = RING_C;

function defaultPomodoro() {
  return { mode: "focus", durationMin: settings ? settings.focusMin : 25, running: false,
           endsAt: null, remainingSec: (settings ? settings.focusMin : 25) * 60,
           startedAt: null, sessions: 0, dateKey: OF.dateKey() };
}
async function savePomodoro() { await OF.store.set({ pomodoro }); }
function remainingSec() {
  if (!pomodoro) return 0;
  if (pomodoro.running && pomodoro.endsAt) return Math.max(0, Math.round((pomodoro.endsAt - Date.now()) / 1000));
  return pomodoro.remainingSec || 0;
}
function renderPomodoro() {
  if (!pomodoro) return;
  const rem = remainingSec();
  const mm = String(Math.floor(rem / 60)).padStart(2, "0");
  const ss = String(rem % 60).padStart(2, "0");
  $("#timer").textContent = mm + ":" + ss;
  $("#modeLabel").textContent = pomodoro.mode === "break" ? "راحة — قوم اتحرك" : "تركيز";
  $("#ring").classList.toggle("break", pomodoro.mode === "break");
  const total = pomodoro.durationMin * 60;
  $("#ringFg").style.strokeDashoffset = RING_C * (1 - (total ? rem / total : 0));
  const btn = $("#startPause");
  btn.textContent = pomodoro.running ? "إيقاف مؤقت" : (rem < total ? "كمّل" : "ابدأ");
  btn.classList.toggle("pause", pomodoro.running);
  $("#anchors").textContent = pomodoro.running && pomodoro.endsAt
    ? "بدأت " + OF.fmtTime(new Date(pomodoro.startedAt)) + " • تخلص " + OF.fmtTime(new Date(pomodoro.endsAt))
    : "";
  $("#sessionsNote").textContent = pomodoro.sessions
    ? "جلسات تركيز النهاردة: " + pomodoro.sessions : "أول جلسة النهاردة لسه — 10 دقايق بس تكفي للبداية";
  document.querySelectorAll("#presetChips .chip").forEach((c) => {
    const mode = c.dataset.mode || "focus";
    c.classList.toggle("active", mode === pomodoro.mode && Number(c.dataset.min) === pomodoro.durationMin);
  });
}
$("#presetChips").addEventListener("click", async (e) => {
  const chip = e.target.closest(".chip"); if (!chip) return;
  pomodoro.mode = chip.dataset.mode || "focus";
  pomodoro.durationMin = Number(chip.dataset.min);
  pomodoro.running = false; pomodoro.endsAt = null; pomodoro.startedAt = null;
  pomodoro.remainingSec = pomodoro.durationMin * 60;
  await savePomodoro(); await sendBg({ type: "pomodoro-clear" });
  renderPomodoro();
});
$("#startPause").addEventListener("click", async () => {
  if (pomodoro.running) {
    pomodoro.remainingSec = remainingSec();
    pomodoro.running = false; pomodoro.endsAt = null;
    await savePomodoro(); await sendBg({ type: "pomodoro-clear" });
  } else {
    if (remainingSec() <= 0) pomodoro.remainingSec = pomodoro.durationMin * 60;
    pomodoro.running = true;
    pomodoro.startedAt = Date.now();
    pomodoro.endsAt = Date.now() + pomodoro.remainingSec * 1000;
    await savePomodoro(); await sendBg({ type: "pomodoro-schedule" });
  }
  renderPomodoro();
});
$("#resetTimer").addEventListener("click", async () => {
  pomodoro.running = false; pomodoro.endsAt = null; pomodoro.startedAt = null;
  pomodoro.remainingSec = pomodoro.durationMin * 60;
  await savePomodoro(); await sendBg({ type: "pomodoro-clear" });
  renderPomodoro();
});
$("#finishTask").addEventListener("click", async () => {
  const t = tasks.find((x) => x.id === focusTaskId);
  if (!t) { msg("#nowMsg", "مفيش مهمة مختارة لسه", true); return; }
  await toggleTask(t, true);
  msg("#nowMsg", "تمام، خلّصت: " + t.title);
});
setInterval(async () => {
  if (!pomodoro) return;
  if (pomodoro.running && remainingSec() <= 0) {
    // background alarm normally handles this; refresh state from storage
    const data = await OF.store.get(["pomodoro"]);
    if (data.pomodoro) pomodoro = data.pomodoro;
  }
  renderPomodoro();
  renderNextPrayer();
}, 1000);

/* ---------------- tasks ---------------- */
async function saveTasks() { await OF.store.set({ tasks, focusTaskId }); }
function renderFocusTask() {
  const t = tasks.find((x) => x.id === focusTaskId && !x.done);
  const el = $("#focusTask");
  el.textContent = t ? t.title : "اختر مهمة من تبويب «مهام»";
  el.classList.toggle("empty", !t);
}
function taskRow(t, top3) {
  const row = document.createElement("div");
  row.className = "task" + (t.done ? " done" : "") + (top3 ? " top3" : "");
  const check = document.createElement("button");
  check.className = "check"; check.textContent = t.done ? "✓" : "";
  check.title = t.done ? "إعادة فتح" : "إنهاء";
  check.addEventListener("click", () => toggleTask(t));
  const body = document.createElement("div"); body.style.flex = "1"; body.style.minWidth = "0";
  const title = document.createElement("div"); title.className = "t-title"; title.textContent = t.title;
  body.appendChild(title);
  if (t.due) {
    const meta = document.createElement("div"); meta.className = "t-meta"; meta.textContent = t.due;
    body.appendChild(meta);
  }
  const src = document.createElement("span");
  src.className = "src " + t.source;
  src.textContent = t.source === "todoist" ? "Todoist" : t.source === "notion" ? "Notion" : "محلي";
  const focus = document.createElement("button");
  focus.className = "mini" + (focusTaskId === t.id ? " focus-on" : "");
  focus.textContent = "◎"; focus.title = "دي مهمة التركيز";
  focus.addEventListener("click", async () => { focusTaskId = t.id; await saveTasks(); renderTasks(); renderFocusTask(); });
  const del = document.createElement("button");
  del.className = "mini"; del.textContent = "✕"; del.title = "حذف من القائمة المحلية";
  del.addEventListener("click", async () => {
    tasks = tasks.filter((x) => x.id !== t.id);
    if (focusTaskId === t.id) focusTaskId = null;
    await saveTasks(); renderTasks(); renderFocusTask();
  });
  row.append(check, body, src, focus, del);
  return row;
}
function renderTasks() {
  const list = $("#taskList"); list.innerHTML = "";
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  if (!tasks.length) {
    list.innerHTML = '<div class="empty-note">لسه مفيش مهام.<br>اكتب مهمة واحدة صغيرة وابدأ بـ10 دقايق.</div>';
    return;
  }
  if (open.length) {
    const h = document.createElement("div"); h.className = "section-title";
    h.textContent = "مهام النهاردة — 3 بس في الواجهة";
    list.appendChild(h);
    open.slice(0, 3).forEach((t) => list.appendChild(taskRow(t, true)));
  }
  if (open.length > 3) {
    const h = document.createElement("div"); h.className = "section-title";
    h.textContent = "في الانتظار (" + (open.length - 3) + ")";
    list.appendChild(h);
    open.slice(3).forEach((t) => list.appendChild(taskRow(t, false)));
  }
  if (done.length) {
    const h = document.createElement("div"); h.className = "section-title";
    h.textContent = "خلصت (" + done.length + ")";
    list.appendChild(h);
    done.slice(0, 10).forEach((t) => list.appendChild(taskRow(t, false)));
  }
}

async function toggleTask(t, forceDone) {
  const nextDone = forceDone ? true : !t.done;
  t.done = nextDone;
  if (nextDone && focusTaskId === t.id) {
    const next = tasks.find((x) => !x.done && x.id !== t.id);
    focusTaskId = next ? next.id : null;
  }
  await saveTasks(); renderTasks(); renderFocusTask();
  try {
    if (t.source === "todoist" && t.externalId && settings.todoistToken) {
      await todoistFetch("/tasks/" + encodeURIComponent(t.externalId) + (nextDone ? "/close" : "/reopen"), { method: "POST" });
    } else if (t.source === "notion" && t.externalId && settings.notionToken) {
      await notionSetDone(t.externalId, nextDone);
    }
  } catch (e) {
    msg("#tasksMsg", "اتحفظت محليًا، لكن المزامنة فشلت: " + e.message, true);
  }
}

$("#addForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("#newTask").value.trim(); if (!title) return;
  const source = $("#taskSource").value;
  const task = { id: OF.uid(), title, done: false, source, externalId: null, createdAt: Date.now() };
  $("#newTask").value = "";
  try {
    if (source === "todoist") {
      if (!settings.todoistToken) throw new Error("حط Todoist Token من الإعدادات الأول");
      const created = await todoistFetch("/tasks", { method: "POST", body: { content: title, due_string: "today" } });
      task.externalId = created && created.id ? String(created.id) : null;
    } else if (source === "notion") {
      if (!settings.notionToken || !settings.notionDbId) throw new Error("حط Notion Token وDatabase ID من الإعدادات الأول");
      const created = await notionCreateTask(title);
      task.externalId = created && created.id ? created.id : null;
    }
    tasks.unshift(task);
    if (!focusTaskId) focusTaskId = task.id;
    await saveTasks(); renderTasks(); renderFocusTask();
    msg("#tasksMsg", "اتضافت" + (source !== "local" ? " واتبعتت لـ" + source : ""));
  } catch (err) {
    task.source = "local";
    tasks.unshift(task);
    await saveTasks(); renderTasks(); renderFocusTask();
    msg("#tasksMsg", "اتحفظت محليًا بس: " + err.message, true);
  }
});

/* ---- Todoist ---- */
async function todoistFetch(path, opts) {
  opts = opts || {};
  const res = await fetch("https://api.todoist.com/api/v1" + path, {
    method: opts.method || "GET",
    headers: { "Authorization": "Bearer " + settings.todoistToken, "Content-Type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (!res.ok) throw new Error("Todoist HTTP " + res.status);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
$("#syncTodoist").addEventListener("click", async () => {
  if (!settings.todoistToken) { msg("#tasksMsg", "حط Todoist Token من الإعدادات الأول", true); return; }
  msg("#tasksMsg", "بزامن Todoist…");
  try {
    const data = await todoistFetch("/tasks?limit=50");
    const items = Array.isArray(data) ? data : (data.results || []);
    let added = 0;
    items.forEach((it) => {
      const extId = String(it.id);
      if (tasks.some((t) => t.source === "todoist" && t.externalId === extId)) return;
      tasks.push({ id: OF.uid(), title: it.content || "(بدون عنوان)", done: false,
                   source: "todoist", externalId: extId,
                   due: it.due ? (it.due.string || it.due.date || "") : "", createdAt: Date.now() });
      added++;
    });
    await saveTasks(); renderTasks(); renderFocusTask();
    msg("#tasksMsg", "Todoist: " + items.length + " مهمة، جديدة " + added);
  } catch (e) { msg("#tasksMsg", "مزامنة Todoist فشلت: " + e.message, true); }
});

/* ---- Notion ---- */
async function notionFetch(path, opts) {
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
async function notionSchema() {
  if (settings.notionSchema) return settings.notionSchema;
  const db = await notionFetch("/databases/" + OF.extractNotionId(settings.notionDbId));
  const props = db.properties || {};
  const schema = { titleProp: null, checkboxProp: null, statusProp: null, statusType: null, doneOption: null, todoOption: null };
  Object.entries(props).forEach(([name, p]) => {
    if (p.type === "title") schema.titleProp = name;
    if (p.type === "checkbox") {
      // Prefer a checkbox that actually means "done" (e.g. Omar's Daily: DB
      // also has a "Calendar Sync?" checkbox that must not be touched).
      if (/done|complete|completed|تم|منجز|مكتمل|خلص/i.test(name)) schema.checkboxProp = name;
      else if (!schema.checkboxProp) schema.checkboxProp = name;
    }
    if ((p.type === "status" || p.type === "select") && !schema.statusProp) {
      const options = ((p[p.type] || {}).options || []).map((o) => o.name);
      const done = options.find((o) => /done|complete|completed|تم|منجز|مكتمل/i.test(o));
      const todo = options.find((o) => /not started|to do|todo|لم يبدأ|جديد/i.test(o)) || options[0];
      if (done || todo) { schema.statusProp = name; schema.statusType = p.type; schema.doneOption = done || null; schema.todoOption = todo || null; }
    }
  });
  if (!schema.titleProp) throw new Error("مش لاقي عمود عنوان في قاعدة Notion دي");
  settings = await OF.saveSettings({ notionSchema: schema });
  return schema;
}
async function notionCreateTask(title) {
  const schema = await notionSchema();
  const properties = {};
  properties[schema.titleProp] = { title: [{ text: { content: title } }] };
  if (schema.checkboxProp) properties[schema.checkboxProp] = { checkbox: false };
  else if (schema.statusProp && schema.todoOption) properties[schema.statusProp] = { [schema.statusType]: { name: schema.todoOption } };
  return notionFetch("/pages", { method: "POST",
    body: { parent: { database_id: OF.extractNotionId(settings.notionDbId) }, properties } });
}
async function notionSetDone(pageId, done) {
  const schema = await notionSchema();
  const properties = {};
  if (schema.checkboxProp) properties[schema.checkboxProp] = { checkbox: done };
  else if (schema.statusProp && (done ? schema.doneOption : schema.todoOption)) {
    properties[schema.statusProp] = { [schema.statusType]: { name: done ? schema.doneOption : schema.todoOption } };
  } else throw new Error("قاعدة Notion مفيهاش عمود حالة/Checkbox معروف");
  return notionFetch("/pages/" + pageId, { method: "PATCH", body: { properties } });
}
$("#syncNotion").addEventListener("click", async () => {
  if (!settings.notionToken || !settings.notionDbId) { msg("#tasksMsg", "حط Notion Token وDatabase ID من الإعدادات الأول", true); return; }
  msg("#tasksMsg", "بزامن Notion…");
  try {
    const schema = await notionSchema();
    const data = await notionFetch("/databases/" + OF.extractNotionId(settings.notionDbId) + "/query",
      { method: "POST", body: { page_size: 50 } });
    let added = 0, seen = 0;
    (data.results || []).forEach((page) => {
      const props = page.properties || {};
      const titleArr = (props[schema.titleProp] || {}).title || [];
      const title = titleArr.map((x) => x.plain_text || "").join("").trim();
      if (!title) return;
      let done = false;
      if (schema.checkboxProp && props[schema.checkboxProp]) done = !!props[schema.checkboxProp].checkbox;
      if (schema.statusProp && props[schema.statusProp]) {
        const val = props[schema.statusProp][schema.statusType];
        if (val && schema.doneOption && val.name === schema.doneOption) done = true;
      }
      if (done) return;
      seen++;
      if (tasks.some((t) => t.source === "notion" && t.externalId === page.id)) return;
      tasks.push({ id: OF.uid(), title, done: false, source: "notion", externalId: page.id, createdAt: Date.now() });
      added++;
    });
    await saveTasks(); renderTasks(); renderFocusTask();
    msg("#tasksMsg", "Notion: " + seen + " مهمة مفتوحة، جديدة " + added);
  } catch (e) { msg("#tasksMsg", "مزامنة Notion فشلت: " + e.message, true); }
});

/* ---------------- prayer ---------------- */
function renderNextPrayer() {
  if (!prayerInfo || !prayerInfo.next) return;
  const n = prayerInfo.next;
  $("#npName").textContent = n.ar + (n.tomorrow ? " (بكرة)" : "");
  $("#npTime").textContent = OF.fmtTime(n.date);
  $("#npSub").textContent = OF.cityAr(settings.city) + " • بعد " + OF.fmtCountdown(n.date - Date.now());
}
async function renderPrayer() {
  renderNextPrayer();
  if (!prayerInfo) return;
  $("#hijri").textContent = (prayerInfo.today.hijri || "") + " • " + OF.cityAr(settings.city);
  const now = new Date();
  const doneMap = await OF.getPrayerDone();
  const list = $("#prayerList"); list.innerHTML = "";
  prayerInfo.list.forEach((p) => {
    const row = document.createElement("div");
    row.className = "prayer-row" +
      (prayerInfo.next && prayerInfo.next.key === p.key && !prayerInfo.next.tomorrow ? " next" : "") +
      (p.date < now ? " past" : "");
    const name = document.createElement("div"); name.className = "p-name"; name.textContent = p.ar;
    const time = document.createElement("div"); time.className = "p-time"; time.textContent = OF.fmtTime(p.date);
    row.append(name, time);
    if (!p.noAdhan) {
      const done = !!doneMap[p.key];
      const btn = document.createElement("button");
      btn.className = "p-done" + (done ? " done" : "");
      btn.textContent = done ? "صليتها ✓" : "صليتها؟";
      btn.title = done ? "دوس لو عاوز تلغي العلامة" : "علّم إنك صليت عشان التذكير يقف";
      btn.addEventListener("click", async () => {
        await OF.setPrayerDone(p.key, !done);
        sendBg({ type: "reschedule-all" });
        renderPrayer();
      });
      row.appendChild(btn);
    }
    list.appendChild(row);
  });
}
async function loadPrayer(force) {
  try {
    prayerInfo = await OF.getPrayerInfo(settings, force);
    renderPrayer();
  } catch (e) {
    $("#prayerList").innerHTML = '<div class="empty-note">مش قادر أجيب أوقات الصلاة دلوقتي.<br>اتأكد من النت ومن اسم المدينة في الإعدادات.</div>';
    msg("#prayerMsg", e.message, true);
  }
}
$("#testAdhan").addEventListener("click", async () => {
  msg("#prayerMsg", "بشغّل الأذان للتجربة…");
  const r = await sendBg({ type: "play-adhan", test: true });
  if (!r) msg("#prayerMsg", "التجربة بتشتغل من الإضافة المثبتة في كروم", true);
});
$("#stopAdhan").addEventListener("click", () => sendBg({ type: "stop-audio" }));

/* ---------------- azkar ---------------- */
async function saveAzkar() {
  await OF.store.set({ azkar: { dateKey: OF.dateKey(), counts: azkarCounts } });
}
function renderAzkar() {
  document.querySelectorAll("#azkarSwitch button").forEach((b) =>
    b.classList.toggle("active", b.dataset.period === azkarPeriod));
  const items = window.AZKAR[azkarPeriod];
  const list = $("#azkarList"); list.innerHTML = "";
  let doneCount = 0;
  items.forEach((z, i) => {
    const key = azkarPeriod + ":" + i;
    const c = azkarCounts[key] || 0;
    const done = c >= z.count;
    if (done) doneCount++;
    const card = document.createElement("div");
    card.className = "zikr" + (done ? " done" : "");
    const h = document.createElement("h4"); h.textContent = z.title;
    const p = document.createElement("p"); p.textContent = z.text;
    const btn = document.createElement("button");
    btn.className = "counter";
    btn.textContent = done ? "تمام ✓ " + c + " / " + z.count : "عدّ: " + c + " / " + z.count;
    btn.addEventListener("click", async () => {
      if ((azkarCounts[key] || 0) < z.count) {
        azkarCounts[key] = (azkarCounts[key] || 0) + 1;
        if (navigator.vibrate) navigator.vibrate(15);
        await saveAzkar(); renderAzkar();
      }
    });
    card.append(h, p, btn);
    list.appendChild(card);
  });
  $("#azkarProgress").textContent = "خلّصت " + doneCount + " من " + items.length;
}
$("#azkarSwitch").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-period]"); if (!btn) return;
  azkarPeriod = btn.dataset.period; renderAzkar();
});
$("#resetAzkar").addEventListener("click", async () => {
  Object.keys(azkarCounts).forEach((k) => { if (k.startsWith(azkarPeriod + ":")) delete azkarCounts[k]; });
  await saveAzkar(); renderAzkar();
});

/* ---------------- init ---------------- */
(async function init() {
  settings = await OF.getSettings();
  const data = await OF.store.get(["tasks", "focusTaskId", "pomodoro", "azkar"]);
  tasks = data.tasks || [];
  focusTaskId = data.focusTaskId || null;
  pomodoro = data.pomodoro || defaultPomodoro();
  if (pomodoro.dateKey !== OF.dateKey()) { pomodoro.sessions = 0; pomodoro.dateKey = OF.dateKey(); }
  if (data.azkar && data.azkar.dateKey === OF.dateKey()) azkarCounts = data.azkar.counts || {};
  if (!tasks.some((t) => t.id === focusTaskId && !t.done)) {
    const first = tasks.find((t) => !t.done);
    focusTaskId = first ? first.id : null;
  }
  renderPomodoro(); renderTasks(); renderFocusTask(); renderAzkar();
  await loadCaptures();
  if (location.hash === "#capture") document.querySelector('#tabs button[data-tab="capture"]').click();
  await loadPrayer(false);
  sendBg({ type: "reschedule-all" });
})();

/* ---------------- Omar Capture ---------------- */
let captures = [], captureCategory = "link", captureFilter = "inbox", currentTab = null;

$("#openSidePanel").addEventListener("click", async () => {
  try {
    if (OF.hasChrome && chrome.sidePanel && chrome.windows) {
      const win = await chrome.windows.getCurrent();
      await chrome.sidePanel.open({ windowId: win.id });
      window.close();
    } else msg("#nowMsg", "التثبيت الجانبي بيشتغل من كروم المثبتة فيه الإضافة", true);
  } catch (e) { msg("#nowMsg", "مش قادر أفتح اللوحة الجانبية: " + e.message, true); }
});

function renderCaptureCats() {
  const wrap = $("#captureCats"); wrap.innerHTML = "";
  OF.CAPTURE_CATEGORIES.forEach((c) => {
    const b = document.createElement("button");
    b.className = "chip" + (captureCategory === c.key ? " active" : "");
    b.textContent = c.ar;
    b.addEventListener("click", () => { captureCategory = c.key; renderCaptureCats(); });
    wrap.appendChild(b);
  });
}
async function loadCurrentTab() {
  try {
    if (OF.hasChrome && chrome.tabs && chrome.tabs.query) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      currentTab = tabs && tabs[0] ? tabs[0] : null;
    }
  } catch (e) { currentTab = null; }
  if (currentTab && currentTab.url && !currentTab.url.startsWith("chrome")) {
    $("#ccTitle").textContent = currentTab.title || currentTab.url;
    $("#ccUrl").textContent = currentTab.url;
  } else {
    $("#ccTitle").textContent = "افتح أي صفحة ودوس حفظ، أو ضيف يدويًا تحت";
    $("#ccUrl").textContent = "";
  }
}
function remindTimestamp() {
  const days = Number($("#captureRemind").value);
  if (!days) return null;
  const d = new Date(); d.setDate(d.getDate() + days); d.setHours(10, 0, 0, 0);
  return d.getTime();
}
async function saveCaptureFlow(input) {
  const { capture, duplicate } = await OF.addCapture(input);
  captures = await OF.getCaptures();
  renderCaptures(); renderReviewCard();
  sendBg({ type: "reschedule-all" });
  if (duplicate) {
    msg("#captureMsg", "دي محفوظة عندك أصلًا من " + OF.ageAr(capture.createdAt) + " — حدّثتها بدل ما أكررها");
    return capture;
  }
  msg("#captureMsg", "اتحفظت. هفكّرك بيها عشان ما تتنسيش");
  if (!capture.notionId) {
    OF.sendCaptureToNotion(capture)
      .then(async (page) => { if (page) { captures = await OF.getCaptures(); renderCaptures(); } })
      .catch((e) => msg("#captureMsg", "اتحفظت محليًا، وNotion رفض: " + e.message + " (اعمل Share لقاعدة Soulations مع omar-focus)", true));
  }
  return capture;
}
$("#saveCapture").addEventListener("click", async () => {
  if (!currentTab || !currentTab.url || currentTab.url.startsWith("chrome")) {
    msg("#captureMsg", "مفيش صفحة حالية تتحفظ — ضيف يدويًا تحت", true); return;
  }
  await saveCaptureFlow({ title: currentTab.title, url: currentTab.url,
    note: $("#captureNote").value.trim(), category: captureCategory,
    remindAt: remindTimestamp(), source: "popup" });
  $("#captureNote").value = "";
});
$("#saveManual").addEventListener("click", async () => {
  const title = $("#manualTitle").value.trim();
  const url = $("#manualUrl").value.trim();
  if (!title && !url) { msg("#captureMsg", "اكتب عنوان أو رابط الأول", true); return; }
  await saveCaptureFlow({ title: title || url, url,
    note: $("#captureNote").value.trim(), category: captureCategory,
    remindAt: remindTimestamp(), source: "manual" });
  $("#manualTitle").value = ""; $("#manualUrl").value = ""; $("#captureNote").value = "";
});
$("#captureFilters").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-filter]"); if (!b) return;
  captureFilter = b.dataset.filter;
  document.querySelectorAll("#captureFilters .chip").forEach((c) => c.classList.toggle("active", c === b));
  renderCaptures();
});
$("#captureSearch").addEventListener("input", renderCaptures);

function captureRow(c) {
  const due = c.status === "inbox" && c.remindAt && c.remindAt <= Date.now();
  const row = document.createElement("div");
  row.className = "capture" + (due ? " due" : "");
  const title = document.createElement("div"); title.className = "c-title"; title.textContent = c.title;
  row.appendChild(title);
  if (c.note) {
    const note = document.createElement("div"); note.className = "c-note";
    note.textContent = "ليه حفظته: " + c.note;
    row.appendChild(note);
  }
  if (c.selection) {
    const sel = document.createElement("div"); sel.className = "c-note";
    sel.textContent = "«" + c.selection.slice(0, 220) + (c.selection.length > 220 ? "…" : "") + "»";
    row.appendChild(sel);
  }
  const cat = OF.CAPTURE_CATEGORIES.find((x) => x.key === c.category);
  const meta = document.createElement("div"); meta.className = "c-meta";
  meta.textContent = [cat ? cat.ar : "", OF.domainOf(c.url), OF.ageAr(c.createdAt),
    due ? "جه وقت مراجعتها" : (c.remindAt && c.status === "inbox" ? "تذكير " + new Date(c.remindAt).toLocaleDateString("ar-EG") : ""),
    c.notionId ? "في Notion" : ""].filter(Boolean).join(" • ");
  row.appendChild(meta);

  const actions = document.createElement("div"); actions.className = "c-actions";
  const mk = (label, cls, fn) => {
    const b = document.createElement("button"); b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener("click", fn); actions.appendChild(b);
  };
  if (c.url) mk("افتح", "primary", async () => {
    await OF.updateCapture(c.id, { openCount: (c.openCount || 0) + 1, lastOpenedAt: Date.now() });
    if (OF.hasChrome && chrome.tabs) chrome.tabs.create({ url: c.url });
    else window.open(c.url, "_blank");
  });
  if (c.status === "inbox") mk("راجعتها ✓", "", async () => {
    await OF.updateCapture(c.id, { status: "reviewed", reviewedAt: Date.now(), remindAt: null });
    captures = await OF.getCaptures(); renderCaptures(); renderReviewCard(); sendBg({ type: "reschedule-all" });
  });
  mk("حوّلها مهمة", "", async () => {
    tasks.unshift({ id: OF.uid(), title: c.title, done: false, source: "local", externalId: null, createdAt: Date.now() });
    focusTaskId = tasks[0].id;
    await saveTasks(); renderTasks(); renderFocusTask();
    await OF.updateCapture(c.id, { status: "reviewed", reviewedAt: Date.now(), remindAt: null });
    captures = await OF.getCaptures(); renderCaptures(); renderReviewCard();
    msg("#captureMsg", "بقت مهمة التركيز الحالية");
  });
  if (c.status === "inbox") mk("فكّرني بكرة", "", async () => {
    const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0);
    await OF.updateCapture(c.id, { remindAt: d.getTime() });
    captures = await OF.getCaptures(); renderCaptures(); sendBg({ type: "reschedule-all" });
  });
  if (c.status !== "archived") mk("أرشف", "", async () => {
    await OF.updateCapture(c.id, { status: "archived", remindAt: null });
    captures = await OF.getCaptures(); renderCaptures(); renderReviewCard(); sendBg({ type: "reschedule-all" });
  });
  mk("حذف", "", async () => {
    captures = captures.filter((x) => x.id !== c.id);
    await OF.store.set({ captures }); renderCaptures(); renderReviewCard();
  });
  row.appendChild(actions);
  return row;
}
function renderCaptures() {
  const q = ($("#captureSearch").value || "").trim().toLowerCase();
  let items = captures.slice();
  if (captureFilter !== "all") items = items.filter((c) => c.status === captureFilter);
  if (q) items = items.filter((c) => (c.title + " " + c.note + " " + c.url + " " + c.selection).toLowerCase().includes(q));
  // due first, then oldest first — the forgotten stuff surfaces, not the newest
  items.sort((a, b) => {
    const ad = a.remindAt && a.remindAt <= Date.now() ? 0 : 1;
    const bd = b.remindAt && b.remindAt <= Date.now() ? 0 : 1;
    return ad - bd || a.createdAt - b.createdAt;
  });
  const list = $("#captureList"); list.innerHTML = "";
  if (!items.length) {
    list.innerHTML = '<div class="empty-note">' +
      (captureFilter === "inbox" ? "مفيش حاجة مستنية مراجعة. دماغك فاضية والسيستم فاكر." : "مفيش نتائج هنا.") + "</div>";
  } else items.slice(0, 50).forEach((c) => list.appendChild(captureRow(c)));
  const n = OF.unreviewed(captures).length;
  const badge = $("#captureBadge");
  badge.textContent = n; badge.classList.toggle("show", n > 0);
}
function renderReviewCard() {
  const inbox = OF.unreviewed(captures).slice().sort((a, b) => a.createdAt - b.createdAt);
  const wrap = $("#reviewCard"); wrap.innerHTML = "";
  if (!inbox.length) return;
  const oldest = inbox[0];
  const card = document.createElement("div"); card.className = "review-card";
  const t = document.createElement("div"); t.className = "rc-title";
  t.textContent = "عندك " + inbox.length + " حاجة محفوظة لسه ما اتراجعتش";
  const s = document.createElement("div"); s.className = "rc-sub";
  s.textContent = "أقدم واحدة " + OF.ageAr(oldest.createdAt) + ": " + oldest.title;
  const b = document.createElement("button"); b.textContent = "راجع واحدة بس دلوقتي";
  b.addEventListener("click", () => document.querySelector('#tabs button[data-tab="capture"]').click());
  card.append(t, s, b); wrap.appendChild(card);
}
$("#reviewOldest").addEventListener("click", () => {
  captureFilter = "inbox";
  document.querySelectorAll("#captureFilters .chip").forEach((c) => c.classList.toggle("active", c.dataset.filter === "inbox"));
  renderCaptures();
  const first = $("#captureList .capture");
  if (first) first.scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#exportCaptures").addEventListener("click", () => {
  const esc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const rows = [["title","url","note","category","status","created","remind"]]
    .concat(captures.map((c) => [c.title, c.url, c.note, c.category, c.status,
      new Date(c.createdAt).toISOString(), c.remindAt ? new Date(c.remindAt).toISOString() : ""]));
  const csv = "﻿" + rows.map((r) => r.map(esc).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = "omar-capture.csv"; a.click();
  URL.revokeObjectURL(a.href);
});
async function loadCaptures() {
  captures = await OF.getCaptures();
  renderCaptureCats(); renderCaptures(); renderReviewCard();
  await loadCurrentTab();
}

const _clipBtn = document.querySelector("#clipObsidian");
if (_clipBtn) _clipBtn.addEventListener("click", async () => {
  const form = document.querySelector("#clipForm");
  const show = form.style.display === "none";
  form.style.display = show ? "block" : "none";
  if (show) {
    document.querySelector("#clipTitle").value = (document.querySelector("#ccTitle") || {}).textContent || "";
    document.querySelector("#clipUrl").value = (document.querySelector("#ccUrl") || {}).textContent || "";
    const d = new Date();
    document.querySelector("#clipDate").value = d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    document.querySelector("#clipExtra").focus();
    // Prefill author / published date from the page itself, so Omar sees
    // and can edit the properties before saving (not just behind the scenes).
    if (OF.hasChrome && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: "clip-metadata" }).then((res) => {
        if (!res || !res.ok) return;
        if (res.author && !document.querySelector("#clipAuthor").value)
          document.querySelector("#clipAuthor").value = res.author;
        if (res.published && !document.querySelector("#clipPublished").value)
          document.querySelector("#clipPublished").value = res.published;
      }).catch(() => null);
    }
  }
});
const _clipSave = document.querySelector("#clipSave");
if (_clipSave) _clipSave.addEventListener("click", async () => {
  const msg = document.querySelector("#captureMsg");
  const saveBtn = document.querySelector("#clipSave");
  if (saveBtn) saveBtn.disabled = true; // one click = one note, no duplicates
  if (msg) msg.textContent = "بقرأ الصفحة وبحفظ النوت في Soulations…";
  try {
    const res = await chrome.runtime.sendMessage({ type: "clip-soulations", note: {
      title: document.querySelector("#clipTitle").value,
      date: document.querySelector("#clipDate").value,
      category: document.querySelector("#clipCat").value,
      extra: document.querySelector("#clipExtra").value,
      url: document.querySelector("#clipUrl").value,
      author: document.querySelector("#clipAuthor").value,
      published: document.querySelector("#clipPublished").value
    }});
    if (msg) msg.textContent = res && res.ok
      ? (res.partial ? "اتحفظت النوت، بس آخر جزء من المحتوى ما وصلش — افتحها في Soulations قبل ما تحفظها تاني" : "اتحفظت النوت في Soulations ✓")
      : ((res && res.error) || "حصلت مشكلة، جرّب تاني");
    if (res && res.ok) document.querySelector("#clipForm").style.display = "none";
  } catch (e) { if (msg) msg.textContent = "حصلت مشكلة، جرّب تاني"; }
  finally { if (saveBtn) saveBtn.disabled = false; }
});
