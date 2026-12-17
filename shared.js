// quiz-live 공통 설정과 도구
window.QL = (function () {
  const SUPABASE_URL = 'https://wogldvnngptlkplevjqu.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_in3H9gsMNCuAYjLQiWfQag_BbgIJkFa';
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false },
    realtime: { params: { eventsPerSecond: 20 } }
  });

  const ERR = {
    bad_pin: '강사 PIN이 맞지 않아요.',
    too_many_attempts: 'PIN을 너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요.',
    pin_too_short: 'PIN은 6자리 이상으로 정해 주세요.',
    already_set: '강사 PIN이 이미 있어요.',
    no_room: '방을 찾을 수 없어요. 번호를 다시 확인해 주세요.',
    locked: '선생님이 입장을 잠갔어요.',
    full: '방 인원이 꽉 찼어요.',
    no_name: '이름(닉네임)을 넣어 주세요.',
    name_taken: '같은 이름이 이미 있어요. 다른 이름으로 해 주세요.',
    not_lobby: '퀴즈가 시작돼서 이름을 바꿀 수 없어요. 선생님께 말씀해 주세요.',
    own_cell: '우리 팀 땅이에요. 다른 칸을 골라요.',
    taken: '이미 칠해진 땅이에요. 빈 칸을 골라요.',
    shield: '방금 칠해진 땅이라 이번 문제에는 빼앗을 수 없어요.',
    roster_taken: '이미 들어온 이름이에요. 내 이름이 맞으면 선생님께 말씀해 주세요.',
    qbox_paused: '선생님이 질문함을 잠시 멈췄어요.',
    too_fast: '조금 천천히 보내 주세요. 1분 뒤에 다시 해 봐요.',
    not_your_turn: '이번 문제는 우리 팀 다른 친구 차례예요.',
    roster_only: '이 방은 명단에서 내 이름을 골라 들어와요. 새로고침해 주세요.',
    closed: '지금은 답을 받지 않아요.',
    late: '시간이 지나서 제출되지 않았어요.',
    already: '이미 답을 냈어요.',
    gone: '방에서 나가졌어요. 다시 입장해 주세요.',
    empty_set: '문제가 없는 세트예요. 문제를 먼저 넣어 주세요.',
    not_found: '찾을 수 없어요.'
  };
  function errMsg(e) {
    const m = (e && (e.message || e.msg || String(e))) || '';
    for (const k in ERR) if (m.indexOf(k) >= 0) return ERR[k];
    if (/Failed to fetch|NetworkError|network/i.test(m)) return '인터넷 연결을 확인해 주세요.';
    return '오류가 났어요. 잠시 뒤 다시 해 주세요.';
  }
  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args || {});
    if (error) throw error;
    return data;
  }

  const THEMES = {
    basic: { label: '쇼형', desc: '검정 무대에 굵은 제목, 긴장감 있는 퀴즈쇼' },
    kids: { label: '어린이.청소년용', desc: '따뜻한 종이색, 둥근 글꼴, 축하 효과' },
    corp: { label: '기업용', desc: '흰 바탕, 얇은 선, 정돈된 화면' }
  };
  const TEAM_NAMES = ['빨강팀', '파랑팀', '노랑팀', '초록팀', '보라팀', '주황팀'];
  const TEAM_COLORS = ['#ff5c5c', '#4d8dff', '#e8a317', '#22b573', '#9b6bff', '#ff8a3d'];
  const SHAPES = ['1', '2', '3', '4', '5', '6'];
  const TYPE_LABEL = { mc: '객관식', ox: 'O/X', poll: '투표', scale: '척도(1~5)', wordcloud: '워드클라우드', open: '자유 응답', shout: '외치기' };
  const PHONE_VIEW = { full: '문제와 보기 모두', choices: '보기만 (문제는 큰 화면)', keys: '번호만 (문제와 보기 모두 큰 화면)' };
  const SCALE_LABELS = ['전혀 아니다', '아니다', '보통', '그렇다', '매우 그렇다'];

  function applyTheme(theme) {
    theme = theme || {};
    const name = THEMES[theme.name] ? theme.name : 'basic';
    document.documentElement.setAttribute('data-theme', name);
    if (theme.accent) document.documentElement.style.setProperty('--accent', theme.accent);
    else document.documentElement.style.removeProperty('--accent');
    return name;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  function toast(msg, ms) {
    let t = document.getElementById('ql-toast');
    if (!t) { t = document.createElement('div'); t.id = 'ql-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show';
    clearTimeout(t._h); t._h = setTimeout(() => { t.className = ''; }, ms || 2600);
  }

  // 축하 꽃가루 (CSS만 사용)
  function confetti(n) {
    const box = document.createElement('div'); box.className = 'confetti';
    const colors = ['#ff5a5f', '#ffb400', '#00c2a8', '#3b82f6', '#a855f7', '#22c55e'];
    for (let i = 0; i < (n || 90); i++) {
      const s = document.createElement('i');
      s.style.left = Math.random() * 100 + 'vw';
      s.style.background = colors[i % colors.length];
      s.style.animationDelay = (Math.random() * 0.8) + 's';
      s.style.animationDuration = (2.2 + Math.random() * 1.6) + 's';
      s.style.transform = 'rotate(' + (Math.random() * 360) + 'deg)';
      box.appendChild(s);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4500);
  }

  // 이미지 줄여서 올리기
  async function uploadImage(file, maxSide) {
    maxSide = maxSide || 1280;
    const img = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej;
      i.src = URL.createObjectURL(file);
    });
    let w = img.naturalWidth, h = img.naturalHeight;
    const k = Math.min(1, maxSide / Math.max(w, h));
    w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
    const isPng = file.type === 'image/png';
    const blob = await new Promise(r => c.toBlob(r, isPng ? 'image/png' : 'image/jpeg', 0.85));
    const path = 'q/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + (isPng ? '.png' : '.jpg');
    const { error } = await sb.storage.from('quiz-images').upload(path, blob, { contentType: isPng ? 'image/png' : 'image/jpeg', upsert: false });
    if (error) throw error;
    return sb.storage.from('quiz-images').getPublicUrl(path).data.publicUrl;
  }

  function baseUrl() {
    return location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  }

  // 외치기: 글자마다 한 줄씩, 해당 글자만 강조
  function shoutRows(word) {
    const chars = Array.from(String(word || '').replace(/\s+/g, ''));
    return chars.map((_, i) => chars.map((c, j) => ({ c, hi: i === j })));
  }

  // 얼굴 꾸미기를 끈 수업: 얼굴 그림 대신 이름 첫 글자 동그라미
  function initialBadge(name, size) {
    const t = String(name || '?').trim(); const ch = Array.from(t)[0] || '?';
    let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `<span class="ini" style="display:inline-grid;place-items:center;width:${size}px;height:${size}px;border-radius:50%;background:hsl(${h} 55% 88%);color:hsl(${h} 45% 30%);font-weight:800;font-size:${Math.round(size * 0.46)}px;line-height:1;flex:none">${esc(ch)}</span>`;
  }

  return { sb, rpc, errMsg, THEMES, initialBadge, TEAM_NAMES, TEAM_COLORS, SHAPES, TYPE_LABEL, SCALE_LABELS, PHONE_VIEW, shoutRows,
           applyTheme, esc, $, $all, toast, confetti, uploadImage, baseUrl };
})();
