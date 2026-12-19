// Omar Focus — offscreen audio player (adhan + chime)
"use strict";
let currentAudio = null;
let audioCtx = null;

function stopAll() {
  if (currentAudio) { currentAudio.pause(); currentAudio.src = ""; currentAudio = null; }
  if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
}
function chime(volume) {
  stopAll();
  audioCtx = new AudioContext();
  const notes = [523.25, 659.25, 783.99];
  notes.forEach((freq, i) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine"; osc.frequency.value = freq;
    const t = audioCtx.currentTime + i * 0.35;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.25 * (volume || 0.9), t + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t); osc.stop(t + 1);
  });
}
chrome.runtime.onMessage.addListener((message) => {
  if (!message) return;
  if (message.type === "offscreen-stop") { stopAll(); return; }
  if (message.type !== "offscreen-play") return;
  if ((message.kind === "adhan" || message.kind === "voice") && message.url) {
    stopAll();
    currentAudio = new Audio(message.url);
    currentAudio.volume = Math.min(1, Math.max(0, message.volume == null ? 0.9 : message.volume));
    currentAudio.play().catch(() => chime(message.volume));
  } else {
    chime(message.volume);
  }
});
