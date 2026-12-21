/* 레크 추가 파일 (rec addon) — 어느 HTML 교안에나 <script src=".../quiz-live/rec/addon.js"></script> 한 줄로 붙는다.
   - 교안 엔진은 건드리지 않고 지금 화면 위에 iframe을 덮어 레크 활동을 띄운다.
   - 활동 내용은 암호화(rec/data.txt). 강사 통행증(PIN)이 있어야 열린다.
   - 교안이 연 창(수강생 화면.발표자 보기)에도 자동으로 붙고 BroadcastChannel로 함께 움직인다. */
(function(){
'use strict';
if(document.__rec) return; document.__rec = 1;
var BASE = window.__REC_BASE || 'https://eunhacheol88-png.github.io/quiz-live/rec/';
var VER = '5';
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
"@font-face{font-family:'Paperlogy';src:url('https://cdn.jsdelivr.net/gh/projectnoonnu/2408-3@1.0/Paperlogy-4Regular.woff2') format('woff2');font-weight:400;font-display:swap}",
"@font-face{font-family:'Paperlogy';src:url('https://cdn.jsdelivr.net/gh/projectnoonnu/2408-3@1.0/Paperlogy-6SemiBold.woff2') format('woff2');font-weight:600;font-display:swap}",
"@font-face{font-family:'Paperlogy';src:url('https://cdn.jsdelivr.net/gh/projectnoonnu/2408-3@1.0/Paperlogy-8ExtraBold.woff2') format('woff2');font-weight:800;font-display:swap}",
'*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:#111;font-family:Paperlogy,"Pretendard Variable",Pretendard,"Malgun Gothic",sans-serif;color:#1C1C1E;word-break:keep-all;letter-spacing:-.2px}',
'.r-box{position:absolute;overflow:hidden;background:#111}.r-box>.r-stg{position:absolute;left:0;top:0;width:1600px;height:900px;transform-origin:0 0;overflow:hidden;background:#fff}',
'.r-rsb{position:absolute;left:0;right:0;bottom:0;min-height:86px;background:rgba(255,255,255,.96);border-top:1px solid #E0E2E8;display:flex;align-items:center;gap:12px;padding:12px 26px;z-index:40;box-shadow:0 -8px 24px rgba(5,0,56,.06)}.r-rsb .r-lb{color:#4262FF;font-weight:800;font-size:20px;letter-spacing:3px}.r-rsb .r-ts{flex:1;display:grid;gap:10px}.r-rsb.r-many .r-t{font-size:18px;padding:4px 14px}.r-rsb.r-many .r-t b{font-size:22px}.r-rsb .r-t{justify-content:space-between;min-width:0;white-space:nowrap;background:#F7F8FA;border:1px solid #E0E2E8;border-radius:999px;padding:6px 18px;font-size:24px;font-weight:600;display:flex;gap:10px;align-items:center}.r-rsb .r-t b{color:#1C1C1E;font-size:30px;font-weight:800}',
'.r-pres{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1.55fr) minmax(320px,1fr);grid-template-rows:auto minmax(0,1fr) auto;background:#F7F8FA}',
'.r-ptop{grid-column:1/3;display:flex;align-items:center;gap:8px;padding:10px 16px;background:#fff;border-bottom:1px solid #E0E2E8;flex-wrap:wrap}.r-ptop b{font-size:17px;font-weight:800}.r-ptop .r-sp{flex:1}',
'.r-btn{font:inherit;font-weight:600;font-size:14px;height:40px;padding:0 16px;border-radius:999px;border:1px solid #E0E2E8;background:#fff;color:#1C1C1E;cursor:pointer;transition:background .15s}.r-btn:hover{background:#F7F8FA}.r-btn.r-o,.r-btn.r-k{background:#1C1C1E;color:#fff;border-color:#1C1C1E}.r-btn.r-o:hover,.r-btn.r-k:hover{background:#2C2C34}.r-btn.r-y{background:#FFD02F;border-color:#FFD02F}',
'.r-left{position:relative;padding:14px;display:flex;flex-direction:column;gap:12px;min-height:0}.r-cur{position:relative;flex:1;min-height:0;border:1px solid #E0E2E8;border-radius:16px;overflow:hidden;cursor:pointer;box-shadow:0 12px 32px -4px rgba(5,0,56,.10)}.r-nxt{position:relative;height:22%;min-height:90px;display:flex;gap:12px}.r-nxt .r-box2{position:relative;flex:0 0 auto;aspect-ratio:16/9;height:100%;border:1px solid #E0E2E8;border-radius:12px;overflow:hidden}.r-nxt .r-meta{font-size:14px;color:#6B6F7E;align-self:center}',
'.r-right{padding:14px 16px 14px 4px;overflow:auto;min-height:0}.r-ttl{font-size:22px;font-weight:800;margin:4px 0 2px}.r-pos{font-size:13px;color:#6B6F7E;margin-bottom:12px}.r-note{white-space:pre-wrap;background:#fff;border:1px solid #E0E2E8;border-radius:16px;padding:14px 16px;font-size:var(--nf,17px);line-height:1.65;margin-bottom:12px;box-shadow:0 1px 2px rgba(5,0,56,.04)}.r-prep{background:#FFF8E0;border-radius:16px;padding:12px 14px;font-size:14px;line-height:1.6;margin-bottom:12px}',
'.r-pbot{grid-column:1/3;display:flex;gap:8px;align-items:center;padding:10px 16px;background:#fff;border-top:1px solid #E0E2E8;flex-wrap:wrap}.r-sc{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.r-sc .r-tm{display:flex;align-items:center;gap:4px;background:#F7F8FA;border:1px solid #E0E2E8;border-radius:999px;padding:3px 6px 3px 12px;font-weight:600;font-size:14px}.r-sc .r-tm button{width:28px;height:28px;border-radius:50%;border:1px solid #E0E2E8;background:#fff;font-weight:800;cursor:pointer}.r-sc .r-tm b{min-width:22px;text-align:center;color:#4262FF;font-weight:800}',
'.r-pick{position:absolute;inset:0;background:#F7F8FA;display:flex;flex-direction:column}.r-pick .r-ptop{grid-column:auto}.r-flt{display:flex;gap:6px;flex-wrap:wrap;padding:12px 16px;border-bottom:1px solid #E0E2E8;background:#fff;align-items:center}.r-chip{font:inherit;font-weight:600;font-size:13px;height:34px;padding:0 14px;border-radius:999px;border:1px solid #E0E2E8;background:#fff;cursor:pointer}.r-chip.r-on{background:#1C1C1E;color:#fff;border-color:#1C1C1E}.r-flt input{font:inherit;font-size:14px;height:34px;padding:0 14px;border-radius:999px;border:1px solid #E0E2E8;background:#F7F8FA;min-width:180px;outline:none}.r-flt input:focus{border-color:#4262FF}',
'.r-grid{flex:1;overflow:auto;padding:16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;align-content:start;grid-auto-rows:max-content}.r-mc{position:relative;background:#fff;border:1px solid #E0E2E8;border-radius:16px;overflow:hidden;cursor:pointer;box-shadow:0 4px 12px rgba(5,0,56,.06);transition:transform .15s,box-shadow .15s}.r-mc:hover{transform:translateY(-2px);box-shadow:0 12px 32px -4px rgba(5,0,56,.12)}.r-mc .r-th{height:120px;display:flex;align-items:center;justify-content:center;overflow:hidden;border-bottom:1px solid #E0E2E8}.r-mc .r-th img{width:100%;height:100%;object-fit:cover}.r-mc .r-th span{font-size:28px;font-weight:800;letter-spacing:-1px}.r-mc .r-bd{padding:12px 14px 14px}.r-mc b{display:block;font-size:17px;font-weight:800;margin-bottom:4px}.r-mc p{margin:0 0 8px;font-size:13.5px;color:#555A6A;line-height:1.5}.r-mc small{font-size:12px;color:#8E91A0;line-height:1.5}.r-mc .r-fv{position:absolute;right:8px;top:8px;width:32px;height:32px;border-radius:50%;border:0;background:rgba(255,255,255,.92);font-size:16px;cursor:pointer;color:#C7CAD5;box-shadow:0 1px 2px rgba(5,0,56,.08)}.r-mc .r-fv.r-on{color:#FCB900}',
'.r-tips{flex:1;overflow:auto;padding:16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;align-content:start}.r-tip{background:#fff;border:1px solid #E0E2E8;border-radius:16px;padding:14px 16px}.r-tip b{display:block;font-size:16px;font-weight:800;margin-bottom:6px;color:#4262FF}.r-tip span{font-size:14.5px;line-height:1.6;color:#2C2C34}',
'.r-pin{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(28,28,30,.72);backdrop-filter:blur(6px)}.r-pin .r-bx{background:#fff;border-radius:28px;padding:32px 28px;width:min(380px,92vw);text-align:center;display:flex;flex-direction:column;gap:12px;box-shadow:0 16px 48px -8px rgba(5,0,56,.2)}.r-pin input{font:inherit;font-size:24px;height:56px;border:1px solid #C7CAD5;border-radius:12px;text-align:center;letter-spacing:8px;outline:none}.r-pin input:focus{border:2px solid #4262FF}.r-pin .r-er{color:#E5484D;font-weight:600;min-height:20px;font-size:14px}',
'.r-hbar{position:absolute;left:50%;bottom:0;transform:translate(-50%,100%);display:flex;gap:8px;padding:10px;background:#fff;border-radius:16px 16px 0 0;box-shadow:0 -8px 24px rgba(5,0,56,.12);transition:transform .25s;z-index:50}.r-hz{position:absolute;left:0;right:0;bottom:0;height:70px;z-index:49}.r-hz:hover+.r-hbar,.r-hbar:hover{transform:translate(-50%,0)}',
'.r-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font-size:20px;font-weight:600}'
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
function sbHTML(){ if(!ST.sb || !LIB) return ''; var T = LIB.teams(); var n = T.length, mx = n > 12 ? 8 : 6, c = Math.max(1, Math.ceil(n / Math.ceil(n / mx))); return '<div class="r-rsb' + (n > 6 ? ' r-many' : '') + '"><span class="r-lb">SCORE</span><div class="r-ts" style="grid-template-columns:repeat(' + c + ',minmax(0,1fr))">' + T.map(function(t, i){ return '<span class="r-t">' + esc(t) + '<b>' + (ST.scores[i] || 0) + '</b></span>'; }).join('') + '</div></div>'; }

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
        var im = LIB.IMG && LIB.IMG[m.id]; return '<div class="r-mc" data-a="go" data-id="' + m.id + '"><div class="r-th" style="background:color-mix(in srgb,' + c.c + ' 14%,#fff);color:' + c.c + '">' + (im ? '<img loading="lazy" src="' + im + '">' : '<span>' + esc(m.key) + '</span>') + '</div><button class="r-fv ' + (fv.indexOf(m.id) >= 0 ? 'r-on' : '') + '" data-a="fav" data-id="' + m.id + '">★</button><div class="r-bd"><b>' + esc(m.name) + '</b><p>' + esc(m.line) + '</p><small>' + esc(c.name) + ' . ' + m.time[0] + '~' + m.time[1] + '분 . ' + esc(m.ppl) + ' . ' + LIB.MOVE[m.move] + '<br>' + esc(g) + '</small></div></div>'; }).join('') + (list.length ? '' : '<div style="padding:20px">맞는 활동이 없어요. 거르기를 바꿔 보세요.</div>') + '</div>';
  d.body.innerHTML = '<div class="r-pick"><div class="r-ptop"><b>🎲 레크 고르기</b><span class="r-sp"></span><button class="r-btn ' + (F.tab === 'mod' ? 'r-o' : '') + '" data-a="tab" data-c="mod">활동 ' + LIB.MODS.length + '</button><button class="r-btn ' + (F.tab === 'tips' ? 'r-o' : '') + '" data-a="tab" data-c="tips">진행 요령</button><button class="r-btn" data-a="bingo">📱 실시간 빙고</button><button class="r-btn" data-a="tools">🧰 버저.돌림판.사다리.경매</button><button class="r-btn r-k" data-a="close">닫기 . 교안으로</button></div>' +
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
  if(a === 'tools'){ try{ var tk2 = sessionStorage.getItem('rec_tok') || tokens()[0]; if(tk2) sessionStorage.setItem('cl_tok', tk2); }catch(e){} window.open('https://eunhacheol88-png.github.io/quiz-live/rectools/teacher/', 'rec_tools'); return; }
  if(a === 'bingo'){ try{ var tk = sessionStorage.getItem('rec_tok') || tokens()[0]; if(tk) sessionStorage.setItem('cl_tok', tk); }catch(e){} window.open('https://eunhacheol88-png.github.io/quiz-live/bingo/teacher/', 'rec_bingo'); return; }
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
