// quiz-live 효과음과 배경 음악: 브라우저에서 직접 합성 (음원 파일 없음, 저작권 걱정 없음)
window.QLSound = (function () {
  let ctx = null, master = null, musicBus = null;
  let on = localStorage.getItem('ql_sound') !== 'off';
  let vol = parseFloat(localStorage.getItem('ql_vol') || '0.8');
  let trackName = localStorage.getItem('ql_track') || 'pop';
  let loop = null;

  const TRACKS = {
    pop: { label: '두근두근 팝', bpm: 112 },
    show: { label: '신나는 게임쇼', bpm: 124 },
    chip: { label: '8비트 오락실', bpm: 120 },
    calm: { label: '잔잔한 카페', bpm: 92 },
    none: { label: '음악 없음', bpm: 0 }
  };
  if (!TRACKS[trackName]) trackName = 'pop';

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3;
      master = ctx.createGain(); master.gain.value = on ? vol : 0;
      musicBus = ctx.createGain(); musicBus.gain.value = 0.55; musicBus.connect(master);
      master.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  ['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, () => ensure(), { passive: true }));

  function setOn(v) { on = v; localStorage.setItem('ql_sound', v ? 'on' : 'off'); if (master) master.gain.setTargetAtTime(v ? vol : 0, ctx.currentTime, 0.05); if (!v) stopMusic(); }
  function setVol(v) { vol = v; localStorage.setItem('ql_vol', String(v)); if (master && on) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); }
  function setTrack(n) { if (!TRACKS[n]) return; trackName = n; localStorage.setItem('ql_track', n); if (loop) { const e = loop.endAt; stopMusic(); startMusic(e); } }

  // ---------- 기본 음 ----------
  function tone(t, freq, dur, type, gain, opts) {
    opts = opts || {};
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(opts.slide, t + dur);
    const a = opts.attack || 0.005;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (opts.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.lp; o.connect(f); node = f; }
    node.connect(g); g.connect(opts.dest || master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  let noiseBuf = null;
  function noise(t, dur, gain, hp, lp, dest) {
    if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let n = s;
    if (hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; n.connect(f); n = f; }
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; n.connect(f); n = f; }
    n.connect(g); g.connect(dest || master); s.start(t); s.stop(t + dur + 0.02);
  }
  const N = m => 440 * Math.pow(2, (m - 69) / 12);
  const M = () => musicBus;
  const kick = (t, g, d) => tone(t, 110, 0.22, 'sine', g || 0.7, { slide: 45, dest: d });
  const hat = (t, g, d) => noise(t, 0.04, g || 0.08, 8000, 0, d);
  const clap = (t, g, d) => { noise(t, 0.12, g || 0.22, 1200, 6000, d); noise(t + 0.012, 0.1, (g || 0.22) * 0.7, 1200, 6000, d); };
  const snare = (t, g) => { noise(t, 0.14, g || 0.3, 1500); tone(t, 200, 0.08, 'triangle', 0.15); };

  // 장조 코드 진행 (C - G - Am - F), 밝고 경쾌하게
  const CHORDS = [[60, 64, 67], [59, 62, 67], [57, 60, 64], [57, 60, 65]];
  const ROOTS = [36, 43, 45, 41];
  const MELODY = [72, 74, 76, 79, 76, 74, 72, 67, 69, 72, 74, 72, 77, 76, 74, 72];

  const PLAY = {
    pop(t, s, bar, st) { // 심장 박동 같은 '두-근' 킥 + 통통 튀는 아르페지오
      const d = M(), ch = CHORDS[bar % 4];
      if (s === 0 || s === 3 || s === 8 || s === 11) kick(t, s % 8 === 0 ? 0.6 : 0.4, d);
      if (s === 4 || s === 12) clap(t, 0.14, d);
      if (s % 2 === 1) hat(t, 0.05, d);
      tone(t, N(ch[s % 3] + 12), st * 0.8, 'triangle', 0.09, { dest: d });
      if (s === 0 || s === 10) tone(t, N(ROOTS[bar % 4]), st * 5, 'sine', 0.32, { dest: d });
    },
    show(t, s, bar, st) { // 쿵쿵쿵쿵 + 박수 + 엇박 코드
      const d = M(), ch = CHORDS[bar % 4];
      if (s % 4 === 0) kick(t, 0.6, d);
      if (s === 4 || s === 12) clap(t, 0.2, d);
      if (s % 4 === 2) { hat(t, 0.1, d); ch.forEach(m => tone(t, N(m + 12), st * 1.6, 'sawtooth', 0.025, { lp: 2600, dest: d })); }
      if (s % 2 === 0) tone(t, N(ROOTS[bar % 4] + (s % 4 === 2 ? 12 : 0)), st * 1.7, 'square', 0.07, { lp: 700, dest: d });
    },
    chip(t, s, bar, st) { // 8비트 게임 멜로디
      const d = M(), ch = CHORDS[bar % 4];
      if (s % 2 === 0) tone(t, N(MELODY[(bar % 2) * 8 + s / 2] ), st * 1.6, 'square', 0.05, { lp: 3500, dest: d });
      if (s % 4 === 0) tone(t, N(ROOTS[bar % 4] + 12), st * 3, 'triangle', 0.22, { dest: d });
      if (s % 4 === 2) tone(t, N(ch[0] - 12), st * 1.5, 'triangle', 0.12, { dest: d });
      if (s % 4 === 2) noise(t, 0.03, 0.06, 6000, 0, d);
      if (s === 4 || s === 12) noise(t, 0.08, 0.12, 2000, 0, d);
    },
    calm(t, s, bar, st) { // 부드러운 건반, 가벼운 셰이커
      const d = M(), ch = CHORDS[bar % 4];
      if (s === 0 || s === 6 || s === 10) ch.forEach((m, i) => tone(t + i * 0.015, N(m), st * 6, 'sine', 0.07, { attack: 0.02, dest: d }));
      if (s === 0 || s === 8) tone(t, N(ROOTS[bar % 4]), st * 7, 'triangle', 0.18, { dest: d });
      if (s % 2 === 1) noise(t, 0.05, 0.025, 6000, 0, d);
      if (s === 14) tone(t, N(MELODY[bar % 16] ), st * 2, 'sine', 0.05, { dest: d });
    }
  };

  // ---------- 배경 음악 (문제 진행 중) ----------
  function startMusic(endAt) {
    if (!ensure() || !on) return;
    stopMusic();
    loop = { next: ctx.currentTime + 0.06, step: 0, endAt, lastSec: null, timer: null };
    loop.timer = setInterval(schedule, 25);
  }
  function setEnd(endAt) { if (loop) { loop.endAt = endAt; loop.lastSec = null; } }
  function schedule() {
    if (!loop) return;
    const tr = TRACKS[trackName];
    const remain = loop.endAt ? (loop.endAt - Date.now()) / 1000 : null;
    if (tr.bpm) {
      const bpm = tr.bpm + (remain != null && remain < 5 ? 4 : 0); // 마지막 5초만 아주 살짝
      const st = 60 / bpm / 4;
      while (loop.next < ctx.currentTime + 0.12) {
        const s = loop.step % 16, bar = Math.floor(loop.step / 16);
        PLAY[trackName](loop.next, s, bar, st);
        loop.next += st; loop.step++;
      }
    }
    if (remain != null) {
      const sec = Math.ceil(remain);
      if (sec !== loop.lastSec && sec <= 5 && sec >= 1) tone(ctx.currentTime, sec === 1 ? 1568 : 1175, 0.09, 'triangle', 0.12);
      loop.lastSec = sec;
    }
  }
  function stopMusic() { if (!loop) return; clearInterval(loop.timer); loop = null; }

  // ---------- 단발 효과음 (모두 장조, 밝게) ----------
  function play(fn) { if (!on || !ensure()) return; fn(ctx.currentTime + 0.02); }
  const bell = (t, m, g, dur) => { tone(t, N(m), dur || 0.6, 'sine', g); tone(t, N(m + 12), (dur || 0.6) * 0.6, 'sine', g * 0.35); };
  const sfx = {
    join: () => play(t => { bell(t, 84, 0.12, 0.25); bell(t + 0.07, 88, 0.1, 0.3); }),
    pop: () => play(t => tone(t, 660, 0.12, 'sine', 0.12, { slide: 1100 })),
    answer: () => play(t => tone(t, N(91), 0.06, 'sine', 0.05)),
    start: () => play(t => { [72, 76, 79, 84].forEach((m, i) => bell(t + i * 0.07, m, 0.12, 0.35)); noise(t, 0.3, 0.06, 5000); }),
    timeup: () => play(t => { [79, 76, 72].forEach((m, i) => bell(t + i * 0.11, m, 0.14, 0.4)); }),
    reveal: () => play(t => { kick(t, 0.6); [72, 76, 79, 84, 88].forEach((m, i) => bell(t + i * 0.06, m, 0.12, 0.8)); }),
    survey: () => play(t => [72, 76, 79].forEach((m, i) => bell(t + i * 0.08, m, 0.1, 0.4))),
    drumroll: (len) => play(t => {
      len = len || 1.6; let x = 0, gap = 0.08;
      while (x < len) { snare(t + x, 0.1 + (x / len) * 0.18); x += gap; gap = Math.max(0.04, gap * 0.95); }
      kick(t + len, 0.9); noise(t + len, 1.0, 0.18, 6000); [60, 64, 67, 72].forEach(m => tone(t + len, N(m), 1.0, 'triangle', 0.1));
    }),
    fanfare: () => play(t => {
      [[60, 0], [64, 0.13], [67, 0.26], [72, 0.4], [67, 0.6], [72, 0.73]].forEach(([m, d]) => { tone(t + d, N(m), 0.28, 'square', 0.06, { lp: 3000 }); bell(t + d, m + 12, 0.06, 0.3); });
      [60, 64, 67, 72, 76].forEach(m => tone(t + 0.95, N(m), 1.6, 'triangle', 0.08, { attack: 0.03 }));
      kick(t + 0.95, 0.9); noise(t + 0.95, 1.4, 0.15, 7000);
    }),
    shout: () => play(t => { kick(t, 0.8); clap(t + 0.12, 0.25); kick(t + 0.24, 0.7); tone(t + 0.24, 400, 0.4, 'triangle', 0.12, { slide: 1200 }); }),
    whoosh: () => play(t => noise(t, 0.3, 0.08, 2500, 9000)),
    plus: () => play(t => { bell(t, 79, 0.12, 0.25); bell(t + 0.08, 84, 0.12, 0.3); }),
    minus: () => play(t => { bell(t, 79, 0.1, 0.25); bell(t + 0.08, 72, 0.1, 0.3); })
  };

  return Object.assign({ TRACKS, setOn, setVol, setTrack, track: () => trackName, isOn: () => on, vol: () => vol,
    startMusic, stopMusic, setEnd, startTension: startMusic, stopTension: stopMusic }, sfx);
})();
