// Omar Focus — new-tab dashboard: one task, one timer, nothing forgotten
"use strict";
const $ = (s) => document.querySelector(s);
let settings, tasks = [], focusTaskId = null, pomodoro = null, captures = [], prayerInfo = null;

function sendBg(message) {
  if (OF.hasChrome && chrome.runtime && chrome.runtime.sendMessage) {
    return chrome.runtime.sendMessage(message).catch(() => null);
  }
  return Promise.resolve(null);
}
function remainingSec() {
  if (!pomodoro) return 0;
  if (pomodoro.running && pomodoro.endsAt) return Math.max(0, Math.round((pomodoro.endsAt - Date.now()) / 1000));
  return pomodoro.remainingSec || 0;
}
function render() {
  const now = new Date();
  $("#clock").textContent = OF.fmtTime(now).replace(/ [صم]$/, "");
  $("#dateLine").textContent = now.toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
    (prayerInfo && prayerInfo.today.hijri ? " • " + prayerInfo.today.hijri : "");
  if (prayerInfo && prayerInfo.next) {
    $("#nextPrayerLine").textContent = prayerInfo.next.ar + " " + OF.fmtTime(prayerInfo.next.date) +
      " • بعد " + OF.fmtCountdown(prayerInfo.next.date - Date.now());
  }
  const t = tasks.find((x) => x.id === focusTaskId && !x.done);
  $("#focusTask").textContent = t ? t.title : "اختر مهمة من الإضافة وابدأ بـ10 دقايق";
  if (pomodoro) {
    const rem = remainingSec();
    $("#timer").textContent = String(Math.floor(rem / 60)).padStart(2, "0") + ":" + String(rem % 60).padStart(2, "0");
    $("#timerMode").textContent = (pomodoro.mode === "break" ? "راحة" : "تركيز") +
      (pomodoro.sessions ? " • جلسات النهاردة: " + pomodoro.sessions : "");
    $("#startPause").textContent = pomodoro.running ? "إيقاف مؤقت" : "ابدأ التركيز";
    $("#startPause").classList.toggle("pause", pomodoro.running);
  }
  const top = tasks.filter((x) => !x.done).slice(0, 3);
  $("#topTasks").innerHTML = top.length
    ? top.map((x, i) => '<div class="dash-item">' + (i + 1) + ". " + escapeHtml(x.title) + "</div>").join("")
    : '<div class="dash-item">مفيش مهام مفتوحة. اكتب مهمة واحدة صغيرة.</div>';

  const inbox = OF.unreviewed(captures).slice().sort((a, b) => a.createdAt - b.createdAt);
  const wrap = $("#captureReview"); wrap.innerHTML = "";
  if (!inbox.length) {
    wrap.innerHTML = '<div class="dash-item">مفيش حاجة مستنية. كل اللي حفظته اتراچع.</div>';
  } else {
    const head = document.createElement("div"); head.className = "dash-item";
    head.innerHTML = "<b>" + inbox.length + " حاجة محفوظة</b><small>الأقدم الأول — راجع واحدة بس</small>";
    wrap.appendChild(head);
    inbox.slice(0, 3).forEach((c) => {
      const item = document.createElement("div"); item.className = "dash-item";
      const title = document.createElement("div"); title.textContent = c.title;
      const small = document.createElement("small");
      small.textContent = [OF.domainOf(c.url), OF.ageAr(c.createdAt), c.note ? "ليه: " + c.note : ""].filter(Boolean).join(" • ");
      const actions = document.createElement("div"); actions.className = "dash-actions";
      if (c.url) {
        const open = document.createElement("button"); open.className = "primary"; open.textContent = "افتح";
        open.addEventListener("click", async () => {
          await OF.updateCapture(c.id, { openCount: (c.openCount || 0) + 1, lastOpenedAt: Date.now() });
          window.open(c.url, "_blank");
        });
        actions.appendChild(open);
      }
      const done = document.createElement("button"); done.textContent = "راجعتها ✓";
      done.addEventListener("click", async () => {
        await OF.updateCapture(c.id, { status: "reviewed", reviewedAt: Date.now(), remindAt: null });
        captures = await OF.getCaptures(); render(); sendBg({ type: "reschedule-all" });
      });
      const snooze = document.createElement("button"); snooze.textContent = "فكّرني بكرة";
      snooze.addEventListener("click", async () => {
        const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0);
        await OF.updateCapture(c.id, { remindAt: d.getTime() });
        captures = await OF.getCaptures(); render(); sendBg({ type: "reschedule-all" });
      });
      actions.append(done, snooze);
      item.append(title, small, actions);
      wrap.appendChild(item);
    });
  }
  if (prayerInfo) {
    $("#prayerList").innerHTML = prayerInfo.list.map((p) =>
      '<div class="dash-item" style="display:flex;justify-content:space-between' +
      (prayerInfo.next && prayerInfo.next.key === p.key && !prayerInfo.next.tomorrow ? ";color:var(--orange)" : "") +
      '"><span>' + p.ar + "</span><span>" + OF.fmtTime(p.date) + "</span></div>").join("");
  }
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
async function setPreset(min) {
  pomodoro.mode = "focus"; pomodoro.durationMin = min;
  pomodoro.running = false; pomodoro.endsAt = null; pomodoro.remainingSec = min * 60;
  await OF.store.set({ pomodoro }); await sendBg({ type: "pomodoro-clear" }); render();
}
$("#preset10").addEventListener("click", () => setPreset(10));
$("#preset25").addEventListener("click", () => setPreset(25));
$("#preset50").addEventListener("click", () => setPreset(50));
$("#startPause").addEventListener("click", async () => {
  if (pomodoro.running) {
    pomodoro.remainingSec = remainingSec(); pomodoro.running = false; pomodoro.endsAt = null;
    await OF.store.set({ pomodoro }); await sendBg({ type: "pomodoro-clear" });
  } else {
    if (remainingSec() <= 0) pomodoro.remainingSec = pomodoro.durationMin * 60;
    pomodoro.running = true; pomodoro.startedAt = Date.now();
    pomodoro.endsAt = Date.now() + pomodoro.remainingSec * 1000;
    await OF.store.set({ pomodoro }); await sendBg({ type: "pomodoro-schedule" });
  }
  render();
});
$("#openOptions").addEventListener("click", () => {
  if (OF.hasChrome && chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
});
$("#openAzkar").addEventListener("click", async () => {
  try {
    if (OF.hasChrome && chrome.sidePanel && chrome.windows) {
      const win = await chrome.windows.getCurrent();
      await chrome.sidePanel.open({ windowId: win.id });
    }
  } catch (e) { /* popup still works */ }
});

(async function init() {
  settings = await OF.getSettings();
  // Optional new-tab dashboard: when off, hand the tab back to a plain search page.
  if (settings.newTabDashboard === false && !new URLSearchParams(location.search).get("blocked")) {
    location.replace("https://www.google.com/");
    return;
  }
  const data = await OF.store.get(["tasks", "focusTaskId", "pomodoro"]);
  tasks = data.tasks || []; focusTaskId = data.focusTaskId || null;
  pomodoro = data.pomodoro || { mode: "focus", durationMin: settings.focusMin, running: false,
    remainingSec: settings.focusMin * 60, sessions: 0, dateKey: OF.dateKey() };
  captures = await OF.getCaptures();
  const blocked = new URLSearchParams(location.search).get("blocked");
  if (blocked) {
    $("#blockedNote").innerHTML = '<div class="blocked-note">وقّفت ' + escapeHtml(blocked) +
      ' عشان أنت في جلسة تركيز. ارجع لمهمة واحدة بس، والموقع هيستناك بعد الراحة.</div>';
  }
  render();
  try { prayerInfo = await OF.getPrayerInfo(settings, false); } catch (e) { /* offline */ }
  render();
  if (location.hash === "#capture") $("#captureCard").scrollIntoView({ behavior: "smooth" });
  setInterval(async () => {
    const fresh = await OF.store.get(["pomodoro", "tasks", "focusTaskId"]);
    if (fresh.pomodoro) pomodoro = fresh.pomodoro;
    tasks = fresh.tasks || tasks; focusTaskId = fresh.focusTaskId || focusTaskId;
    captures = await OF.getCaptures();
    render();
  }, 5000);
  setInterval(render, 1000);
})();

/* ---------- weekly stats ---------- */
(async function renderWeekly() {
  const el = document.querySelector("#weeklyStats");
  if (!el || !OF.weeklyStats) return;
  const s = await OF.weeklyStats();
  const captures = await OF.getCaptures();
  const waiting = OF.unreviewed(captures).length;
  const maxFocus = Math.max(1, ...s.days.map((d) => d.focus));
  const bars = s.days.map((d) =>
    '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:1">' +
    '<div style="font-size:12px;opacity:.75">' + d.focus + '</div>' +
    '<div style="width:22px;border-radius:6px;background:#0f766e;height:' + Math.max(4, Math.round(d.focus / maxFocus * 56)) + 'px"></div>' +
    '<div style="font-size:11px;opacity:.7">' + d.label.slice(0, 4) + '</div></div>').join("");
  el.innerHTML =
    '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:15px;margin-bottom:10px">' +
    '<span>🎯 جلسات تركيز: <b>' + s.focus + '</b></span>' +
    '<span>🕌 صلوات: <b>' + s.prayers + ' / 35</b></span>' +
    '<span>📌 راجعت: <b>' + s.reviewed + '</b> • مستني: <b>' + waiting + '</b></span>' +
    '<span>⚡ نوتات: <b>' + s.notes + '</b></span></div>' +
    '<div style="display:flex;gap:6px;align-items:flex-end">' + bars + '</div>';
})();
