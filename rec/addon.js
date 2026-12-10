/* 레크 추가 파일 (rec addon) — 어느 HTML 교안에나 <script src=".../quiz-live/rec/addon.js"></script> 한 줄로 붙는다.
   - 교안 엔진은 건드리지 않고 지금 화면 위에 iframe을 덮어 레크 활동을 띄운다.
   - 활동 내용은 암호화(rec/data.txt). 강사 통행증(PIN)이 있어야 열린다.
   - 교안이 연 창(수강생 화면.발표자 보기)에도 자동으로 붙고 BroadcastChannel로 함께 움직인다. */
(function(){
'use strict';
if(document.__rec) return; document.__rec = 1;
var BASE = window.__REC_BASE || 'https://eunhacheol88-png.github.io/quiz-live/rec/';
var VER = '1';
var SB = {url:window.__REC_SB || 'https://wogldvnngptlkplevjqu.supabase.co', key:'sb_publishable_in3H9gsMNCuAYjLQiWfQag_BbgIJkFa'};
var ME = Math.random().toString(36).slice(2);
var bc; try{ bc = new BroadcastChannel('rec_addon'); }catch(e){ bc = null; }
var LIB = null, libCode = null, isCtl = false, ifr = null, view = '', presMode = true;
var ST = loadSt();
function loadSt(){ var d = {open:false, mod:null, i:0, step:0, teamN:6, scores:[], sb:false, ctl:null};
  try{ var s = JSON.parse(localStorage.getItem('rec_state') || 'null'); if(s){ d.teamN = s.teamN || 6; d.scores = s.scores || []; } }catch(e){} return d; }
function saveSt(){ try{ localStorage.setItem('rec_state', JSON.stringify({teamN:ST.teamN, scores:ST.scores})); }catch(e){} }
function post(m){ if(bc) try{ bc.postMessage(m); }catch(e){} }
function favs(){ try{ return JSON.parse(localStorage.getItem('rec_fav') || '[]'); }catch(e){ return []; } }
function setFavs(a){ try{ localStorage.setItem('rec_fav', JSON.stringify(a)); }catch(e){} }

/* ── 교안이 여는 창에도 붙기 ── */
var _open = window.open;
window.open = function(){ var w = _open.apply(window, arguments); if(w) watch(w); return w; };
function watch(w){ var n = 0; var t = setInterval(function(){ n++;
  try{ if(w.closed){ clearInterval(t); return; } var d = w.document;
    if(d && d.body && d.readyState === 'complete' && !d.__rec && d.body.childElementCount){ var sc = d.createElement('script'); sc.src = BASE + 'addon.js?v=' + VER; (d.head || d.body).appendChild(sc); d.__recInj = 1; }
  }catch(e){}
  if(n > 5400) clearInterval(t); }, 700); }

/* ── 서버 ── */
function rpc(fn, body){ return fetch(SB.url + '/rest/v1/rpc/' + fn, {method:'POST', headers:{apikey:SB.key, 'Content-Type':'application/json'}, body:JSON.stringify(body)}).then(function(r){ return r.text().then(function(t){ if(!r.ok) throw new Error(t); return t ? JSON.parse(t) : null; }); }); }
function tokens(){ var out = []; try{ for(var i = 0; i < sessionStorage.length; i++){ var k = sessionStorage.key(i); if(/tok/i.test(k)){ var v = sessionStorage.getItem(k); if(v && v.length >= 16 && v.length < 200) out.push(v); } } }catch(e){} return out; }
async function getKey(){ var ts = tokens(); for(var i = 0; i < ts.length; i++){ try{ var k = await rpc('sp_teacher_key', {p_token:ts[i], p_mat:'tb-lib'}); if(k) return k; }catch(e){} } return null; }
async function decrypt(hex, b64){ var raw = Uint8Array.from(atob(b64.trim()), function(c){ return c.charCodeAt(0); });
  var k = await crypto.subtle.importKey('raw', Uint8Array.from(hex.match(/../g), function(h){ return parseInt(h, 16); }), 'AES-GCM', false, ['decrypt']);
  var pt = await crypto.subtle.decrypt({name:'AES-GCM', iv:raw.slice(0, 12)}, k, raw.slice(12)); return new TextDecoder().decode(pt); }
function useLib(code){ if(LIB) return; libCode = code; (new Function(code))(); LIB = window.__recLib; }
async function loadLib(hex){ var r = await fetch(BASE + 'data.txt?v=' + VER); var b = await r.text(); useLib(await decrypt(hex, b)); post({t:'lib', code:libCode}); }

/* ── 구석 단추 ── */
function hot(){
  if(document.getElementById('__rec_hot')) return;
  var z = document.createElement('div'); z.id = '__rec_hot';
  z.style.cssText = 'position:fixed;left:0;bottom:0;width:44px;height:44px;z-index:2147483600;';
  var b = document.createElement('button'); b.textContent = '🎲 레크';
  b.style.cssText = 'position:absolute;left:8px;bottom:8px;display:none;white-space:nowrap;font:800 15px/1 Pretendard,"Malgun Gothic",sans-serif;padding:10px 14px;border-radius:999px;border:3px solid #1B1D24;background:#FF6A3D;color:#fff;box-shadow:3px 3px 0 #1B1D24;cursor:pointer';
  z.appendChild(b);
  z.addEventListener('mouseenter', function(){ b.style.display = 'block'; });
  z.addEventListener('mouseleave', function(){ b.style.display = 'none'; });
  ['click','mousedown','mouseup','pointerdown','pointerup','contextmenu'].forEach(function(ev){ z.addEventListener(ev, function(e){ e.stopPropagation(); }); });
  b.addEventListener('click', function(e){ e.preventDefault(); takeCtl(); });
  (document.body || document.documentElement).appendChild(z);
}
function startHot(){ if(document.body) hot(); else document.addEventListener('DOMContentLoaded', hot); }
startHot();
setInterval(function(){ if(document.body && !document.getElementById('__rec_hot')) hot(); }, 2000);

/* ── 덮개 iframe ── */
function host(){ return document.fullscreenElement && document.fullscreenElement !== document.documentElement ? document.fullscreenElement : (document.body || document.documentElement); }
function ensureIfr(){
  var h = host();
  if(ifr && ifr.parentNode === h && ifr.contentDocument && ifr.contentDocument.__ok) return ifr.contentDocument;
  if(ifr && ifr.parentNode) ifr.parentNode.removeChild(ifr);
  ifr = document.createElement('iframe'); ifr.id = '__rec_ifr';
  ifr.setAttribute('allow', 'fullscreen');
  ifr.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;border:0;margin:0;padding:0;z-index:2147483647;background:#111;display:block';
  h.appendChild(ifr);
  var d = ifr.contentDocument; d.open();
  d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"><style id="lib"></style><style>' + UICSS + '</style></head><body></body></html>');
  d.close(); d.__ok = 1; view = '';
  if(LIB) d.getElementById('lib').textContent = LIB.CSS;
  d.addEventListener('keydown', onKey);
  d.addEventListener('click', onBtn);
  return d;
}
function killIfr(){ if(ifr && ifr.parentNode) ifr.parentNode.removeChild(ifr); ifr = null; view = ''; }
document.addEventListener('fullscreenchange', function(){ if(ifr){ var was = view; ifr = (ifr.parentNode ? ifr : null); if(ifr && ifr.parentNode !== host()){ killIfr(); } if(was) draw(); } });
window.addEventListener('resize', function(){ if(ifr) fitAll(); });

var UICSS = [
'*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:#111;font-family:"Pretendard Variable",Pretendard,"Malgun Gothic",sans-serif;color:#1B1D24;word-break:keep-all}',
'.r-box{position:absolute;overflow:hidden;background:#111}.r-box>.r-stg{position:absolute;left:0;top:0;width:1600px;height:900px;transform-origin:0 0;overflow:hidden;background:#F4EEE3}',
'.r-rsb{position:absolute;left:0;right:0;bottom:0;height:86px;background:rgba(27,29,36,.94);display:flex;align-items:center;gap:12px;padding:0 26px;z-index:40}.r-rsb .r-lb{color:#F2B705;font-weight:900;font-size:22px;letter-spacing:3px}.r-rsb .r-t{background:#fff;border-radius:14px;padding:6px 16px;font-size:24px;font-weight:800;display:flex;gap:10px;align-items:center}.r-rsb .r-t b{color:#FF6A3D;font-size:30px}',
'.r-pres{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1.55fr) minmax(320px,1fr);grid-template-rows:auto minmax(0,1fr) auto;background:#F4EEE3}',
'.r-ptop{grid-column:1/3;display:flex;align-items:center;gap:8px;padding:10px 14px;background:#1B1D24;color:#fff;flex-wrap:wrap}.r-ptop b{font-size:17px}.r-ptop .r-sp{flex:1}',
'.r-btn{font:inherit;font-weight:800;font-size:15px;padding:9px 14px;border-radius:12px;border:2.5px solid #1B1D24;background:#fff;color:#1B1D24;cursor:pointer}.r-btn.r-o{background:#FF6A3D;color:#fff}.r-btn.r-k{background:#1B1D24;color:#fff;border-color:#fff}.r-btn.r-y{background:#F2B705}',
'.r-left{position:relative;padding:12px;display:flex;flex-direction:column;gap:10px;min-height:0}.r-cur{position:relative;flex:1;min-height:0;border:3px solid #1B1D24;border-radius:14px;overflow:hidden;cursor:pointer}.r-nxt{position:relative;height:22%;min-height:90px;display:flex;gap:10px}.r-nxt .r-box2{position:relative;flex:0 0 auto;aspect-ratio:16/9;height:100%;border:2px solid #1B1D24;border-radius:10px;overflow:hidden;opacity:.85}.r-nxt .r-meta{font-size:14px;color:#6B6A66;align-self:center}',
'.r-right{padding:12px 14px 12px 4px;overflow:auto;min-height:0}.r-ttl{font-size:22px;font-weight:900;margin:2px 0 2px}.r-pos{font-size:14px;color:#6B6A66;margin-bottom:10px}.r-note{white-space:pre-wrap;background:#fff;border:2px solid #1B1D24;border-radius:12px;padding:12px 14px;font-size:var(--nf,17px);line-height:1.6;margin-bottom:10px}.r-prep{background:#FBF8F2;border:2px dashed #b8b2a6;border-radius:12px;padding:10px 12px;font-size:14px;line-height:1.55;margin-bottom:10px}',
'.r-pbot{grid-column:1/3;display:flex;gap:8px;align-items:center;padding:10px 14px;background:#fff;border-top:2px solid #1B1D24;flex-wrap:wrap}.r-sc{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.r-sc .r-tm{display:flex;align-items:center;gap:4px;background:#F4EEE3;border-radius:10px;padding:4px 6px;font-weight:800;font-size:14px}.r-sc .r-tm button{width:28px;height:28px;border-radius:8px;border:2px solid #1B1D24;background:#fff;font-weight:900;cursor:pointer}.r-sc .r-tm b{min-width:22px;text-align:center;color:#FF6A3D}',
'.r-pick{position:absolute;inset:0;background:#F4EEE3;display:flex;flex-direction:column}.r-pick .r-ptop{grid-column:auto}.r-flt{display:flex;gap:6px;flex-wrap:wrap;padding:10px 14px;border-bottom:2px solid #1B1D24;background:#FBF8F2;align-items:center}.r-chip{font:inherit;font-weight:800;font-size:14px;padding:7px 12px;border-radius:999px;border:2px solid #1B1D24;background:#fff;cursor:pointer}.r-chip.r-on{background:#1B1D24;color:#fff}.r-flt input{font:inherit;font-size:15px;padding:7px 12px;border-radius:999px;border:2px solid #1B1D24;min-width:160px}',
'.r-grid{flex:1;overflow:auto;padding:14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;align-content:start}.r-mc{position:relative;background:#fff;border:2.5px solid #1B1D24;border-radius:16px;padding:12px 14px 12px 16px;cursor:pointer;box-shadow:4px 4px 0 #1B1D24;transition:transform .15s}.r-mc:hover{transform:translate(-2px,-2px)}.r-mc i{position:absolute;left:0;top:12px;bottom:12px;width:6px;border-radius:0 6px 6px 0}.r-mc b{display:block;font-size:18px;margin-bottom:4px}.r-mc p{margin:0 0 8px;font-size:14px;color:#444;line-height:1.45}.r-mc small{font-size:12.5px;color:#6B6A66}.r-mc .r-fv{position:absolute;right:8px;top:6px;border:0;background:none;font-size:20px;cursor:pointer;color:#ccc}.r-mc .r-fv.r-on{color:#F2B705}',
'.r-tips{flex:1;overflow:auto;padding:16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;align-content:start}.r-tip{background:#fff;border:2.5px solid #1B1D24;border-radius:14px;padding:12px 14px}.r-tip b{display:block;font-size:17px;margin-bottom:4px;color:#FF6A3D}.r-tip span{font-size:15px;line-height:1.55}',
'.r-pin{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(17,17,17,.85)}.r-pin .r-bx{background:#fff;border:3px solid #1B1D24;border-radius:22px;padding:26px;width:min(380px,92vw);text-align:center;display:flex;flex-direction:column;gap:12px}.r-pin input{font-size:24px;padding:12px;border:3px solid #e6dfd2;border-radius:12px;text-align:center;letter-spacing:6px}.r-pin .r-er{color:#d23b3b;font-weight:700;min-height:20px}',
'.r-hbar{position:absolute;left:50%;bottom:0;transform:translate(-50%,100%);display:flex;gap:8px;padding:10px;background:rgba(27,29,36,.9);border-radius:14px 14px 0 0;transition:transform .25s;z-index:50}.r-hz{position:absolute;left:0;right:0;bottom:0;height:70px;z-index:49}.r-hz:hover+.r-hbar,.r-hbar:hover{transform:translate(-50%,0)}',
'.r-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font-size:22px;font-weight:800}'
].join('\n');

/* ── 그리기 ── */
function D(){ return ifr && ifr.contentDocument; }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function deck(){ return LIB && ST.mod ? LIB.deckOf(ST.mod) : []; }
function slideHTML(s){ if(!LIB || !s) return ''; LIB.setTeams(ST.teamN, ST.scores); return LIB.renderSlide(s); }
function putSlide(box, s, step){ if(!box) return; var stg = box.querySelector('.r-stg'); if(!stg){ stg = box.ownerDocument.createElement('div'); stg.className = 'r-stg'; box.appendChild(stg); }
  stg.innerHTML = slideHTML(s); if(s) LIB.applyStep(stg, s, step); fitBox(box); }
function fitBox(box){ var stg = box.querySelector('.r-stg'); if(!stg) return; var W = box.clientWidth, H = box.clientHeight; var k = Math.min(W / 1600, H / 900); stg.style.transform = 'translate(' + (W - 1600 * k) / 2 + 'px,' + (H - 900 * k) / 2 + 'px) scale(' + k + ')'; stg._k = k; }
function fitAll(){ var d = D(); if(!d) return; Array.prototype.forEach.call(d.querySelectorAll('.r-box'), fitBox); }
function sbHTML(){ if(!ST.sb || !LIB) return ''; var T = LIB.teams(); return '<div class="r-rsb"><span class="r-lb">SCORE</span>' + T.map(function(t, i){ return '<span class="r-t">' + esc(t) + '<b>' + (ST.scores[i] || 0) + '</b></span>'; }).join('') + '</div>'; }

function draw(){
  if(!ST.open || (!isCtl && !ST.mod)){ killIfr(); return; }
  var d = ensureIfr();
  if(!LIB){ d.body.innerHTML = '<div class="r-msg">레크를 불러오는 중이에요</div>'; return; }
  var lib = d.getElementById('lib'); if(lib && !lib.textContent) lib.textContent = LIB.CSS;
  if(isCtl && (presMode || !ST.mod)) drawPres(d); else drawStage(d);
}
function drawStage(d){
  var dk = deck(), s = dk[ST.i];
  if(view !== 'stage'){ view = 'stage';
    d.body.innerHTML = '<div class="r-box" id="sv" style="inset:0"></div><div id="sbw"></div>' + (isCtl ? '<div class="r-hz"></div><div class="r-hbar"><button class="r-btn" data-a="prev">◀</button><button class="r-btn" data-a="next">▶</button><button class="r-btn" data-a="sb">점수판</button><button class="r-btn" data-a="pres">발표자 보기로</button><button class="r-btn r-o" data-a="end">레크 끝</button></div>' : '');
    var sv = d.getElementById('sv');
    sv.addEventListener('click', function(e){ if(e.target.closest('button')) return; send('next'); });
    sv.addEventListener('contextmenu', function(e){ e.preventDefault(); send('prev'); });
  }
  putSlide(d.getElementById('sv'), s, ST.step);
  d.getElementById('sbw').innerHTML = sbHTML();
}
function drawPres(d){
  if(ST.mod == null){ drawPick(d); return; }
  var dk = deck(), s = dk[ST.i], nx = dk[ST.i + 1], m = LIB.MOD[ST.mod];
  if(view !== 'pres'){ view = 'pres';
    d.body.innerHTML = '<div class="r-pres"><div class="r-ptop"><b id="pt"></b><span class="r-sp"></span><button class="r-btn" data-a="pick">다른 레크</button><button class="r-btn" data-a="stage">이 화면에 수업 화면만</button><button class="r-btn" data-a="fs">전체 화면</button><button class="r-btn r-o" data-a="end">레크 끝 . 교안으로</button></div>' +
      '<div class="r-left"><div class="r-box r-cur" id="cv"></div><div class="r-nxt"><div class="r-box r-box2" id="nv"></div><div class="r-meta" id="nm"></div></div></div>' +
      '<div class="r-right"><div class="r-ttl" id="tt"></div><div class="r-pos" id="ps"></div><div class="r-note" id="nt"></div><div class="r-prep" id="pp"></div></div>' +
      '<div class="r-pbot"><button class="r-btn r-k" data-a="prev">◀ 이전</button><button class="r-btn r-o" data-a="next">다음 ▶</button><button class="r-btn r-y" data-a="sb">점수판 보이기</button><span class="r-sc" id="sc"></span><span style="flex:1"></span><button class="r-btn" data-a="tm-">조 −</button><button class="r-btn" data-a="tm+">조 +</button><button class="r-btn" data-a="rs">점수 0으로</button><button class="r-btn" data-a="nf">글자 크게</button></div></div>';
    var cv = d.getElementById('cv');
    cv.addEventListener('click', function(e){ var stg = cv.querySelector('.r-stg'); var b = e.target.closest('button,[data-act]'); if(b){ return; } send('next'); });
    cv.addEventListener('contextmenu', function(e){ e.preventDefault(); send('prev'); });
    try{ var nf = localStorage.getItem('rec_nf'); if(nf) d.body.style.setProperty('--nf', nf + 'px'); }catch(e){}
  }
  d.getElementById('pt').textContent = '🎲 ' + m.name;
  putSlide(d.getElementById('cv'), s, ST.step);
  putSlide(d.getElementById('nv'), nx || null, 0);
  d.getElementById('nm').textContent = nx ? '다음 장: ' + (nx.h || nx.title || '') : '마지막 장이에요';
  d.getElementById('tt').textContent = s ? (s.kind === 'mcover' ? m.name : (s.h || m.name)) : '';
  d.getElementById('ps').textContent = (ST.i + 1) + ' / ' + dk.length + ' 장' + (s && s.steps ? ' . 클릭 ' + ST.step + ' / ' + s.steps : '');
  d.getElementById('nt').textContent = (s && s.n) || '(이 장은 메모가 없어요)';
  var g = m.gear.length ? m.gear.map(function(x){ return x[0] + ' (' + x[1] + ')'; }).join(' . ') : '없음';
  d.getElementById('pp').innerHTML = '<b>준비물</b> ' + esc(g) + '<br><b>준비</b> ' + esc(m.prep || '') + (m.alt ? '<br><b>대신</b> ' + esc(m.alt) : '') + '<br><b>시간</b> ' + m.time[0] + '~' + m.time[1] + '분 . ' + esc(m.ppl);
  var T = LIB.teams();
  d.getElementById('sc').innerHTML = T.map(function(t, i){ return '<span class="r-tm">' + esc(t) + ' <button data-a="s-" data-i="' + i + '">−</button><b>' + (ST.scores[i] || 0) + '</b><button data-a="s+" data-i="' + i + '">+</button></span>'; }).join('');
  var sbb = d.querySelector('[data-a="sb"]'); if(sbb) sbb.textContent = ST.sb ? '점수판 숨기기' : '점수판 보이기';
}
var F = {cat:'all', q:'', zero:false, seat:false, fav:false, tab:'mod'};
function drawPick(d){
  view = 'pick';
  var C = LIB.CATS, fv = favs();
  var list = LIB.MODS.filter(function(m){
    if(F.cat !== 'all' && m.cat !== F.cat) return false;
    if(F.zero && m.lvl !== 0) return false;
    if(F.seat && m.move !== 1) return false;
    if(F.fav && fv.indexOf(m.id) < 0) return false;
    if(F.q && (m.name + m.line + m.key).indexOf(F.q) < 0) return false; return true; });
  list.sort(function(a, b){ return (fv.indexOf(b.id) >= 0) - (fv.indexOf(a.id) >= 0); });
  var chips = '<button class="r-chip ' + (F.cat === 'all' ? 'r-on' : '') + '" data-a="cat" data-c="all">전체</button>' + Object.keys(C).map(function(k){ return '<button class="r-chip ' + (F.cat === k ? 'r-on' : '') + '" data-a="cat" data-c="' + k + '">' + esc(C[k].name) + '</button>'; }).join('');
  var body = F.tab === 'tips'
    ? '<div class="r-tips">' + LIB.TIPS.map(function(t){ return '<div class="r-tip"><b>' + esc(t[0]) + '</b><span>' + esc(t[1]) + '</span></div>'; }).join('') + '</div>'
    : '<div class="r-grid">' + list.map(function(m){ var c = C[m.cat]; var g = m.gear.length ? m.gear.map(function(x){ return x[0]; }).join(', ') : '준비물 없음';
        return '<div class="r-mc" data-a="go" data-id="' + m.id + '"><i style="background:' + c.c + '"></i><button class="r-fv ' + (fv.indexOf(m.id) >= 0 ? 'r-on' : '') + '" data-a="fav" data-id="' + m.id + '">★</button><b>' + esc(m.name) + '</b><p>' + esc(m.line) + '</p><small>' + esc(c.name) + ' . ' + m.time[0] + '~' + m.time[1] + '분 . ' + esc(m.ppl) + ' . ' + LIB.MOVE[m.move] + '<br>' + esc(g) + '</small></div>'; }).join('') + (list.length ? '' : '<div style="padding:20px">맞는 활동이 없어요. 거르기를 바꿔 보세요.</div>') + '</div>';
  d.body.innerHTML = '<div class="r-pick"><div class="r-ptop"><b>🎲 레크 고르기</b><span class="r-sp"></span><button class="r-btn ' + (F.tab === 'mod' ? 'r-o' : '') + '" data-a="tab" data-c="mod">활동 ' + LIB.MODS.length + '</button><button class="r-btn ' + (F.tab === 'tips' ? 'r-o' : '') + '" data-a="tab" data-c="tips">진행 요령</button><button class="r-btn r-k" data-a="close">닫기 . 교안으로</button></div>' +
    (F.tab === 'mod' ? '<div class="r-flt">' + chips + '<span style="width:10px"></span><button class="r-chip ' + (F.zero ? 'r-on' : '') + '" data-a="zero">준비물 없음</button><button class="r-chip ' + (F.seat ? 'r-on' : '') + '" data-a="seat">자리에서</button><button class="r-chip ' + (F.fav ? 'r-on' : '') + '" data-a="favf">★ 즐겨찾기</button><input id="q" placeholder="찾기" value="' + esc(F.q) + '"></div>' : '') + body + '</div>';
  var q = d.getElementById('q'); if(q){ q.addEventListener('input', function(){ F.q = q.value.trim(); var p = q.selectionStart; drawPick(d); var q2 = d.getElementById('q'); q2.focus(); q2.setSelectionRange(p, p); }); }
}
function drawPin(msg){
  var d = ensureIfr(); view = 'pin';
  d.body.innerHTML = '<div class="r-pin"><div class="r-bx"><div style="font-size:44px">🎲</div><b style="font-size:20px">레크 열기</b><div style="color:#6B6A66">강사 PIN을 넣어 주세요</div><input id="pi" type="password" inputmode="numeric" autocomplete="off"><div class="r-er" id="er">' + esc(msg || '') + '</div><button class="r-btn r-o" id="go">열기</button><button class="r-btn" id="cx">닫기</button></div></div>';
  var pi = d.getElementById('pi'); pi.focus();
  var go = async function(){ var p = pi.value.trim(); if(!p) return; d.getElementById('er').textContent = '확인 중...';
    try{ var t = await rpc('admin_login', {p_pin:p}); pi.value = ''; if(!t){ d.getElementById('er').textContent = 'PIN이 맞지 않아요'; return; }
      sessionStorage.setItem('rec_tok', t); var k = await rpc('sp_teacher_key', {p_token:t, p_mat:'tb-lib'}); if(!k){ d.getElementById('er').textContent = '열 수 없어요'; return; }
      d.body.innerHTML = '<div class="r-msg">레크를 불러오는 중이에요</div>'; await loadLib(k); ST.open = true; view = ''; pushSt(); draw();
    }catch(e){ d.getElementById('er').textContent = String(e).indexOf('too_many') >= 0 ? '여러 번 틀려서 10분 동안 잠겼어요' : '연결이 안 돼요'; } };
  d.getElementById('go').onclick = go; pi.onkeydown = function(e){ if(e.key === 'Enter') go(); };
  d.getElementById('cx').onclick = function(){ killIfr(); };
}

/* ── 조작 ── */
function onBtn(e){
  var b = e.target.closest('[data-a]'); if(!b) return; e.stopPropagation();
  var a = b.dataset.a, d = D();
  if(a === 'fav'){ var f = favs(), id = b.dataset.id, k = f.indexOf(id); if(k >= 0) f.splice(k, 1); else f.push(id); setFavs(f); drawPick(d); return; }
  if(a === 'cat'){ F.cat = b.dataset.c; drawPick(d); return; }
  if(a === 'zero'){ F.zero = !F.zero; drawPick(d); return; }
  if(a === 'seat'){ F.seat = !F.seat; drawPick(d); return; }
  if(a === 'favf'){ F.fav = !F.fav; drawPick(d); return; }
  if(a === 'tab'){ F.tab = b.dataset.c; drawPick(d); return; }
  if(a === 'close'){ ST.open = false; ST.mod = null; pushSt(); draw(); return; }
  if(a === 'go'){ ST.mod = b.dataset.id; ST.i = 0; ST.step = 0; view = ''; pushSt(); draw(); return; }
  if(a === 'pick'){ ST.mod = null; view = ''; pushSt(); draw(); return; }
  if(a === 'stage'){ presMode = false; view = ''; draw(); return; }
  if(a === 'pres'){ presMode = true; view = ''; draw(); return; }
  if(a === 'fs'){ try{ if(document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); }catch(x){} return; }
  if(a === 'end'){ ST.open = false; ST.mod = null; ST.sb = false; pushSt(); draw(); return; }
  if(a === 'sb'){ ST.sb = !ST.sb; pushSt(); draw(); return; }
  if(a === 's+' || a === 's-'){ var i = +b.dataset.i; ST.scores[i] = (ST.scores[i] || 0) + (a === 's+' ? 1 : -1); saveSt(); pushSt(); draw(); return; }
  if(a === 'tm+' || a === 'tm-'){ ST.teamN = Math.max(2, Math.min(12, ST.teamN + (a === 'tm+' ? 1 : -1))); saveSt(); pushSt(); draw(); return; }
  if(a === 'rs'){ ST.scores = []; saveSt(); pushSt(); draw(); return; }
  if(a === 'nf'){ var cur = 17; try{ cur = +(localStorage.getItem('rec_nf') || 17); }catch(x){} cur = cur >= 25 ? 15 : cur + 2; try{ localStorage.setItem('rec_nf', cur); }catch(x){} d.body.style.setProperty('--nf', cur + 'px'); return; }
  if(a === 'next' || a === 'prev'){ send(a); return; }
}
function onKey(e){
  if(!ST.open || !ST.mod) return;
  if(e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if(['ArrowRight','ArrowDown','PageDown',' ','Enter'].indexOf(e.key) >= 0){ e.preventDefault(); send('next'); }
  else if(['ArrowLeft','ArrowUp','PageUp','Backspace'].indexOf(e.key) >= 0){ e.preventDefault(); send('prev'); }
  else if(e.key === 'Escape' && isCtl){ ST.open = false; ST.mod = null; pushSt(); draw(); }
}
function send(c){ if(isCtl) step(c); else post({t:'cmd', c:c, to:ST.ctl}); }
function step(c){
  var dk = deck(); if(!dk.length) return; var s = dk[ST.i];
  if(c === 'next'){ if(s && ST.step < s.steps) ST.step++; else if(ST.i < dk.length - 1){ ST.i++; ST.step = 0; } }
  else { if(ST.step > 0) ST.step--; else if(ST.i > 0){ ST.i--; ST.step = dk[ST.i].steps; } }
  pushSt(); draw();
}
function pushSt(){ ST.ctl = ME; post({t:'st', st:ST}); }

async function takeCtl(){
  isCtl = true; ST.ctl = ME; presMode = !document.fullscreenElement;
  post({t:'ctl', id:ME});
  if(!LIB){
    ensureIfr().body.innerHTML = '<div class="r-msg">확인 중이에요</div>';
    var k = await getKey();
    if(!k){ drawPin(); return; }
    try{ await loadLib(k); }catch(e){ drawPin('불러오지 못했어요. 다시 해 주세요'); return; }
  }
  ST.open = true; if(!ST.mod) view = ''; pushSt(); draw();
}

/* ── 다른 창과 맞추기 ── */
if(bc) bc.onmessage = function(ev){ var m = ev.data || {};
  if(m.t === 'hello'){ if(isCtl){ if(libCode) post({t:'lib', code:libCode}); pushSt(); } }
  else if(m.t === 'lib'){ if(!LIB){ try{ useLib(m.code); }catch(e){} if(ST.open) { view = ''; draw(); } } }
  else if(m.t === 'ctl'){ if(m.id !== ME) isCtl = false; }
  else if(m.t === 'st'){ if(m.st.ctl === ME) return; if(isCtl && m.st.ctl !== ME) isCtl = false;
    var wasMod = ST.mod; ST = m.st; if(wasMod !== ST.mod) view = view === 'stage' ? 'stage' : ''; draw(); }
  else if(m.t === 'cmd'){ if(isCtl && (!m.to || m.to === ME)) step(m.c); }
};
post({t:'hello'});
})();
