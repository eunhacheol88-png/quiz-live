// quiz-live 캐릭터: 얼굴형, 피부색, 머리, 머리색, 눈, 코, 입, 꾸미기, 배경
window.QLAvatar = (function () {
  const SKIN = ['#ffe3cc', '#f6cba3', '#e3a979', '#c4865a', '#8c5a3c', '#ffd1dc'];
  const HAIRC = ['#2b1d14', '#5b3a22', '#a5672e', '#e8b84a', '#e0564f', '#7b6cff', '#3fb6a8', '#f2f2f2'];
  const BG = ['#ffd6e0', '#d3eaff', '#d9f2d0', '#fff0bf', '#e6d9ff', '#ffe0c7', '#1f1f24'];
  const INK = '#2b1d14';

  const FACES = [
    { label: '동글', shape: c => `<circle cx="50" cy="56" r="29" fill="${c}"/>`, ear: [21, 79] },
    { label: '갸름', shape: c => `<ellipse cx="50" cy="56" rx="25" ry="31" fill="${c}"/>`, ear: [25, 75] },
    { label: '네모', shape: c => `<rect x="22" y="27" width="56" height="58" rx="17" fill="${c}"/>`, ear: [22, 78] },
    { label: '달걀', shape: c => `<path d="M50 25 C70 25 79 42 78 60 C77 78 64 87 50 87 C36 87 23 78 22 60 C21 42 30 25 50 25Z" fill="${c}"/>`, ear: [22, 78] },
    { label: '하트', shape: c => `<path d="M50 87 C34 80 22 68 22 52 C22 36 33 27 50 33 C67 27 78 36 78 52 C78 68 66 80 50 87Z" fill="${c}"/>`, ear: [22, 78] }
  ];
  // 머리: back = 얼굴 뒤, front = 얼굴 위
  const HAIRS = [
    { label: '없음', back: () => '', front: () => '' },
    { label: '짧은', back: () => '', front: c => `<path d="M21 52 C19 30 33 20 50 20 C67 20 81 30 79 52 C74 40 66 33 50 33 C38 33 27 39 21 52Z" fill="${c}"/>` },
    { label: '삐죽', back: () => '', front: c => `<path d="M20 50 L24 30 L31 36 L35 18 L43 30 L50 14 L57 30 L65 18 L69 36 L76 30 L80 50 C72 38 62 33 50 33 C38 33 28 38 20 50Z" fill="${c}"/>` },
    { label: '단발', back: c => `<path d="M18 52 C18 26 32 18 50 18 C68 18 82 26 82 52 L82 76 C82 80 78 82 74 80 L74 56 L26 56 L26 80 C22 82 18 80 18 76Z" fill="${c}"/>`,
      front: c => `<path d="M22 50 C24 32 36 24 50 24 C64 24 76 32 78 50 C70 42 62 38 56 38 L54 44 L48 38 C38 38 30 42 22 50Z" fill="${c}"/>` },
    { label: '긴머리', back: c => `<path d="M17 52 C16 26 32 17 50 17 C68 17 84 26 83 52 L86 96 L62 96 L70 60 L30 60 L38 96 L14 96Z" fill="${c}"/>`,
      front: c => `<path d="M22 52 C22 32 35 23 50 23 C65 23 78 32 78 52 C70 40 60 35 50 35 C40 35 30 40 22 52Z" fill="${c}"/>` },
    { label: '곱슬', back: () => '', front: c => [[28, 34, 10], [40, 25, 11], [55, 23, 11], [69, 30, 10], [77, 43, 8], [22, 45, 8], [48, 33, 9], [62, 36, 8], [35, 37, 8]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join('') },
    { label: '똥머리', back: c => `<circle cx="50" cy="14" r="11" fill="${c}"/>`, front: c => `<path d="M21 52 C19 30 33 21 50 21 C67 21 81 30 79 52 C72 40 62 34 50 34 C38 34 28 40 21 52Z" fill="${c}"/>` },
    { label: '양갈래', back: c => `<circle cx="17" cy="50" r="10" fill="${c}"/><circle cx="83" cy="50" r="10" fill="${c}"/>`, front: c => `<path d="M21 52 C19 30 33 21 50 21 C67 21 81 30 79 52 C72 40 62 34 50 34 C38 34 28 40 21 52Z" fill="${c}"/>` }
  ];
  const EYES = [
    { label: '콩', svg: () => `<circle cx="40" cy="55" r="3.4" fill="${INK}"/><circle cx="60" cy="55" r="3.4" fill="${INK}"/>` },
    { label: '반짝', svg: () => `<circle cx="40" cy="55" r="5.5" fill="${INK}"/><circle cx="60" cy="55" r="5.5" fill="${INK}"/><circle cx="42" cy="53" r="1.8" fill="#fff"/><circle cx="62" cy="53" r="1.8" fill="#fff"/>` },
    { label: '웃는', svg: () => `<path d="M35 56 Q40 50 45 56 M55 56 Q60 50 65 56" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
    { label: '윙크', svg: () => `<circle cx="40" cy="55" r="3.6" fill="${INK}"/><path d="M55 55 L65 55" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>` },
    { label: '졸린', svg: () => `<path d="M35 56 Q40 59 45 56 M55 56 Q60 59 65 56" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
    { label: '별', svg: () => [40, 60].map(x => `<path d="M${x} 49.5 L${x + 1.8} 53.3 L${x + 5.8} 53.8 L${x + 2.8} 56.5 L${x + 3.6} 60.5 L${x} 58.5 L${x - 3.6} 60.5 L${x - 2.8} 56.5 L${x - 5.8} 53.8 L${x - 1.8} 53.3Z" fill="#ffb400" stroke="${INK}" stroke-width="1"/>`).join('') },
    { label: '놀란', svg: () => `<circle cx="40" cy="55" r="5" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="60" cy="55" r="5" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="40" cy="55" r="2" fill="${INK}"/><circle cx="60" cy="55" r="2" fill="${INK}"/>` }
  ];
  const NOSES = [
    { label: '없음', svg: () => '' },
    { label: '점', svg: () => `<ellipse cx="50" cy="63" rx="2.4" ry="1.8" fill="rgba(0,0,0,.25)"/>` },
    { label: '곡선', svg: () => `<path d="M47.5 61 Q50 65.5 52.5 61" stroke="rgba(0,0,0,.35)" stroke-width="2" fill="none" stroke-linecap="round"/>` },
    { label: '세모', svg: () => `<path d="M50 59 L46.5 65 L53.5 65Z" fill="rgba(0,0,0,.18)"/>` },
    { label: '빨간코', svg: () => `<circle cx="50" cy="63" r="4" fill="#ff5a5a"/><circle cx="48.6" cy="61.8" r="1.2" fill="#fff"/>` }
  ];
  const MOUTHS = [
    { label: '미소', svg: () => `<path d="M42 70 Q50 77 58 70" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>` },
    { label: '활짝', svg: () => `<path d="M40 68 Q50 68 60 68 Q59 80 50 80 Q41 80 40 68Z" fill="#7a2e2e"/><path d="M44 76 Q50 72 56 76 Q53 80 50 80 Q47 80 44 76Z" fill="#ff8a8a"/>` },
    { label: '오', svg: () => `<ellipse cx="50" cy="72" rx="4" ry="5" fill="#7a2e2e"/>` },
    { label: '메롱', svg: () => `<path d="M42 70 Q50 76 58 70" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M47 73 L53 73 L53 77 Q50 81 47 77Z" fill="#ff7a8a"/>` },
    { label: '일자', svg: () => `<path d="M44 72 L56 72" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>` },
    { label: '고양이', svg: () => `<path d="M42 70 Q46 75 50 70 Q54 75 58 70" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>` }
  ];
  const ACCS = [
    { label: '없음', svg: () => '' },
    { label: '볼터치', svg: () => `<ellipse cx="33" cy="65" rx="5" ry="3" fill="#ff8fa3" opacity=".6"/><ellipse cx="67" cy="65" rx="5" ry="3" fill="#ff8fa3" opacity=".6"/>` },
    { label: '안경', svg: () => `<circle cx="40" cy="55" r="8" fill="rgba(255,255,255,.25)" stroke="${INK}" stroke-width="2.2"/><circle cx="60" cy="55" r="8" fill="rgba(255,255,255,.25)" stroke="${INK}" stroke-width="2.2"/><path d="M48 55 L52 55" stroke="${INK}" stroke-width="2.2"/>` },
    { label: '선글라스', svg: () => `<path d="M30 50 L48 50 L46 60 Q39 63 32 59Z M52 50 L70 50 L68 59 Q61 63 54 60Z" fill="#1d1d1f"/><path d="M48 52 L52 52" stroke="#1d1d1f" stroke-width="2.2"/>` },
    { label: '왕관', svg: () => `<path d="M33 24 L37 10 L44 19 L50 6 L56 19 L63 10 L67 24Z" fill="#ffc83d" stroke="#d89b00" stroke-width="1.2"/><circle cx="50" cy="15" r="2" fill="#ff5a5a"/>` },
    { label: '리본', svg: () => `<path d="M64 22 L76 14 L76 30Z M64 22 L52 14 L52 30Z" fill="#ff5c8a"/><circle cx="64" cy="22" r="3.5" fill="#e03e6c"/>` }
  ];
  const PARTS = { f: FACES, h: HAIRS, e: EYES, n: NOSES, m: MOUTHS, a: ACCS };
  const COLORS = { s: SKIN, hc: HAIRC, bg: BG };

  const r = n => Math.floor(Math.random() * n);
  function random() {
    return { f: r(FACES.length), s: r(4), h: 1 + r(HAIRS.length - 1), hc: r(6), e: r(EYES.length), n: r(NOSES.length - 1), m: r(MOUTHS.length), a: r(3) ? 0 : 1 + r(ACCS.length - 1), bg: r(BG.length - 1) };
  }
  function norm(av) {
    av = Object.assign({ f: 0, s: 0, h: 1, hc: 0, e: 0, n: 1, m: 0, a: 0, bg: 0 }, av || {});
    for (const k in PARTS) av[k] = Math.max(0, Math.min(PARTS[k].length - 1, av[k] | 0));
    for (const k in COLORS) av[k] = Math.max(0, Math.min(COLORS[k].length - 1, av[k] | 0));
    return av;
  }
  function svg(av, size) {
    av = norm(av);
    const face = FACES[av.f], skin = SKIN[av.s], hc = HAIRC[av.hc], hair = HAIRS[av.h];
    const [ex1, ex2] = face.ear;
    return `<svg viewBox="0 0 100 100" width="${size || 48}" height="${size || 48}" xmlns="http://www.w3.org/2000/svg" style="display:block;border-radius:50%;background:${BG[av.bg]}">
      ${hair.back(hc)}
      <circle cx="${ex1}" cy="58" r="6" fill="${skin}"/><circle cx="${ex2}" cy="58" r="6" fill="${skin}"/>
      ${face.shape(skin)}
      ${hair.front(hc)}${EYES[av.e].svg()}${NOSES[av.n].svg()}${MOUTHS[av.m].svg()}${ACCS[av.a].svg()}
    </svg>`;
  }
  return { random, norm, svg, PARTS, COLORS };
})();
