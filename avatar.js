// quiz-live 캐릭터: 얼굴형, 피부색, 머리, 머리색, 눈, 코, 입, 변신(동물 귀 등), 꾸미기, 배경
window.QLAvatar = (function () {
  const SKIN = ['#ffe3cc', '#f6cba3', '#e3a979', '#c4865a', '#8c5a3c', '#ffd1dc', '#b8e986', '#9fd8ff', '#c9b6ff', '#d6d6d6', '#ffe066', '#ff9e7a'];
  const HAIRC = ['#2b1d14', '#5b3a22', '#a5672e', '#e8b84a', '#e0564f', '#7b6cff', '#3fb6a8', '#f2f2f2', '#ff7ac6', '#2f7bff', '#7ed957', '#ff9a1f', '#8a8a8a', '#111111'];
  const BG = ['#ffd6e0', '#d3eaff', '#d9f2d0', '#fff0bf', '#e6d9ff', '#ffe0c7', '#1f1f24', '#c8f7f0', '#ffc2c2', '#bfe3ff', '#f4f4f4', '#ffe9a8', '#2a3b8f', '#ff6b6b', '#4cc38a', '#b38cff'];
  const INK = '#2b1d14';
  const line = (d, w) => `<path d="${d}" stroke="${INK}" stroke-width="${w || 2.6}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;

  const FACES = [
    { label: '동글', shape: c => `<circle cx="50" cy="56" r="29" fill="${c}"/>`, ear: [21, 79] },
    { label: '갸름', shape: c => `<ellipse cx="50" cy="56" rx="25" ry="31" fill="${c}"/>`, ear: [25, 75] },
    { label: '네모', shape: c => `<rect x="22" y="27" width="56" height="58" rx="17" fill="${c}"/>`, ear: [22, 78] },
    { label: '달걀', shape: c => `<path d="M50 25 C70 25 79 42 78 60 C77 78 64 87 50 87 C36 87 23 78 22 60 C21 42 30 25 50 25Z" fill="${c}"/>`, ear: [22, 78] },
    { label: '하트', shape: c => `<path d="M50 87 C34 80 22 68 22 52 C22 36 33 27 50 33 C67 27 78 36 78 52 C78 68 66 80 50 87Z" fill="${c}"/>`, ear: [22, 78] },
    { label: '통통', shape: c => `<ellipse cx="50" cy="60" rx="32" ry="27" fill="${c}"/>`, ear: [18, 82] },
    { label: '세모', shape: c => `<path d="M50 26 C60 26 82 70 78 80 C74 88 26 88 22 80 C18 70 40 26 50 26Z" fill="${c}"/>`, ear: [26, 74] },
    { label: '말랑', shape: c => `<path d="M50 26 C66 24 80 34 79 52 C84 64 76 86 50 86 C24 86 16 64 21 52 C20 34 34 24 50 26Z" fill="${c}"/>`, ear: [20, 80] },
    { label: '별', shape: c => `<path d="M50 22 L59 40 L80 42 L66 57 L71 82 L50 72 L29 82 L34 57 L20 42 L41 40Z" fill="${c}" stroke="${c}" stroke-width="8" stroke-linejoin="round"/>`, ear: [0, 0], noEar: true },
    { label: '방울', shape: c => `<path d="M50 20 C62 34 80 46 80 62 C80 78 66 88 50 88 C34 88 20 78 20 62 C20 46 38 34 50 20Z" fill="${c}"/>`, ear: [0, 0], noEar: true }
  ];
  // 머리: back = 얼굴 뒤, front = 얼굴 위
  const capTop = c => `<path d="M21 52 C19 30 33 21 50 21 C67 21 81 30 79 52 C72 40 62 34 50 34 C38 34 28 40 21 52Z" fill="${c}"/>`;
  const HAIRS = [
    { label: '없음', back: () => '', front: () => '' },
    { label: '짧은', back: () => '', front: c => `<path d="M21 52 C19 30 33 20 50 20 C67 20 81 30 79 52 C74 40 66 33 50 33 C38 33 27 39 21 52Z" fill="${c}"/>` },
    { label: '삐죽', back: () => '', front: c => `<path d="M20 50 L24 30 L31 36 L35 18 L43 30 L50 14 L57 30 L65 18 L69 36 L76 30 L80 50 C72 38 62 33 50 33 C38 33 28 38 20 50Z" fill="${c}"/>` },
    { label: '단발', back: c => `<path d="M18 52 C18 26 32 18 50 18 C68 18 82 26 82 52 L82 76 C82 80 78 82 74 80 L74 56 L26 56 L26 80 C22 82 18 80 18 76Z" fill="${c}"/>`,
      front: c => `<path d="M22 50 C24 32 36 24 50 24 C64 24 76 32 78 50 C70 42 62 38 56 38 L54 44 L48 38 C38 38 30 42 22 50Z" fill="${c}"/>` },
    { label: '긴머리', back: c => `<path d="M17 52 C16 26 32 17 50 17 C68 17 84 26 83 52 L86 96 L62 96 L70 60 L30 60 L38 96 L14 96Z" fill="${c}"/>`,
      front: c => `<path d="M22 52 C22 32 35 23 50 23 C65 23 78 32 78 52 C70 40 60 35 50 35 C40 35 30 40 22 52Z" fill="${c}"/>` },
    { label: '곱슬', back: () => '', front: c => [[28, 34, 10], [40, 25, 11], [55, 23, 11], [69, 30, 10], [77, 43, 8], [22, 45, 8], [48, 33, 9], [62, 36, 8], [35, 37, 8]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join('') },
    { label: '똥머리', back: c => `<circle cx="50" cy="14" r="11" fill="${c}"/>`, front: capTop },
    { label: '양갈래', back: c => `<circle cx="17" cy="50" r="10" fill="${c}"/><circle cx="83" cy="50" r="10" fill="${c}"/>`, front: capTop },
    { label: '모히칸', back: () => '', front: c => `<path d="M42 40 L40 22 L46 26 L48 10 L52 10 L54 26 L60 22 L58 40Z" fill="${c}"/>` },
    { label: '포니테일', back: c => `<path d="M72 30 C92 34 94 62 84 78 C84 62 80 48 70 42Z" fill="${c}"/>`, front: capTop },
    { label: '앞머리', back: c => `<path d="M19 52 C18 28 33 19 50 19 C67 19 82 28 81 52 L81 70 L19 70Z" fill="${c}"/>`,
      front: c => `<path d="M22 50 C22 30 36 22 50 22 C64 22 78 30 78 50 L72 46 L66 50 L60 45 L54 50 L48 45 L42 50 L36 45 L30 50 L24 46Z" fill="${c}"/>` },
    { label: '가르마', back: () => '', front: c => `<path d="M21 54 C19 30 33 20 50 20 C67 20 81 30 79 54 C76 40 68 32 56 30 C46 34 32 40 21 54Z" fill="${c}"/>` },
    { label: '뽀글', back: c => [[22, 40], [30, 26], [44, 18], [58, 18], [72, 26], [80, 40], [84, 56], [16, 56]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13" fill="${c}"/>`).join(''), front: c => [[34, 30], [50, 26], [66, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="${c}"/>`).join('') },
    { label: '땋은머리', back: c => [0, 1, 2, 3].map(i => `<ellipse cx="22" cy="${62 + i * 9}" rx="6" ry="5.5" fill="${c}"/><ellipse cx="78" cy="${62 + i * 9}" rx="6" ry="5.5" fill="${c}"/>`).join(''), front: capTop },
    { label: '바가지', back: () => '', front: c => `<path d="M20 56 C18 28 34 19 50 19 C66 19 82 28 80 56 L80 50 C70 48 30 48 20 50Z" fill="${c}"/>` },
    { label: '왁스', back: () => '', front: c => `<path d="M21 50 C19 34 26 24 36 20 C44 12 66 12 74 22 C82 28 81 40 79 50 C72 38 62 32 46 32 C36 32 28 40 21 50Z" fill="${c}"/><path d="M40 16 C48 8 62 8 70 14" stroke="${c}" stroke-width="5" fill="none" stroke-linecap="round"/>` }
  ];
  const EYES = [
    { label: '콩', svg: () => `<circle cx="40" cy="55" r="3.4" fill="${INK}"/><circle cx="60" cy="55" r="3.4" fill="${INK}"/>` },
    { label: '반짝', svg: () => `<circle cx="40" cy="55" r="5.5" fill="${INK}"/><circle cx="60" cy="55" r="5.5" fill="${INK}"/><circle cx="42" cy="53" r="1.8" fill="#fff"/><circle cx="62" cy="53" r="1.8" fill="#fff"/>` },
    { label: '웃는', svg: () => line('M35 56 Q40 50 45 56 M55 56 Q60 50 65 56') },
    { label: '윙크', svg: () => `<circle cx="40" cy="55" r="3.6" fill="${INK}"/>` + line('M55 55 L65 55') },
    { label: '졸린', svg: () => line('M35 56 Q40 59 45 56 M55 56 Q60 59 65 56') },
    { label: '별', svg: () => [40, 60].map(x => `<path d="M${x} 49.5 L${x + 1.8} 53.3 L${x + 5.8} 53.8 L${x + 2.8} 56.5 L${x + 3.6} 60.5 L${x} 58.5 L${x - 3.6} 60.5 L${x - 2.8} 56.5 L${x - 5.8} 53.8 L${x - 1.8} 53.3Z" fill="#ffb400" stroke="${INK}" stroke-width="1"/>`).join('') },
    { label: '놀란', svg: () => `<circle cx="40" cy="55" r="5" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="60" cy="55" r="5" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="40" cy="55" r="2" fill="${INK}"/><circle cx="60" cy="55" r="2" fill="${INK}"/>` },
    { label: '하트', svg: () => [40, 60].map(x => `<path d="M${x} 60 C${x - 7} 55 ${x - 6} 49 ${x - 2.5} 50 C${x - 1} 50 ${x} 51.5 ${x} 52 C${x} 51.5 ${x + 1} 50 ${x + 2.5} 50 C${x + 6} 49 ${x + 7} 55 ${x} 60Z" fill="#ff4d6d"/>`).join('') },
    { label: '기절', svg: () => line('M36 51 L44 59 M44 51 L36 59 M56 51 L64 59 M64 51 L56 59', 2.4) },
    { label: '빙글', svg: () => [40, 60].map(x => line(`M${x} 55 m-1 0 a1 1 0 1 1 2 0 a3 3 0 1 1 -5 0 a5 5 0 1 1 9 0`, 1.8)).join('') },
    { label: '초롱', svg: () => [40, 60].map(x => `<ellipse cx="${x}" cy="55" rx="5" ry="7" fill="${INK}"/><circle cx="${x + 1.8}" cy="52" r="2.2" fill="#fff"/><circle cx="${x - 1.5}" cy="58" r="1" fill="#fff"/>`).join('') },
    { label: '눈물', svg: () => line('M35 56 Q40 52 45 56 M55 56 Q60 52 65 56') + `<path d="M36 60 Q34 66 37 67 Q40 66 38 60Z" fill="#5ab8ff"/>` },
    { label: '째릿', svg: () => line('M34 50 L45 53 M66 50 L55 53', 2.4) + `<circle cx="40" cy="57" r="3" fill="${INK}"/><circle cx="60" cy="57" r="3" fill="${INK}"/>` },
    { label: '반달', svg: () => `<path d="M34 57 Q40 49 46 57Z M54 57 Q60 49 66 57Z" fill="${INK}"/>` },
    { label: '외눈', svg: () => `<circle cx="50" cy="53" r="9" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="50" cy="54" r="4.5" fill="${INK}"/><circle cx="52" cy="52" r="1.5" fill="#fff"/>` },
    { label: '게임', svg: () => `<rect x="35" y="51" width="9" height="8" fill="${INK}"/><rect x="56" y="51" width="9" height="8" fill="${INK}"/><rect x="38" y="52" width="3" height="3" fill="#fff"/><rect x="59" y="52" width="3" height="3" fill="#fff"/>` }
  ];
  const NOSES = [
    { label: '없음', svg: () => '' },
    { label: '점', svg: () => `<ellipse cx="50" cy="63" rx="2.4" ry="1.8" fill="rgba(0,0,0,.25)"/>` },
    { label: '곡선', svg: () => `<path d="M47.5 61 Q50 65.5 52.5 61" stroke="rgba(0,0,0,.35)" stroke-width="2" fill="none" stroke-linecap="round"/>` },
    { label: '세모', svg: () => `<path d="M50 59 L46.5 65 L53.5 65Z" fill="rgba(0,0,0,.18)"/>` },
    { label: '빨간코', svg: () => `<circle cx="50" cy="63" r="4" fill="#ff5a5a"/><circle cx="48.6" cy="61.8" r="1.2" fill="#fff"/>` },
    { label: '돼지코', svg: () => `<ellipse cx="50" cy="64" rx="6.5" ry="4.5" fill="#ff9fb4" stroke="#e0708a" stroke-width="1"/><ellipse cx="47.8" cy="64" rx="1.2" ry="1.8" fill="#b3485f"/><ellipse cx="52.2" cy="64" rx="1.2" ry="1.8" fill="#b3485f"/>` },
    { label: '멍멍', svg: () => `<path d="M45 61 Q50 59 55 61 Q55 66 50 67 Q45 66 45 61Z" fill="${INK}"/><ellipse cx="48.5" cy="61.5" rx="1.5" ry="1" fill="#fff" opacity=".7"/>` },
    { label: '주근깨', svg: () => [[33, 63], [36, 66], [30, 66], [67, 63], [64, 66], [70, 66]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.1" fill="#b86b3c"/>`).join('') + `<ellipse cx="50" cy="63" rx="2" ry="1.5" fill="rgba(0,0,0,.22)"/>` },
    { label: '부리', svg: () => `<path d="M44 61 L56 61 L50 69Z" fill="#ffb21e" stroke="#e08a00" stroke-width="1" stroke-linejoin="round"/>` }
  ];
  const MOUTHS = [
    { label: '미소', svg: () => line('M42 70 Q50 77 58 70') },
    { label: '활짝', svg: () => `<path d="M40 68 Q50 68 60 68 Q59 80 50 80 Q41 80 40 68Z" fill="#7a2e2e"/><path d="M44 76 Q50 72 56 76 Q53 80 50 80 Q47 80 44 76Z" fill="#ff8a8a"/>` },
    { label: '오', svg: () => `<ellipse cx="50" cy="72" rx="4" ry="5" fill="#7a2e2e"/>` },
    { label: '메롱', svg: () => line('M42 70 Q50 76 58 70') + `<path d="M47 73 L53 73 L53 77 Q50 81 47 77Z" fill="#ff7a8a"/>` },
    { label: '일자', svg: () => line('M44 72 L56 72') },
    { label: '고양이', svg: () => line('M42 70 Q46 75 50 70 Q54 75 58 70', 2.4) },
    { label: '토끼이', svg: () => line('M41 69 Q50 74 59 69') + `<rect x="46.5" y="71" width="7" height="6" rx="1" fill="#fff" stroke="${INK}" stroke-width="1.2"/><path d="M50 71 L50 77" stroke="${INK}" stroke-width="1"/>` },
    { label: '송곳니', svg: () => `<path d="M40 68 Q50 76 60 68 Q50 80 40 68Z" fill="#7a2e2e"/><path d="M43 69 L45 74 L47 70Z M57 69 L55 74 L53 70Z" fill="#fff"/>` },
    { label: '뽀뽀', svg: () => `<path d="M46 68 Q50 66 50 70 Q50 66 54 68 Q56 72 50 76 Q44 72 46 68Z" fill="#ff4d6d"/>` },
    { label: '물결', svg: () => line('M40 72 Q43 68 46 72 Q49 76 52 72 Q55 68 58 72', 2.2) },
    { label: '콧수염', svg: () => `<path d="M50 67 C44 64 36 66 34 72 C40 70 44 71 50 69 C56 71 60 70 66 72 C64 66 56 64 50 67Z" fill="${INK}"/>` + line('M45 75 Q50 77 55 75', 2) },
    { label: '사탕', svg: () => line('M42 70 Q50 76 58 70') + `<path d="M57 72 L68 82" stroke="#fff" stroke-width="2"/><circle cx="70" cy="84" r="6" fill="#ff5c8a"/><path d="M66 84 Q70 80 74 84" stroke="#fff" stroke-width="1.5" fill="none"/>` },
    { label: '세모입', svg: () => `<path d="M44 69 L56 69 L50 77Z" fill="#7a2e2e"/>` },
    { label: '이빨', svg: () => `<rect x="40" y="68" width="20" height="9" rx="4.5" fill="#fff" stroke="${INK}" stroke-width="2"/><path d="M45 68 V77 M50 68 V77 M55 68 V77 M40 72.5 H60" stroke="${INK}" stroke-width="1"/>` }
  ];
  // 변신: 동물 귀, 뿔 같은 것. back = 얼굴 뒤, front = 맨 위
  const KINDS = [
    { label: '없음', back: () => '', front: () => '' },
    { label: '곰', back: c => `<circle cx="26" cy="30" r="11" fill="${c}"/><circle cx="74" cy="30" r="11" fill="${c}"/><circle cx="26" cy="30" r="5.5" fill="rgba(0,0,0,.18)"/><circle cx="74" cy="30" r="5.5" fill="rgba(0,0,0,.18)"/>`, front: () => '' },
    { label: '고양이', back: c => `<path d="M22 44 L24 12 L44 30Z M78 44 L76 12 L56 30Z" fill="${c}"/><path d="M26 36 L27 20 L38 30Z M74 36 L73 20 L62 30Z" fill="#ffb3c4"/>`, front: () => line('M24 64 L36 66 M24 70 L36 68 M76 64 L64 66 M76 70 L64 68', 1.4) },
    { label: '토끼', back: c => `<ellipse cx="36" cy="14" rx="7" ry="20" fill="${c}"/><ellipse cx="64" cy="14" rx="7" ry="20" fill="${c}"/><ellipse cx="36" cy="15" rx="3.5" ry="14" fill="#ffb3c4"/><ellipse cx="64" cy="15" rx="3.5" ry="14" fill="#ffb3c4"/>`, front: () => '' },
    { label: '강아지', back: () => '', front: c => `<path d="M24 30 C12 30 8 50 14 64 C20 66 24 56 26 44Z M76 30 C88 30 92 50 86 64 C80 66 76 56 74 44Z" fill="#8a5a3c"/>` },
    { label: '판다', back: () => `<circle cx="27" cy="30" r="10" fill="#1d1d1f"/><circle cx="73" cy="30" r="10" fill="#1d1d1f"/>`, front: () => `<ellipse cx="40" cy="56" rx="7" ry="9" fill="#1d1d1f" opacity=".85" transform="rotate(20 40 56)"/><ellipse cx="60" cy="56" rx="7" ry="9" fill="#1d1d1f" opacity=".85" transform="rotate(-20 60 56)"/>` },
    { label: '여우', back: () => `<path d="M20 46 L18 10 L42 28Z M80 46 L82 10 L58 28Z" fill="#ff8a2a"/><path d="M24 36 L23 18 L36 28Z M76 36 L77 18 L64 28Z" fill="#fff"/>`, front: () => '' },
    { label: '개구리', back: c => `<circle cx="34" cy="28" r="11" fill="#6ccf5b"/><circle cx="66" cy="28" r="11" fill="#6ccf5b"/><circle cx="34" cy="27" r="6" fill="#fff"/><circle cx="66" cy="27" r="6" fill="#fff"/><circle cx="34" cy="27" r="3" fill="${INK}"/><circle cx="66" cy="27" r="3" fill="${INK}"/>`, front: () => '' },
    { label: '악마', back: () => '', front: () => `<path d="M30 30 C26 22 26 14 30 8 C32 16 36 22 40 26Z M70 30 C74 22 74 14 70 8 C68 16 64 22 60 26Z" fill="#e02b3b"/>` },
    { label: '천사', back: () => '', front: () => `<ellipse cx="50" cy="12" rx="17" ry="5" fill="none" stroke="#ffcf33" stroke-width="3.5"/>` },
    { label: '유니콘', back: () => '', front: () => `<path d="M44 30 L50 2 L56 30Z" fill="#ffe27a" stroke="#e8b400" stroke-width="1"/><path d="M45.5 24 L54.5 21 M47 16 L53 14 M48.5 9 L51.5 8" stroke="#e8b400" stroke-width="1.4"/>` },
    { label: '로봇', back: () => '', front: () => `<path d="M50 24 L50 8" stroke="#8a8f99" stroke-width="3"/><circle cx="50" cy="7" r="5" fill="#ff4d4d"/><rect x="14" y="50" width="8" height="16" rx="3" fill="#8a8f99"/><rect x="78" y="50" width="8" height="16" rx="3" fill="#8a8f99"/>` },
    { label: '외계인', back: () => '', front: () => `<path d="M40 28 L30 8 M60 28 L70 8" stroke="#5ecf4a" stroke-width="3" stroke-linecap="round"/><circle cx="30" cy="8" r="5" fill="#b8ff5a"/><circle cx="70" cy="8" r="5" fill="#b8ff5a"/>` },
    { label: '공룡', back: () => `<path d="M30 26 L36 10 L44 22 L50 6 L56 22 L64 10 L70 26Z" fill="#3fb36a"/>`, front: () => '' },
    { label: '쥐', back: c => `<circle cx="20" cy="32" r="15" fill="${c}"/><circle cx="80" cy="32" r="15" fill="${c}"/><circle cx="20" cy="32" r="9" fill="#ffb3c4"/><circle cx="80" cy="32" r="9" fill="#ffb3c4"/>`, front: () => '' },
    { label: '사슴', back: () => `<path d="M32 28 L26 8 M27 14 L18 10 M29 20 L20 20 M68 28 L74 8 M73 14 L82 10 M71 20 L80 20" stroke="#a86b32" stroke-width="3.5" stroke-linecap="round"/>`, front: () => '' }
  ];
  const ACCS = [
    { label: '없음', svg: () => '' },
    { label: '볼터치', svg: () => `<ellipse cx="33" cy="65" rx="5" ry="3" fill="#ff8fa3" opacity=".6"/><ellipse cx="67" cy="65" rx="5" ry="3" fill="#ff8fa3" opacity=".6"/>` },
    { label: '안경', svg: () => `<circle cx="40" cy="55" r="8" fill="rgba(255,255,255,.25)" stroke="${INK}" stroke-width="2.2"/><circle cx="60" cy="55" r="8" fill="rgba(255,255,255,.25)" stroke="${INK}" stroke-width="2.2"/><path d="M48 55 L52 55" stroke="${INK}" stroke-width="2.2"/>` },
    { label: '선글라스', svg: () => `<path d="M30 50 L48 50 L46 60 Q39 63 32 59Z M52 50 L70 50 L68 59 Q61 63 54 60Z" fill="#1d1d1f"/><path d="M48 52 L52 52" stroke="#1d1d1f" stroke-width="2.2"/>` },
    { label: '왕관', svg: () => `<path d="M33 24 L37 10 L44 19 L50 6 L56 19 L63 10 L67 24Z" fill="#ffc83d" stroke="#d89b00" stroke-width="1.2"/><circle cx="50" cy="15" r="2" fill="#ff5a5a"/>` },
    { label: '리본', svg: () => `<path d="M64 22 L76 14 L76 30Z M64 22 L52 14 L52 30Z" fill="#ff5c8a"/><circle cx="64" cy="22" r="3.5" fill="#e03e6c"/>` },
    { label: '야구모자', svg: () => `<path d="M22 40 C22 20 78 20 78 40Z" fill="#2f6bff"/><path d="M50 40 L90 40 Q90 46 78 46 L50 44Z" fill="#1d4fd6"/><circle cx="50" cy="22" r="2.5" fill="#1d4fd6"/>` },
    { label: '비니', svg: () => `<path d="M21 42 C21 14 79 14 79 42Z" fill="#ff6b4a"/><rect x="19" y="36" width="62" height="9" rx="4" fill="#e0482a"/><circle cx="50" cy="12" r="6" fill="#fff"/>` },
    { label: '마법사', svg: () => `<path d="M20 36 L80 36 L56 0 Q52 -2 50 4Z" fill="#5b3fd6"/><ellipse cx="50" cy="36" rx="34" ry="5" fill="#4a2fc0"/><path d="M48 16 L50 11 L52 16 L57 16 L53 19 L55 24 L50 21 L45 24 L47 19 L43 16Z" fill="#ffd84a"/>` },
    { label: '파티', svg: () => `<path d="M38 30 L50 0 L62 30Z" fill="#ff5c8a"/><path d="M42 20 L58 20 M45 12 L55 12" stroke="#ffd84a" stroke-width="3"/><circle cx="50" cy="1" r="4" fill="#4cc3ff"/>` },
    { label: '졸업모', svg: () => `<path d="M14 26 L50 12 L86 26 L50 38Z" fill="#1d1d1f"/><rect x="34" y="30" width="32" height="10" fill="#1d1d1f"/><path d="M80 28 L80 44" stroke="#ffcf33" stroke-width="2"/><circle cx="80" cy="45" r="2.5" fill="#ffcf33"/>` },
    { label: '헤드폰', svg: () => `<path d="M18 54 C16 18 84 18 82 54" stroke="#333" stroke-width="5" fill="none"/><rect x="11" y="48" width="12" height="20" rx="5" fill="#ff4d6d"/><rect x="77" y="48" width="12" height="20" rx="5" fill="#ff4d6d"/>` },
    { label: '꽃핀', svg: () => [0, 72, 144, 216, 288].map(a => `<circle cx="${30 + 5 * Math.cos(a * Math.PI / 180)}" cy="${30 + 5 * Math.sin(a * Math.PI / 180)}" r="4.2" fill="#ff8fc7"/>`).join('') + `<circle cx="30" cy="30" r="3" fill="#ffd84a"/>` },
    { label: '반창고', svg: () => `<g transform="rotate(-25 66 46)"><rect x="56" y="42" width="20" height="8" rx="4" fill="#f2c28f"/><rect x="63" y="42" width="6" height="8" fill="#e8ad72"/></g>` },
    { label: '마스크', svg: () => `<path d="M30 62 Q50 58 70 62 L68 78 Q50 86 32 78Z" fill="#e9f3ff" stroke="#b9cde6" stroke-width="1.2"/><path d="M30 64 L20 58 M70 64 L80 58" stroke="#b9cde6" stroke-width="1.5"/><path d="M36 68 H64 M36 73 H64" stroke="#c9dbef" stroke-width="1"/>` },
    { label: '머리띠', svg: () => `<path d="M20 44 C20 16 80 16 80 44" stroke="#ff5c8a" stroke-width="5" fill="none"/>` },
    { label: '별스티커', svg: () => `<path d="M68 66 L70 70 L74 70.5 L71 73 L72 77 L68 75 L64 77 L65 73 L62 70.5 L66 70Z" fill="#ffd84a" stroke="#e0a800" stroke-width=".8"/>` },
    { label: '외눈안경', svg: () => `<circle cx="60" cy="55" r="8" fill="rgba(255,255,255,.3)" stroke="#d4a017" stroke-width="2.2"/><path d="M66 61 Q70 72 66 84" stroke="#d4a017" stroke-width="1.2" fill="none"/>` },
    { label: '해적', svg: () => `<path d="M22 40 L78 60" stroke="#1d1d1f" stroke-width="2"/><ellipse cx="60" cy="55" rx="8" ry="7" fill="#1d1d1f"/>` },
    { label: '꼬마전구', svg: () => `<path d="M50 24 L50 14" stroke="#555" stroke-width="2"/><circle cx="50" cy="9" r="7" fill="#ffe14a"/><path d="M42 2 L38 -2 M58 2 L62 -2 M50 0 L50 -4" stroke="#ffcc00" stroke-width="2"/>` }
  ];
  const PARTS = { f: FACES, h: HAIRS, e: EYES, n: NOSES, m: MOUTHS, k: KINDS, a: ACCS };
  const COLORS = { s: SKIN, hc: HAIRC, bg: BG };

  const r = n => Math.floor(Math.random() * n);
  function random() {
    return { f: r(FACES.length), s: r(SKIN.length), h: 1 + r(HAIRS.length - 1), hc: r(HAIRC.length), e: r(EYES.length), n: r(NOSES.length),
      m: r(MOUTHS.length), k: r(3) ? 0 : 1 + r(KINDS.length - 1), a: r(2) ? 0 : 1 + r(ACCS.length - 1), bg: r(BG.length) };
  }
  function norm(av) {
    av = Object.assign({ f: 0, s: 0, h: 1, hc: 0, e: 0, n: 1, m: 0, k: 0, a: 0, bg: 0 }, av || {});
    for (const k in PARTS) av[k] = Math.max(0, Math.min(PARTS[k].length - 1, av[k] | 0));
    for (const k in COLORS) av[k] = Math.max(0, Math.min(COLORS[k].length - 1, av[k] | 0));
    return av;
  }
  function svg(av, size) {
    av = norm(av);
    const face = FACES[av.f], skin = SKIN[av.s], hc = HAIRC[av.hc], hair = HAIRS[av.h], kind = KINDS[av.k];
    const [ex1, ex2] = face.ear;
    const ears = face.noEar || av.k ? '' : `<circle cx="${ex1}" cy="58" r="6" fill="${skin}"/><circle cx="${ex2}" cy="58" r="6" fill="${skin}"/>`;
    return `<svg viewBox="0 0 100 100" width="${size || 48}" height="${size || 48}" xmlns="http://www.w3.org/2000/svg" style="display:block;border-radius:50%;background:${BG[av.bg]};overflow:hidden">
      ${kind.back(skin)}${hair.back(hc)}${ears}
      ${face.shape(skin)}
      ${hair.front(hc)}${EYES[av.e].svg()}${NOSES[av.n].svg()}${MOUTHS[av.m].svg()}${kind.front(skin)}${ACCS[av.a].svg()}
    </svg>`;
  }
  return { random, norm, svg, PARTS, COLORS };
})();
