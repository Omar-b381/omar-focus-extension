const titleEl = document.querySelector("#fTitle");
const textEl = document.querySelector("#fText");
const previewEl = document.querySelector("#preview");
const urlEl = document.querySelector("#fUrl");
const btn = document.querySelector("#fSave");
const msg = document.querySelector("#msg");
let sourceUrl = "";
function renderPreview() {
  const today = OF.dateKey(); // local date, not UTC (preview must match save)
  previewEl.textContent =
    "العنوان: " + (titleEl.value.trim() || "—") + "\n" +
    "المصدر: " + (urlEl.value.trim() || "—") + "\n" +
    "تاريخ الحفظ: " + today + "\n" +
    "التاج: clippings\n\n" +
    (textEl.value.trim() || "(من غير نص)");
}
(async () => {
  const { pendingCapture } = await OF.store.get(["pendingCapture"]);
  if (pendingCapture) {
    titleEl.value = pendingCapture.title || "";
    textEl.value = pendingCapture.text || "";
    sourceUrl = pendingCapture.url || "";
    urlEl.value = sourceUrl;
  }
  renderPreview();
  (textEl.value ? titleEl : textEl).focus();
})();
titleEl.addEventListener("input", renderPreview);
urlEl.addEventListener("input", renderPreview);
textEl.addEventListener("input", renderPreview);
async function save() {
  const title = titleEl.value.trim();
  const text = textEl.value.trim() || title;
  if (!title && !text) { msg.textContent = "اكتب عنوان أو نص الأول"; return; }
  btn.disabled = true; msg.textContent = "بحفظ في Soulations…";
  try {
    const res = await chrome.runtime.sendMessage(
      { type: "quick-note-save", text, title, url: urlEl.value.trim() });
    if (res && res.ok) { msg.textContent = res.message || "اتحفظت ✓";
      setTimeout(() => window.close(), 900); }
    else { msg.textContent = (res && res.error) || "حصلت مشكلة"; btn.disabled = false; }
  } catch (e) { msg.textContent = "حصلت مشكلة"; btn.disabled = false; }
}
btn.addEventListener("click", save);
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") save();
  if (e.key === "Escape") window.close();
});
