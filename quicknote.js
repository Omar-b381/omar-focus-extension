const ta = document.querySelector("#noteText");
const btn = document.querySelector("#saveNote");
const msg = document.querySelector("#msg");
ta.focus();
async function save() {
  const text = ta.value.trim();
  if (!text) { msg.textContent = "اكتب حاجة الأول"; return; }
  btn.disabled = true; msg.textContent = "بحفظ في Soulations…";
  try {
    const res = await chrome.runtime.sendMessage({ type: "quick-note-save", text });
    if (res && res.ok) { msg.textContent = res.message || "اتحفظت ✓";
      setTimeout(() => window.close(), res.local || res.partial ? 2600 : 700); }
    else { msg.textContent = (res && res.error) || "حصلت مشكلة"; btn.disabled = false; }
  } catch (e) { msg.textContent = "حصلت مشكلة"; btn.disabled = false; }
}
btn.addEventListener("click", save);
ta.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") save();
  if (e.key === "Escape") window.close();
});
