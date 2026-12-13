'use strict';
/* Lantern of the Sunken Vault — fully synthesized WebAudio, no audio files. */
window.VaultAudio = (() => {
  let ctx = null, master = null, muted = false;
  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    return true;
  }
  function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
    if (muted || !ensure()) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(dur, vol = 0.15, freq = 800, delay = 0) {
    if (muted || !ensure()) return;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, (ctx.sampleRate * dur) | 0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0);
  }
  return {
    unlock() { ensure(); },
    toggleMute() { muted = !muted; return muted; },
    get muted() { return muted; },
    step() { noise(0.05, 0.045, 500); },
    dash() { noise(0.22, 0.12, 1800); tone(320, 0.2, 'sine', 0.05, 640); },
    gem() { tone(1318, 0.16, 'sine', 0.16); tone(1975, 0.24, 'sine', 0.12, null, 0.07); },
    key() { tone(880, 0.14, 'triangle', 0.2); tone(1174, 0.2, 'triangle', 0.2, null, 0.1); tone(1568, 0.34, 'triangle', 0.18, null, 0.2); },
    locked() { tone(196, 0.18, 'square', 0.08); tone(185, 0.24, 'square', 0.08, null, 0.14); },
    hurt() { tone(392, 0.35, 'sawtooth', 0.16, 98); noise(0.3, 0.16, 900); },
    wraith() { tone(740, 0.5, 'sine', 0.05, 1180); },
    portal() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.5, 'triangle', 0.16, null, i * 0.11)); noise(0.7, 0.05, 2400); },
    level() { [659, 784, 988, 1318].forEach((f, i) => tone(f, 0.45, 'triangle', 0.17, null, i * 0.1)); },
    victory() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => tone(f, 0.6, 'triangle', 0.18, null, i * 0.16)); },
    gameover() { [392, 370, 349, 262].forEach((f, i) => tone(f, 0.55, 'triangle', 0.16, null, i * 0.22)); },
    click() { tone(1046, 0.07, 'triangle', 0.1); },
  };
})();
