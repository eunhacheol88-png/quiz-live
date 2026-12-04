// quiz-live 효과음: 브라우저에서 직접 합성 (음원 파일 없음)
window.QLSound = (function () {
  let ctx = null, master = null, comp = null;
  let on = localStorage.getItem('ql_sound') !== 'off';
  let vol = parseFloat(localStorage.getItem('ql_vol') || '0.8');
  let loop = null; // 긴장 음악 상태

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      ctx = new AC();
      comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      master = ctx.createGain(); master.gain.value = on ? vol : 0;
      master.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function unlock() { ensure(); }
  ['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));

  function setOn(v) { on = v; localStorage.setItem('ql_sound', v ? 'on' : 'off'); if (master) master.gain.setTargetAtTime(v ? vol : 0, ctx.currentTime, 0.05); if (!v) stopTension(); }
  function setVol(v) { vol = v; localStorage.setItem('ql_vol', String(v)); if (master && on) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); }

  // ---------- 기본 음 ----------
  function tone(t, freq, dur, type, gain, opts) {
    opts = opts || {};
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(opts.slide, t + dur);
    if (opts.detune) o.detune.value = opts.detune;
    const a = opts.attack || 0.005;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (opts.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.lp; o.connect(f); node = f; }
    node.connect(g); g.connect(opts.dest || master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  let noiseBuf = null;
  function noise(t, dur, gain, hp, lp) {
    if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let n = s;
    if (hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; n.connect(f); n = f; }
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; n.connect(f); n = f; }
    n.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.02);
  }
  const kick = (t, g) => tone(t, 120, 0.28, 'sine', g || 0.9, { slide: 40 });
  const hat = (t, g) => noise(t, 0.05, g || 0.12, 7000);
  const snare = (t, g) => { noise(t, 0.16, g || 0.35, 1500); tone(t, 190, 0.1, 'triangle', 0.2); };
  const N = m => 440 * Math.pow(2, (m - 69) / 12);

  // ---------- 긴장 음악 (문제 진행 중) ----------
  // 단조 베이스 + 16분 아르페지오 + 하이햇. 남은 시간이 줄수록 빨라짐.
  const ARP = [57, 60, 63, 64, 57, 60, 63, 66]; // A C D# E (긴장감 있는 반음)
  function startTension(endAt) {
    if (!ensure() || !on) return;
    stopTension();
    const drone = ctx.createGain(); drone.gain.value = 0.0001; drone.connect(master);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.connect(drone);
    const oscs = [N(33), N(33) * 1.005, N(40)].map((fr, i) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(f); o.start(); return o; });
    drone.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 1.2);
    loop = { next: ctx.currentTime + 0.05, step: 0, endAt, drone, oscs, filter: f, lastSec: null, timer: null };
    loop.timer = setInterval(schedule, 25);
  }
  function schedule() {
    if (!loop) return;
    const remain = loop.endAt ? (loop.endAt - Date.now()) / 1000 : null;
    const bpm = remain == null ? 118 : remain < 5 ? 168 : remain < 10 ? 140 : 124;
    const sixteenth = 60 / bpm / 4;
    while (loop.next < ctx.currentTime + 0.12) {
      const t = loop.next, s = loop.step % 16;
      if (s % 4 === 0) kick(t, s === 0 ? 0.8 : 0.55);
      if (s % 2 === 0) hat(t, s % 4 === 2 ? 0.14 : 0.07);
      if (s === 4 || s === 12) noise(t, 0.08, 0.08, 3000);
      const lift = remain != null && remain < 5 ? 12 : 0;
      tone(t, N(ARP[loop.step % 8] + lift), sixteenth * 0.9, 'square', 0.045, { lp: 2400 });
      if (s === 0) tone(t, N(33), sixteenth * 7, 'triangle', 0.25);
      loop.next += sixteenth; loop.step++;
    }
    if (remain != null) {
      const sec = Math.ceil(remain);
      if (sec !== loop.lastSec && sec <= 5 && sec >= 1) { tone(ctx.currentTime, sec === 1 ? 1320 : 990, 0.12, 'square', 0.18, { lp: 4000 }); }
      loop.lastSec = sec;
      loop.filter.frequency.value = 420 + Math.max(0, 10 - Math.max(remain, 0)) * 180;
    }
  }
  function stopTension() {
    if (!loop) return;
    clearInterval(loop.timer);
    const l = loop; loop = null;
    try { l.drone.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08); setTimeout(() => l.oscs.forEach(o => { try { o.stop(); } catch (e) {} }), 500); } catch (e) {}
  }

  // ---------- 단발 효과음 ----------
  function play(fn) { if (!on || !ensure()) return; fn(ctx.currentTime + 0.02); }
  const sfx = {
    join: () => play(t => { tone(t, N(84), 0.12, 'sine', 0.18); tone(t + 0.07, N(91), 0.16, 'sine', 0.15); }),
    answer: () => play(t => tone(t, N(96), 0.06, 'sine', 0.06)),
    start: () => play(t => { kick(t, 1); noise(t, 0.5, 0.2, 4000); [57, 64, 69].forEach((m, i) => tone(t + i * 0.09, N(m), 0.25, 'sawtooth', 0.12, { lp: 2500 })); }),
    timeup: () => play(t => { kick(t, 1); noise(t, 0.9, 0.3, 300, 3000); [45, 51, 57].forEach(m => tone(t, N(m), 0.9, 'sawtooth', 0.12, { lp: 1200 })); }),
    reveal: () => play(t => { kick(t, 0.9); noise(t, 0.6, 0.18, 5000);
      [69, 73, 76, 81].forEach((m, i) => tone(t + i * 0.06, N(m), 0.7, 'triangle', 0.16)); tone(t, N(45), 0.8, 'sawtooth', 0.15, { lp: 900 }); }),
    survey: () => play(t => [72, 76, 79].forEach((m, i) => tone(t + i * 0.08, N(m), 0.4, 'sine', 0.14))),
    drumroll: (len) => play(t => {
      len = len || 1.8; let x = 0, gap = 0.09;
      while (x < len) { snare(t + x, 0.12 + (x / len) * 0.25); x += gap; gap = Math.max(0.035, gap * 0.93); }
      kick(t + len, 1); noise(t + len, 1.4, 0.35, 5000); [60, 64, 67, 72].forEach(m => tone(t + len, N(m), 1.2, 'sawtooth', 0.09, { lp: 3000 }));
    }),
    fanfare: () => play(t => {
      const seq = [[60, 0], [64, 0.14], [67, 0.28], [72, 0.42], [67, 0.62], [72, 0.76]];
      seq.forEach(([m, d]) => { tone(t + d, N(m), 0.3, 'sawtooth', 0.12, { lp: 3200 }); tone(t + d, N(m + 12), 0.3, 'square', 0.04, { lp: 4000 }); });
      [60, 64, 67, 72, 76].forEach(m => tone(t + 0.95, N(m), 1.8, 'sawtooth', 0.08, { lp: 2800, attack: 0.05 }));
      kick(t + 0.95, 1); noise(t + 0.95, 1.8, 0.3, 6000);
    }),
    shout: () => play(t => { kick(t, 1); snare(t + 0.12, 0.4); kick(t + 0.24, 0.9); tone(t + 0.24, 300, 0.5, 'sawtooth', 0.12, { slide: 900, lp: 3000 }); }),
    whoosh: () => play(t => noise(t, 0.35, 0.12, 2000, 9000))
  };

  return Object.assign({ unlock, setOn, setVol, isOn: () => on, vol: () => vol, startTension, stopTension }, sfx);
})();
