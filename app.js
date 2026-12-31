(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view'), esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = s => esc(s).replace(/_\{([^}]*)\}/g, '<sub>$1</sub>').replace(/\^\{([^}]*)\}/g, '<sup>$1</sup>')
  .replace(/\[\[(.+?)\/\/(.+?)\]\]/g, '<span class="fr"><i>$1</i><i>$2</i></span>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
let C, Q, CZ, T, TOPIC, SEC, scrolls = {}, current = '', offline = null, waiting = null, timer = null, shownAt = 0;
const D = () => Store.data, exam = () => Store.get('exam_date', C.config.exam_date_default), flagged = () => Store.get('flagged', {}), marks = () => Store.get('bookmarks', {}), learned = () => Store.get('learned', {});
const secOf = t => t.slice(0, 5), topicsWith = list => [...new Set(list.flatMap(x => x.topics || [x.topic]))].sort();
const toggle = (key, id) => { const m = { ...Store.get(key, {}) }; if (m[id]) delete m[id]; else m[id] = Date.now(); Store.set(key, m); return !!m[id]; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const src = s => s.kind === 'law' ? `${s.law} ${s.article}(${s.title}), ${s.effective} 시행` : s.note;
const srcList = l => `<p class="sub">근거: ${l.map(s => esc(src(s))).join('<br>')}</p>`;
const openAttempt = () => D().attempts.filter(a => !a.submitted && !a.dropped).sort((a, b) => b.started - a.started)[0];
const due = () => Logic.dueItems(D().answers.filter(a => a.overrides || Q.has(a.item) || CZ.has(a.item)), exam(), Date.now()).filter(d => !flagged()[d.id]);

const pack = () => Store.get('past_pack', null);
const fig = q => q.figure ? `<img class="fig" src="${esc(q.figure)}" alt="문제의 그림 또는 표">` : '';
// 기출은 앱 파일에 없고, 사용자가 기기마다 가져온 자료에서 읽어 문제 목록에 더한다
function usePack() {
  C.questions = C.questions.filter(q => q.origin !== 'past');
  if (pack()) { const e = Logic.packError(pack(), TOPIC, T); if (e) console.warn(e); else C.questions.push(...pack().questions); }
  Q = new Map(C.questions.map(q => [q.id, q]));
}

// ---------- 기출 자동 업데이트 ----------
// 앱과 같은 주소의 past.enc(암호문)를 받아 이 기기에서 푼다. 암호 자체는 저장하지 않고, 꺼내 볼 수 없는 키로 바꿔 이 기기에만 둔다.
// past.meta.json: { version, size, sha256 }. past.enc: 'GSP1' + salt 16 + iv 12 + AES-256-GCM(gzip(기출 JSON)). 만드는 쪽은 scripts/seal.js
const canSync = () => !window.__CONTENT__ && !!window.crypto?.subtle && 'DecompressionStream' in window;
const sync = () => Store.get('past_sync', null);
const BADKEY = '암호가 맞지 않습니다. 설정에서 암호를 다시 넣어 주세요.', LATER = '새 기출을 받지 못했습니다. 있던 기출은 그대로이고, 다음에 앱을 열 때 다시 확인합니다.';
let syncing = null, packLater = false, packNew = 0;
const cleanPass = t => t.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
const passKey = t => crypto.subtle.importKey('raw', new TextEncoder().encode(cleanPass(t)), 'HKDF', false, ['deriveKey']);
async function unseal(buf, key) {
  const u = new Uint8Array(buf), head = u.slice(0, 32); if (u.length < 48 || new TextDecoder().decode(u.slice(0, 4)) !== 'GSP1') throw new Error('형식');
  const k = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: u.slice(4, 20), info: new TextEncoder().encode('gas-study past') }, key, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const z = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(20, 32), additionalData: head }, k, u.slice(32));
  return JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
// 돌려주는 값: { state: 'new' | 'same' | 'error', text }. 실패하면 있던 자료를 그대로 둔다.
function syncPack(key = sync()?.key) {
  if (!canSync() || !key) return Promise.resolve(null);
  return syncing ||= (async () => {
    const first = sync()?.key !== key, s = first ? { key } : sync(), now = pack();
    const end = async (state, text, more = {}) => {
      if (!first && sync()?.key !== key) return null;   // 받는 사이에 연결을 해제했거나 암호를 바꿈
      if (!first || state !== 'error') await Store.set('past_sync', { ...s, ...more, checked: Date.now(), error: state === 'error' ? text : null });
      return { state, text };
    };
    const get = async f => { const r = await fetch(f, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(f + ' ' + r.status); return r; };
    try {
      const m = await (await get('./past.meta.json')).json();
      if (!first && (m.sha256 === s.seen || m.version === now?.version)) return end('same', '기출이 최신입니다.');
      const buf = await (await get('./past.enc?' + String(m.sha256).slice(0, 12))).arrayBuffer(), sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(x => x.toString(16).padStart(2, '0')).join('');
      if (sum !== m.sha256) return end('error', LATER);   // 덜 받았거나 배포 중이라 파일이 섞임
      let p; try { p = await unseal(buf, key); } catch { return end('error', BADKEY); }
      const x = Logic.packError(p, TOPIC, T) || (p.version !== m.version && LATER); if (x) return end('error', x);
      const seen = { seen: m.sha256 };
      if (now && p.version === now.version) return end('same', '기출이 최신입니다.', seen);
      if (now && (p.made || 0) < (now.made || 0)) return end('same', '이 기기의 기출이 더 새것이라 그대로 두었습니다.', seen);
      if (!first && sync()?.key !== key) return null;
      try { await Store.replace('past_pack', p); } catch { return end('error', '저장 공간이 모자라 새 기출을 넣지 못했습니다.'); }
      packNew = p.questions.length; packLater = true; if (current.split('/')[0] !== 'run') { usePack(); packLater = false; }   // 풀이 중이면 화면을 옮길 때 바꾼다
      return end('new', `기출을 새 버전으로 바꾸었습니다. (${p.questions.length}문제)`, seen);
    } catch { return end('error', LATER); }
  })().finally(() => { syncing = null; });
}
async function autoSync() {
  const s = sync(); if (!s || !navigator.onLine || Date.now() - (s.checked || 0) < (s.error ? 6e4 : 6e5)) return;
  const r = await syncPack(); if (r && ['', 'home'].includes(current)) home();
}

function ask(text, yes, cls = 'main') {
  return new Promise(ok => {
    const d = document.createElement('dialog');
    d.innerHTML = `<p>${esc(text)}</p><div class="row"><button value="n">취소</button><button class="${cls}" value="y">${esc(yes)}</button></div>`;
    document.body.append(d); d.addEventListener('click', e => { if (e.target.value) d.close(e.target.value); });
    d.addEventListener('close', () => { d.remove(); ok(d.returnValue === 'y'); }); d.showModal();
  });
}
const say = (text, ok) => { const n = $('#msg'); if (n) n.innerHTML = `<div class="note ${ok ? 'ok' : ''}" role="status">${esc(text)}</div>`; };

// ---------- 홈 ----------
function home() {
  const left = Logic.dayNum(exam()) - Logic.dayNum(Logic.dayKey(Date.now())), d = due(), open = openAttempt();
  const last = D().attempts.filter(a => a.submitted && a.kind === 'q').sort((a, b) => b.submitted - a.submitted)[0];
  const exp = Store.get('last_export', 0), first = D().answers.reduce((m, a) => Math.min(m, a.at), Infinity), old = D().answers.length && Date.now() - Math.max(exp, first) > 7 * 864e5;
  const L = learned(), rows = C.taxonomy.map(s => { const ts = C.theory.filter(t => t.topic.startsWith(s.id)), n = ts.filter(t => L[t.id]).length; return ts.length ? `<div class="prog"><span>${esc(s.name)}</span><span class="sub">${n}/${ts.length}</span><div class="bar"><i style="width:${pct(n, ts.length)}%"></i></div></div>` : `<div class="prog"><span class="sub">${esc(s.name)}</span><span class="sub">준비 중</span></div>`; }).join('');
  view.innerHTML = `<div class="head"><h1>가스기사 필기</h1><a class="btn icon" href="#settings" aria-label="설정">⚙</a></div>
  ${waiting ? `<div class="note">새 버전을 받아 두었습니다. <button id="apply">지금 적용</button></div>` : ''}
  ${packNew ? `<div class="note ok" id="pnew">기출을 새 버전으로 바꾸었습니다. (${packNew}문제) 풀이 기록은 그대로입니다.</div>` : ''}
  ${sync()?.error === BADKEY ? `<div class="note" id="perr">기출 자동 업데이트: ${esc(sync().error)} <a href="#settings">설정 열기</a></div>` : ''}
  ${old ? `<div class="note">마지막 백업 후 7일이 지났습니다. <a href="#settings">기록 내보내기</a></div>` : ''}
  <div class="stats"><div class="card"><div class="sub">${Store.get('exam_date') ? '시험까지' : '시험까지 (가정일)'}</div><div class="big">${left > 0 ? 'D-' + left : left === 0 ? 'D-day' : '종료'}</div><a href="#settings" class="sub">${exam()}</a></div>
  <div class="card"><div class="sub">오늘 복습</div><div class="big">${d.length}</div><a href="#review" class="sub">복습 보기</a></div>
  <div class="card"><div class="sub">최근 점수</div><div class="big">${last ? pct(last.score, last.items.length) + '점' : '–'}</div>${last ? `<a href="#result/${last.id}" class="sub">결과 보기</a>` : '<span class="sub">아직 풀이 없음</span>'}</div></div>
  ${open ? `<a class="btn main" style="width:100%;margin-bottom:12px" href="#run/${open.id}">풀던 ${open.mock ? '모의고사' : open.kind === 'q' ? '문제' : '빈칸'} 이어하기 (${Object.keys(open.sel).length}/${open.items.length})</a>` : ''}
  <div class="row"><a class="btn ${open ? '' : 'main'}" href="#theory">이론 보기</a><a class="btn" href="#cloze">빈칸 채우기</a><a class="btn" href="#quiz">문제 풀기</a></div>
  <h2>이론 진도</h2><div class="card">${rows}</div>
  <p class="sub" id="off">${offText()}</p><p class="sub">지금 들어 있는 단원: ${[...new Set(C.theory.map(t => secOf(t.topic)))].map(s => esc(SEC.get(s))).join(', ')}. 예상문제는 직접 만들었습니다.${pack() ? ' ' + esc(pack().name) + ' ' + pack().questions.length + '문제가 들어 있습니다.' : ''}</p>`;
  $('#apply')?.addEventListener('click', () => { waiting.postMessage('apply'); });
}
const offText = () => offline === true ? '✓ 오프라인 준비 완료' : offline === false ? '오프라인 자료를 받는 중입니다. 인터넷 연결을 유지해 주세요.' : '이 화면에서는 오프라인 저장을 쓸 수 없습니다.';

// ---------- 이론 ----------
function theory(id) {
  const L = learned(), B = marks(), t = T.get(id);
  const list = q => {
    const hit = x => !q || JSON.stringify([x.title, x.summary, x.body, x.formulas, x.table, x.cautions, (x.figures || []).map(f => [f.title, f.cap]), TOPIC.get(x.topic)]).toLowerCase().includes(q);
    const h = topicsWith(C.theory).map(tp => { const l = C.theory.filter(x => x.topic === tp && hit(x)); return l.length ? `<h3>${esc(TOPIC.get(tp))}</h3><ul class="list">${l.map(x => `<li><a href="#theory/${x.id}" ${x.id === id ? 'aria-current="true"' : ''}><span>${B[x.id] ? '★ ' : ''}${esc(x.title)}</span>${L[x.id] ? '<span class="done">✓ 완료</span>' : ''}</a></li>`).join('')}</ul>` : ''; }).join('');
    return h || '<p>찾는 내용이 없습니다.</p>';
  };
  view.innerHTML = `<div class="split wide ${t ? 'detail' : 'index'}"><div class="side"><h1>이론</h1><input type="search" id="q" placeholder="이론 검색" aria-label="이론 검색"><div id="tl">${list('')}</div></div><article class="body theory">${t ? detail(t, L, B) : '<p class="sub">왼쪽에서 주제를 고르세요.</p>'}</article></div>`;
  $('#q').addEventListener('input', e => { $('#tl').innerHTML = list(e.target.value.trim().toLowerCase()); });
  if (!t) return;
  $('#mark').onclick = e => { const on = toggle('bookmarks', id); e.target.textContent = on ? '★' : '☆'; e.target.setAttribute('aria-pressed', on); };
  $('#learn').onclick = e => { const on = toggle('learned', id); e.target.textContent = on ? '✓ 학습완료' : '학습완료로 표시'; };
  $$('[data-go]').forEach(b => b.onclick = () => b.dataset.go === 'q' ? startQ({ topics: [t.topic], count: 10, mode: 'smart' }) : startC({ topics: [t.topic], count: 10, level: 'easy' }));
}
function detail(t, L, B) {
  const nq = C.questions.filter(q => q.topics.includes(t.topic)).length, nc = C.clozes.filter(c => c.topic === t.topic).length;
  return `<a class="only-list" href="#theory">← 목차</a><div class="head"><h1>${esc(t.title)}</h1><button class="icon" id="mark" aria-label="북마크" aria-pressed="${!!B[t.id]}">${B[t.id] ? '★' : '☆'}</button></div>
  <p class="sub">${esc(SEC.get(secOf(t.topic)))} › ${esc(TOPIC.get(t.topic))}${t.practical ? ' <span class="chip">실기 공통</span>' : ''}</p>
  <div class="sum"><ul>${t.summary.map(s => `<li>${fmt(s)}</li>`).join('')}</ul></div>
  ${t.body.map(p => `<p>${fmt(p)}</p>`).join('')}
  ${t.table ? `<div class="tw" tabindex="0"><table><thead><tr>${t.table.head.map(h => `<th>${fmt(h)}</th>`).join('')}</tr></thead><tbody>${t.table.rows.map(r => `<tr>${r.map(c => `<td>${fmt(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
  ${(t.figures || []).map(f => `<figure class="dg"><strong>${esc(f.title)}</strong><div role="img" aria-label="${esc(f.alt)}">${f.svg}</div><figcaption>${fmt(f.cap)}</figcaption></figure>`).join('')}
  ${t.formulas ? `<h2>공식과 단위</h2><dl class="fm">${t.formulas.map(f => `<dt>${fmt(f.n)}</dt><dd><span class="f">${fmt(f.f)}</span><small>${fmt(f.u)}</small></dd>`).join('')}</dl>` : ''}
  ${t.examples ? `<h2>예제</h2>${t.examples.map(e => `<div class="card"><strong>${fmt(e.q)}</strong><p>${fmt(e.a)}</p></div>`).join('')}` : ''}
  ${t.cautions?.length ? `<h2>주의할 점</h2><ul>${t.cautions.map(c => `<li>${fmt(c)}</li>`).join('')}</ul>` : ''}${srcList(t.sources)}
  <div class="row"><button id="learn">${L[t.id] ? '✓ 학습완료' : '학습완료로 표시'}</button><button data-go="c" ${nc ? '' : 'disabled'}>이 주제 빈칸 ${nc}</button><button class="main" data-go="q" ${nq ? '' : 'disabled'}>이 주제 문제 ${nq}</button></div>`;
}

// ---------- 출제 설정 ----------
const seg = (name, title, opts, def) => `<fieldset class="seg"><legend>${title}</legend>${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === def ? 'checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>`;
function scope(list) {
  const ts = topicsWith(list), secs = [...new Set(ts.map(secOf))];
  return `<div class="card"><strong>범위</strong>${secs.map(s => `<label class="check"><input type="checkbox" data-sec="${s}" checked><strong>${esc(SEC.get(s))}</strong></label><div style="padding-left:16px">${ts.filter(t => secOf(t) === s).map(t => `<label class="check"><input type="checkbox" name="topic" value="${t}" checked><span>${esc(TOPIC.get(t))} <span class="sub">${list.filter(x => (x.topics || [x.topic]).includes(t)).length}</span></span></label>`).join('')}</div>`).join('')}</div>`;
}
function bindScope() {
  const sync = () => $$('[data-sec]').forEach(s => { const c = $$('[name=topic]').filter(t => secOf(t.value) === s.dataset.sec), n = c.filter(x => x.checked).length; s.checked = n === c.length; s.indeterminate = n > 0 && n < c.length; });
  $$('[data-sec]').forEach(s => s.onchange = () => $$('[name=topic]').forEach(t => { if (secOf(t.value) === s.dataset.sec) t.checked = s.checked; }));
  $$('[name=topic]').forEach(t => t.addEventListener('change', sync));
}
const picked = () => $$('[name=topic]:checked').map(x => x.value), val = n => $(`[name=${n}]:checked`).value;
function quizSet() {
  view.innerHTML = `<h1>문제 풀기</h1><div class="cols"><div>${scope(C.questions)}</div><div class="card">
  ${seg('count', '문항 수', [['10', '10'], ['20', '20'], ['40', '40']], '10')}${seg('origin', '구분', [['all', '전체'], ['past', '기출'], ['expected', '예상']], 'all')}
  ${seg('mode', '고르는 방식', [['smart', '추천 순서'], ['unseen', '안 푼 문제'], ['wrong', '오답만'], ['random', '무작위']], 'smart')}
  ${pack() ? '' : '<p class="sub">기출을 풀려면 <a href="#settings">설정</a>의 기출 자동 업데이트에 암호를 한 번 넣으세요.</p>'}<p class="sub">추천 순서는 복습할 문제, 안 푼 문제, 오래전에 푼 문제 순입니다.</p><div id="msg"></div><button class="main" id="go" style="width:100%">시작</button></div></div>
  <div class="card"><strong>모의고사 80문항</strong><p class="sub">4과목을 20문항씩 ${C.config.mock.minutes}분 동안 풉니다. 앱을 나가도 시간은 계속 흐르고, 시간이 끝나면 자동으로 채점합니다. 답하지 않은 문제는 오답입니다. ${pack() ? '예상문제와 기출을 섞어 냅니다.' : '지금은 모두 직접 만든 예상문제입니다.'}</p><div id="mmsg"></div><button class="main" id="mock" style="width:100%">모의고사 시작</button>
  ${mocks().length ? `<h3>지난 모의고사</h3><ul class="list">${mocks().slice(0, 10).map(a => { const j = Logic.judgeMock(a.sub, C.config.mock); return `<li><a href="#result/${a.id}"><span>${Logic.dayKey(a.submitted)} · 평균 ${num(j.average)}점</span><span class="${j.pass ? 'ok-t' : 'no-t'}">${j.pass ? '합격' : '불합격'}</span></a></li>`; }).join('')}</ul>` : ''}</div>`;
  $('#mock').onclick = startMock; bindScope(); $('#go').onclick = () => startQ({ topics: picked(), count: +val('count'), origin: val('origin'), mode: val('mode') });
}
const mocks = () => D().attempts.filter(a => a.mock && a.submitted).sort((a, b) => b.submitted - a.submitted);
const num = x => String(Math.round(x * 10) / 10), subName = s => C.taxonomy.find(x => x.id === s).name;
function startMock() {
  const used = {}; D().attempts.filter(a => a.mock).forEach(a => a.items.forEach(i => { used[i.id] = Math.max(used[i.id] || 0, a.started); }));
  const r = Logic.pickMock(C.questions, C.config.mock.plan, { used, flagged: flagged() });
  if (r.lack.length) { $('#mmsg').innerHTML = `<div class="note" role="status">문항이 부족해 시작할 수 없습니다. ${r.lack.map(l => `${esc(SEC.get(l.section))} ${l.have}/${l.need}`).join(', ')}</div>`; return; }
  return begin('q', r, { count: r.items.length }, { mock: 1 });
}
function clozeSet() {
  view.innerHTML = `<h1>빈칸 채우기</h1><div class="cols"><div>${scope(C.clozes)}</div><div class="card">${seg('count', '문장 수', [['5', '5'], ['10', '10'], ['20', '20']], '10')}
  ${seg('level', '난이도', [['easy', '초급<br>고르기'], ['mid', '중급<br>1칸 쓰기'], ['hard', '고급<br>2~3칸 쓰기']], 'easy')}<div id="msg"></div><button class="main" id="go" style="width:100%">시작</button></div></div>`;
  bindScope(); $('#go').onclick = () => startC({ topics: picked(), count: +val('count'), level: val('level') });
}
async function begin(kind, r, opt, extra) {
  if (!r.items.length) return say(opt.mode === 'wrong' ? '이 범위에는 틀린 문제가 없습니다.' : opt.mode === 'unseen' ? '이 범위의 문제를 모두 풀었습니다.' : opt.level === 'hard' ? '이 범위에는 두 칸 이상 가릴 문장이 없습니다. 중급으로 풀거나 범위를 넓혀 주세요.' : '조건에 맞는 항목이 없습니다. 범위를 확인해 주세요.');
  const old = openAttempt();
  if (old) { if (!await ask((old.mock ? '풀던 모의고사가' : '풀던 세트가') + ' 있습니다. 버리고 새로 시작할까요?', '새로 시작')) return; old.dropped = true; Store.put(old); }
  const a = { id: uid(), kind, opt, items: r.items, sel: {}, conf: {}, hold: {}, ms: {}, pos: 0, started: Date.now(), submitted: 0, short: r.items.length < opt.count ? r.available : 0 };
  if (extra) { Object.assign(a, extra); a.end = a.started + C.config.mock.minutes * 6e4; a.seen = a.started; }
  Store.put(a); location.hash = '#run/' + a.id;
}
const startQ = o => begin('q', Logic.pickQuestions(C.questions, D().answers, { ...o, flagged: flagged(), examDate: exam() }), o);
const startC = o => begin('c', Logic.pickClozes(C.clozes, D().answers, { ...o, flagged: flagged() }), o);

// ---------- 문제 풀이 ----------
function run(id) {
  const a = D().attempts.find(x => x.id === id);
  if (!a) return location.replace('#home');
  if (a.submitted) return location.replace('#result/' + id);
  const M = a.kind === 'q' ? Q : CZ, kept = a.items.filter(i => M.has(i.id));   // 업데이트로 빠진 문항은 건너뛴다
  if (!kept.length) { a.dropped = true; Store.put(a); return location.replace('#home'); }
  if (kept.length < a.items.length) { a.items.forEach(i => { if (!M.has(i.id)) delete a.sel[i.id]; }); a.items = kept; a.pos = Math.min(a.pos, kept.length - 1); Store.put(a); }
  if (a.mock && !Logic.mockTime(a, Date.now()).left) return finish(a);
  a.kind === 'q' ? runQ(a) : runC(a);
}
const spend = a => { const k = a.items[a.pos].id; a.ms[k] = (a.ms[k] || 0) + Math.min(Date.now() - shownAt, 6e5); shownAt = Date.now(); };
function runQ(a) {
  const it = a.items[a.pos], q = Q.get(it.id), n = a.items.length, nSel = Object.keys(a.sel).length; shownAt = Date.now();
  const go = p => { spend(a); a.pos = p; Store.put(a); runQ(a); scrollTo(0, 0); };
  const cells = f => a.items.map((x, i) => f && x.sub !== f ? '' : `<button data-p="${i}" class="${a.sel[x.id] != null ? 'on' : ''} ${a.hold[x.id] ? 'hold' : ''}" ${i === a.pos ? 'aria-current="true"' : ''} aria-label="${i + 1}번${a.sel[x.id] != null ? ' 답함' : ''}${a.hold[x.id] ? ' 보류' : ''}">${i + 1}</button>`).join('');
  const board = `${a.mock ? [...new Set(a.items.map(x => x.sub))].map(s => `<p class="sub">${esc(subName(s))}</p><div class="board">${cells(s)}</div>`).join('') : `<div class="board">${cells()}</div>`}<p class="sub">답한 문제 <span class="cnt">${nSel}</span>/${n}</p>`;
  view.innerHTML = `<div class="runbar"><button class="icon" id="quit" aria-label="나가기">✕</button><b>${a.pos + 1} / ${n}</b><span class="sub" id="clock"></span></div>
  ${a.short && a.pos === 0 ? `<div class="note">조건에 맞는 문제가 ${a.short}개뿐이라 ${n}문항으로 시작합니다.</div>` : ''}
  ${a.clock ? '<div class="note">기기 시계가 뒤로 바뀌어 남은 시간을 맞춰 두었습니다.</div>' : ''}
  <div class="split"><div><span class="chip">${q.origin === 'past' ? '기출' : '예상'}</span><span class="sub">${esc(a.mock ? subName(it.sub) : TOPIC.get(q.topics[0]))}</span><p class="stem">${fmt(q.stem)}</p>${fig(q)}
  ${it.order.map((o, i) => `<button class="opt" data-o="${o}" aria-pressed="${a.sel[q.id] === o}"><b>${i + 1}</b><span>${fmt(q.options[o])}</span></button>`).join('')}
  ${seg('conf', '확신도 (선택)', [['sure', '확실함'], ['unsure', '헷갈림'], ['guess', '찍음']], a.conf[q.id])}
  <div class="row"><button id="hold" aria-pressed="${!!a.hold[q.id]}">${a.hold[q.id] ? '보류 해제' : '보류 표시'}</button></div>
  <details class="only-narrow" style="margin-top:12px"><summary style="min-height:44px;padding:10px 0">번호판 (<span class="cnt">${nSel}</span>/${n})</summary>${board}</details></div><aside class="side card">${board}</aside></div>
  <div class="foot"><button id="prev" ${a.pos ? '' : 'disabled'}>이전</button>${a.pos < n - 1 ? '<button class="main" id="next">다음</button>' : ''}<button id="submit" class="${a.pos === n - 1 ? 'main' : ''}">채점</button></div>`;
  $$('.opt').forEach(b => b.onclick = () => {
    const o = +b.dataset.o; if (a.sel[q.id] === o) delete a.sel[q.id]; else a.sel[q.id] = o; Store.put(a);
    $$('.opt').forEach(x => x.setAttribute('aria-pressed', a.sel[q.id] === +x.dataset.o));
    $$('[data-p="' + a.pos + '"]').forEach(x => x.classList.toggle('on', a.sel[q.id] != null));
    $$('.cnt').forEach(x => x.textContent = Object.keys(a.sel).length);
  });
  $$('[name=conf]').forEach(r => r.onclick = () => { if (a.conf[q.id] === r.value) { delete a.conf[q.id]; r.checked = false; } else a.conf[q.id] = r.value; Store.put(a); });
  $('#hold').onclick = () => { a.hold[q.id] ? delete a.hold[q.id] : a.hold[q.id] = 1; Store.put(a); runQ(a); };
  $$('[data-p]').forEach(b => b.onclick = () => go(+b.dataset.p));
  $('#prev').onclick = () => go(a.pos - 1); $('#next')?.addEventListener('click', () => go(a.pos + 1));
  $('#quit').onclick = () => { spend(a); Store.put(a); location.hash = '#home'; };
  $('#submit').onclick = async () => {
    const miss = n - Object.keys(a.sel).length;
    if (miss === n) return ask('아직 답한 문제가 없습니다.', '계속 풀기');
    if (a.mock && !miss && !await ask('모의고사를 끝내고 채점할까요?', '채점')) return;
    if (miss && !await ask(`답하지 않은 문제가 ${miss}개 있습니다. ${a.mock ? '오답으로 처리됩니다. ' : ''}채점할까요?`, '채점')) return;
    spend(a); await finish(a);
  };
  const tick = () => {
    if (!a.mock) return study();
    const { left, back } = Logic.mockTime(a, Date.now()), s = Math.ceil(left / 1000), c = $('#clock');
    if (!left) { spend(a); return finish(a); }
    if (back) { Store.put(a); return runQ(a); }
    if (s % 10 === 0) Store.put(a);
    if (c) { c.textContent = `남은 시간 ${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; c.classList.toggle('no-t', left < 6e5); }
  };
  const study = () => { const s = Math.max(0, Math.floor((Date.now() - a.started) / 1000)), c = $('#clock'); if (c) c.textContent = `${Math.floor(s / 60)}분 ${s % 60}초`; };
  clearInterval(timer); timer = setInterval(tick, 1000); tick();
}
async function finish(a) {
  if (a.submitted) return;
  clearInterval(timer); $$('dialog').forEach(d => d.close('n'));
  const now = a.mock ? Math.min(Date.now(), a.end) : Date.now(); let score = 0; const rows = [], sub = {};
  a.submitted = now;
  for (const it of a.items) {
    const q = Q.get(it.id), c = a.sel[it.id] ?? null; if (c == null && !a.mock) continue;   // 학습 모드의 미응답은 기록하지 않는다
    const ok = Logic.gradeQuestion(q, c); if (ok) score++;
    if (a.mock) { const s = sub[it.sub] = sub[it.sub] || [0, 0]; s[1]++; if (ok) s[0]++; }
    rows.push({ id: a.id + ':' + it.id, item: it.id, kind: 'q', ver: q.version, topics: q.topics, choice: c, correct: ok, conf: a.conf[it.id] || null, ms: a.ms[it.id] || 0, at: now, attempt: a.id });
  }
  a.score = score; if (a.mock) a.sub = sub; await Store.append(rows); await Store.put(a);
  location.replace('#result/' + a.id);
}

// ---------- 빈칸 풀이 ----------
function drawCloze(c, hidden, show) {
  let h = '', p = 0;
  c.blanks.forEach((b, i) => { h += esc(c.text.slice(p, b.start)); p = b.start + b.span.length; const k = hidden.indexOf(i); h += k < 0 ? esc(b.span) : show(b, k); });
  return h + esc(c.text.slice(p));
}
function runC(a) {
  const it = a.items[a.pos], c = CZ.get(it.id), n = a.items.length, ans = a.sel[it.id], done = !!ans; shownAt = Date.now();
  const H = it.hidden.map(i => c.blanks[i]), ovr = done && D().answers.some(x => x.overrides === a.id + ':' + it.id), right = done && (ovr || ans.every((v, i) => Logic.gradeBlank(H[i], v)));
  view.innerHTML = `<div class="runbar"><button class="icon" id="quit" aria-label="나가기">✕</button><b>${a.pos + 1} / ${n}</b></div>
  ${a.short && a.pos === 0 ? `<div class="note">${a.opt.level === 'hard' ? '두 칸 이상 가릴' : '조건에 맞는'} 문장이 ${a.short}개뿐이라 ${n}문장으로 시작합니다.</div>` : ''}
  <span class="chip">${{ easy: '초급', mid: '중급', hard: '고급' }[a.opt.level]}</span><span class="sub">${esc(TOPIC.get(c.topic))}</span>
  <p class="ctext">${drawCloze(c, it.hidden, (b, k) => done ? `<span class="blank ${ovr || Logic.gradeBlank(b, ans[k]) ? 'ok' : 'no'}">${esc(b.span)}</span>` : `<span class="blank">${H.length > 1 ? '①②③'[k] : '?'}</span>`)}</p>
  ${done ? `<div class="card"><span class="${right ? 'ok-t' : 'no-t'}">${right ? '맞았습니다' : '틀렸습니다'}</span>${right && !ovr ? '' : `<p>내가 쓴 답: ${ans.map(v => esc(v || '(빈칸)')).join(', ')}</p>`}${srcList(c.sources)}
    <div class="row">${!right && a.opt.level !== 'easy' ? '<button id="accept">정답으로 인정</button>' : ''}<a class="btn" href="#theory/${c.theory_ref}">이론 보기</a><button id="flag">${flagged()[c.id] ? '신고 취소' : '오류 신고'}</button></div></div>`
    : a.opt.level === 'easy' ? it.choices.map((v, i) => `<button class="opt" data-v="${esc(v)}"><b>${i + 1}</b><span>${esc(v)}</span></button>`).join('')
    : `<form id="f">${H.map((b, i) => `<label style="display:block;margin-bottom:12px">${H.length > 1 ? '①②③'[i] : '답'} <span class="sub">${{ number: '숫자', term: '용어', unit: '단위', range: '이상·초과·이하·미만' }[b.kind]}</span><input type="text" name="b" autocomplete="off" autocapitalize="off" ${b.kind === 'number' ? 'inputmode="decimal"' : ''}></label>`).join('')}<div class="row"><button type="button" id="giveup">모르겠음</button><button class="main">확인</button></div></form>`}
  ${done ? `<div class="foot"><button class="main" id="next">${a.pos < n - 1 ? '다음 문장' : '결과 보기'}</button></div>` : ''}`;
  const answer = async v => {
    const ok = v.every((x, i) => Logic.gradeBlank(H[i], x)); a.sel[it.id] = v; spend(a);
    await Store.append([{ id: a.id + ':' + it.id, item: it.id, kind: 'c', ver: c.version, topics: [c.topic], choice: v, hidden: it.hidden, correct: ok, conf: null, ms: a.ms[it.id], at: Date.now(), attempt: a.id }]);
    await Store.put(a); runC(a); $('#next').focus();
  };
  $$('.opt').forEach(b => b.onclick = () => answer([b.dataset.v]));
  $('#f')?.addEventListener('submit', e => { e.preventDefault(); const v = $$('[name=b]').map(x => x.value.trim()); const m = v.findIndex(x => !x); if (m >= 0) return $$('[name=b]')[m].focus(); answer(v); });
  $('#giveup')?.addEventListener('click', () => answer(H.map(() => '')));
  $('#accept')?.addEventListener('click', async () => { const id = a.id + ':' + it.id; await Store.append([{ id: id + ':ok', overrides: id, item: it.id, correct: true, choice: ans, at: Date.now() }]); runC(a); });
  $('#flag')?.addEventListener('click', e => { e.target.textContent = toggle('flagged', c.id) ? '신고 취소' : '오류 신고'; });
  $('#next')?.addEventListener('click', async () => {
    if (a.pos < n - 1) { a.pos++; Store.put(a); runC(a); scrollTo(0, 0); }
    else { a.submitted = Date.now(); a.score = Logic.effective(D().answers).filter(x => x.attempt === a.id && x.correct).length; await Store.put(a); location.replace('#result/' + a.id); }
  });
  $('#quit').onclick = () => { location.hash = '#home'; };
}

// ---------- 결과 ----------
function qResult(q, order, rec) {
  const c = rec ? rec.choice : null;
  return `<div class="card"><span class="chip">${q.origin === 'past' ? '기출' : '예상'}</span><span class="${rec ? rec.correct ? 'ok-t' : 'no-t' : 'sub'}">${rec && rec.choice != null ? rec.correct ? '정답' : '오답' : '답하지 않음'}</span>${rec && rec.conf ? `<span class="sub"> · ${{ sure: '확실함', unsure: '헷갈림', guess: '찍음' }[rec.conf]}</span>` : ''}
  <p class="stem">${fmt(q.stem)}</p>${fig(q)}${order.map((o, i) => { const ok = q.answers.includes(o); return `<div class="btn opt ${ok ? 'ok' : o === c ? 'no' : ''}"><b>${i + 1}</b><span>${fmt(q.options[o])}</span>${ok || o === c ? `<span class="tag">${ok && o === c ? '내 답·정답' : ok ? '정답' : '내 답'}</span>` : ''}</div>`; }).join('')}
  <p><strong>해설</strong> ${fmt(q.explanation)}</p>${srcList(q.sources)}
  <div class="row"><a class="btn" href="#theory/${q.theory_refs[0]}">이론 보기</a><button data-mark="${q.id}">${marks()[q.id] ? '★ 북마크 해제' : '☆ 북마크'}</button><button data-flag="${q.id}">${flagged()[q.id] ? '신고 취소' : '오류 신고'}</button></div></div>`;
}
function bindItem() {
  $$('[data-mark]').forEach(b => b.onclick = () => b.textContent = toggle('bookmarks', b.dataset.mark) ? '★ 북마크 해제' : '☆ 북마크');
  $$('[data-flag]').forEach(b => b.onclick = () => b.textContent = toggle('flagged', b.dataset.flag) ? '신고 취소' : '오류 신고');
}
function result(id, all) {
  const a = D().attempts.find(x => x.id === id); if (!a || !a.submitted) return location.replace('#home');
  const R = new Map(Logic.effective(D().answers).filter(x => x.attempt === id).map(x => [x.item, x])), n = a.items.length, map = a.kind === 'q' ? Q : CZ;
  const wrong = a.items.filter(i => { const r = R.get(i.id); return !r || !r.correct; }).map(i => i.id), sub = a.mock ? a.sub : {}, J = a.mock && Logic.judgeMock(a.sub, C.config.mock);
  if (!a.mock) a.items.forEach(i => { const x = map.get(i.id); if (!x) return; const s = (x.topics ? x.topics[0] : x.topic).slice(0, 2); sub[s] = sub[s] || [0, 0]; sub[s][1]++; if (R.get(i.id)?.correct) sub[s][0]++; });
  const sec = Math.round((a.mock ? a.submitted - a.started : Object.values(a.ms).reduce((x, y) => x + y, 0)) / 1000);
  view.innerHTML = `<h1>${a.mock ? '모의고사 결과' : a.kind === 'q' ? '채점 결과' : '빈칸 결과'}</h1>${J ? `<div class="note ${J.pass ? 'ok' : ''}" id="verdict"><strong>${J.pass ? '합격 기준 통과' : '합격 기준 미달'}</strong><br>${J.low.length ? `40점 미만 과목: ${J.low.map(s => esc(subName(s))).join(', ')}` : J.pass ? '모든 과목 40점 이상, 평균 60점 이상입니다.' : `평균이 60점보다 ${num(60 - J.average)}점 모자랍니다.`}</div>` : ''}<div class="stats"><div class="card"><div class="sub">점수</div><div class="big">${J ? num(J.average) : pct(a.score, n)}점</div><span class="sub">${n}개 중 ${a.score}개 정답</span></div><div class="card"><div class="sub">걸린 시간</div><div class="big">${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}</div><span class="sub">문항당 ${Math.round(sec / n)}초</span></div></div>
  <div class="card">${Object.entries(sub).map(([s, [r, t]]) => `<div class="prog"><span>${esc(C.taxonomy.find(x => x.id === s).name)}</span><span>${J ? num(J.scores[s]) + '점 · ' : ''}${r}/${t}</span><div class="bar"><i style="width:${pct(r, t)}%"></i></div></div>`).join('')}</div>
  <div class="row" style="margin-bottom:16px">${wrong.length ? `<button class="main" id="again">틀린 것만 다시 (${wrong.length})</button>` : ''}<a class="btn" href="${a.kind === 'q' ? '#quiz' : '#cloze'}">새로 풀기</a><a class="btn" href="#home">홈으로</a></div><div id="msg"></div>
  <h2>${a.kind === 'q' ? '문항별 해설' : '문장별 결과'}</h2>${a.mock ? `<div class="row" style="margin-bottom:12px"><button data-all="" aria-pressed="${!all}" class="${all ? '' : 'main'}">틀린 문제 ${wrong.length}</button><button data-all="1" aria-pressed="${!!all}" class="${all ? 'main' : ''}">전체 ${n}</button></div>` : ''}${(a.mock && !all ? a.items.filter(i => wrong.includes(i.id)) : a.items).map(i => { const x = map.get(i.id); if (!x) return ''; const r = R.get(i.id); return a.kind === 'q' ? qResult(x, i.order, r) : `<div class="card"><span class="${r?.correct ? 'ok-t' : 'no-t'}">${r?.correct ? '정답' : '오답'}</span><p class="ctext">${drawCloze(x, i.hidden, b => `<span class="blank ${r?.correct ? 'ok' : 'no'}">${esc(b.span)}</span>`)}</p>${r?.correct ? '' : `<p class="sub">내가 쓴 답: ${esc((r?.choice || []).map(v => v || '(빈칸)').join(', '))}</p>`}<a href="#theory/${x.theory_ref}">이론 보기</a></div>`; }).join('')}`;
  $$('[data-all]').forEach(b => b.onclick = () => { const y = scrollY; result(id, b.dataset.all); scrollTo(0, y); });
  bindItem(); $('#again')?.addEventListener('click', () => (a.kind === 'q' ? startQ : startC)({ ...a.opt, topics: null, origin: 'all', ids: wrong, count: wrong.length, mode: 'random' }));
}

// ---------- 복습 ----------
function review(tab = 'due') {
  const m = Logic.byItem(D().answers.filter(x => x.overrides || Q.has(x.item))), F = flagged(), B = marks(), d = due(), dq = d.filter(x => Q.has(x.id)).slice(0, 60), dc = d.filter(x => CZ.has(x.id)).slice(0, 60);
  const lastOf = f => [...m].filter(([id, l]) => f(l[l.length - 1])).map(([id]) => id);
  const sets = { due: dq.map(x => x.id), wrong: lastOf(l => !l.correct), guess: lastOf(l => l.correct && l.conf === 'guess'), mark: Object.keys(B).filter(id => Q.has(id)), flag: Object.keys(F).filter(id => Q.has(id) || CZ.has(id)) }, ids = sets[tab] || [];
  const sk = Logic.skill(D().answers, a => a.topics && secOf(a.topics[0]));
  view.innerHTML = `<h1>복습</h1><div class="stats"><div class="card"><div class="sub">오늘 복습할 문제</div><div class="big">${dq.length}</div><button class="main" id="rq" ${dq.length ? '' : 'disabled'}>문제 복습</button></div><div class="card"><div class="sub">오늘 복습할 빈칸</div><div class="big">${dc.length}</div><button id="rc" ${dc.length ? '' : 'disabled'}>빈칸 복습</button></div></div><div id="msg"></div>
  <h2>단원 실력</h2><div class="card">${[...new Set([...C.questions.flatMap(q => q.topics)].map(secOf))].sort().map(s => { const k = sk[s], r = k?.rate; return `<div class="prog"><span>${esc(SEC.get(s))}</span><span class="sub">${r != null ? '최근 정답률 ' + Math.round(r * 100) + '%' : `미평가 (${k ? k.n : 0}/10)`}</span><div class="bar"><i style="width:${r != null ? r * 100 : 0}%"></i></div></div>`; }).join('')}</div>
  <h2>모아 보기</h2><div class="seg" role="group" aria-label="모아 보기">${[['due', '오늘'], ['wrong', '오답'], ['guess', '찍은 정답'], ['mark', '북마크'], ['flag', '신고']].map(([k, l]) => `<button data-tab="${k}" aria-pressed="${k === tab}" ${k === tab ? 'class="main"' : ''} style="flex:1 1 90px">${l} ${sets[k].length}</button>`).join('')}</div>
  ${ids.length && tab !== 'flag' ? `<button id="solve" style="width:100%;margin-bottom:12px">이 문제들 풀기 (${ids.length})</button>` : ''}
  ${ids.length ? `<div class="card"><ul class="list">${ids.map(id => { const x = Q.get(id), c = CZ.get(id); return `<li>${x ? `<a href="#item/${id}"><span>${fmt(x.stem)}</span></a>` : `<div class="item"><span style="flex:1">${esc(c.text)}</span><button data-un="${id}">신고 취소</button></div>`}</li>`; }).join('')}</ul></div>` : '<p class="sub">해당하는 문제가 없습니다.</p>'}`;
  const go = l => startQ({ ids: l, count: l.length, mode: 'random' });
  $('#rq').onclick = () => go(sets.due); $('#rc').onclick = () => startC({ ids: dc.map(x => x.id), count: dc.length, level: 'mid' }); $('#solve')?.addEventListener('click', () => go(ids));
  $$('[data-tab]').forEach(b => b.onclick = () => { const y = scrollY; review(b.dataset.tab); scrollTo(0, y); }); $$('[data-un]').forEach(b => b.onclick = () => { toggle('flagged', b.dataset.un); review('flag'); });
}
function item(id) {
  const q = Q.get(id); if (!q) return location.replace('#review');
  const l = Logic.byItem(D().answers).get(id);
  view.innerHTML = `<a href="#review">← 복습</a>${qResult(q, q.options.map((_, i) => i), l && l[l.length - 1])}`; bindItem();
}

// ---------- 설정 ----------
function syncCard() {
  if (!canSync()) return '';
  const s = sync(), when = s?.checked ? new Date(s.checked).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return `<hr><strong>기출 자동 업데이트</strong>` + (s ? `<p class="sub">연결되어 있습니다. 앱을 열 때 새 기출을 확인합니다.${when ? ` 마지막 확인: ${when}` : ''}${s.error ? `<br>${esc(s.error)}` : ''}</p><div class="row"><button id="snow">지금 확인</button><button id="soff">연결 해제</button></div>`
    : `<p class="sub">기출 암호를 한 번 넣으면 앱을 열 때 새 기출을 자동으로 받습니다. 암호는 이 기기에서만 쓰고 기록 백업에는 들어가지 않습니다. 대문자·소문자와 줄표는 구별하지 않습니다.</p><label for="skey">기출 암호</label><input type="text" id="skey" autocomplete="off" autocapitalize="off" spellcheck="false"><button id="son" style="margin-top:8px">연결</button>`) + '<div id="smsg"></div>';
}
function bindSync() {
  const tell = r => { const n = $('#smsg'); if (n && r) n.innerHTML = `<div class="note ${r.state === 'error' ? '' : 'ok'}" role="status">${esc(r.text)}</div>`; };
  const go = async (b, key) => { b.disabled = true; tell({ state: 'same', text: '확인하고 있습니다.' }); if (syncing) await syncing; const r = await syncPack(key); if (current !== 'settings') return; if (r?.state !== 'error' || !key) settings(); else b.disabled = false; tell(r); };
  $('#son')?.addEventListener('click', e => { const k = $('#skey').value, b = e.target; if (cleanPass(k).length < 20) return tell({ state: 'error', text: '받은 암호를 끝까지 넣어 주세요.' }); passKey(k).then(x => go(b, x)); });
  $('#snow')?.addEventListener('click', e => go(e.target));
  $('#soff')?.addEventListener('click', async () => { if (await ask('자동 업데이트를 끄고 이 기기에서 암호를 지웁니다. 지금 있는 기출과 풀이 기록은 그대로 둡니다.', '연결 해제')) { await Store.set('past_sync', null); settings(); } });
}
function settings() {
  const f = Store.get('scale', '1');
  view.innerHTML = `<h1>설정</h1><div class="card"><label for="ex"><strong>응시일</strong></label><input type="date" id="ex" value="${exam()}"><p class="sub">접수 후 확정된 날짜를 넣으세요. 복습 일정이 이 날짜에 맞춰집니다. 정하지 않으면 ${C.config.exam_date_default}로 가정합니다.</p></div>
  <div class="card">${seg('scale', '글자 크기', [['0.9', '작게'], ['1', '보통'], ['1.15', '크게'], ['1.3', '아주 크게']], f)}</div>
  <div class="card"><strong>기록 백업</strong><p class="sub">휴대폰과 태블릿의 기록은 자동으로 합쳐지지 않습니다. 한쪽에서 내보낸 파일을 다른 쪽에서 가져오면 덮어쓰지 않고 합칩니다.</p>
  <div class="row"><button class="main" id="ex1">내보내기</button><button id="im">가져오기</button></div><input type="file" id="file" accept=".json,application/json" hidden><div id="msg"></div></div>
  <div class="card"><strong>기출 자료</strong><p class="sub">${pack() ? `${esc(pack().name)} ${pack().questions.length}문제가 들어 있습니다. (자료 버전 ${esc(pack().version)})` : '아직 없습니다. 아래 자동 업데이트에 암호를 한 번 넣으면 받습니다. 파일로 직접 넣을 수도 있습니다.'} 기출은 이 기기에만 저장되고 기록 백업에는 들어가지 않습니다.</p>
  <button id="pk">${pack() ? '파일로 직접 바꾸기' : '파일로 가져오기'}</button><input type="file" id="pkf" accept=".json,application/json" hidden><div id="pmsg"></div>${syncCard()}</div>
  <div class="card"><strong>기록 초기화</strong><p class="sub">풀이 기록 ${D().answers.length}개, 진도, 북마크, 설정을 이 기기에서 모두 지웁니다.</p><button class="danger" id="reset">초기화</button></div>
  <p class="sub">${offText()}<br>자료 버전 ${esc(C.version || '개발')} · 이론 ${C.theory.length} · 빈칸 ${C.clozes.length} · 문제 ${C.questions.length}</p>`;
  if (window.__CONTENT__ && self !== top) { $('#ex1').disabled = $('#im').disabled = true; say('미리보기 화면에서는 백업을 쓸 수 없습니다. 설치용 앱에서 됩니다.'); }
  $('#ex').onchange = e => { if (e.target.value) Store.set('exam_date', e.target.value); };
  $$('[name=scale]').forEach(r => r.onchange = () => { Store.set('scale', r.value); document.documentElement.style.setProperty('--scale', r.value); });
  $('#ex1').onclick = async () => {
    await Store.set('last_export', Date.now());
    const name = `가스기사_기록_${Logic.dayKey(Date.now())}.json`, u = URL.createObjectURL(new Blob([JSON.stringify(Store.exportAll())], { type: 'application/json' })), l = document.createElement('a');
    l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1e4); say('기록 파일을 내려받았습니다: ' + name, true);
  };
  $('#im').onclick = () => $('#file').click();
  $('#file').onchange = async e => { const file = e.target.files[0]; if (!file) return; try { const n = await Store.merge(JSON.parse(await file.text())); applyScale(); settings(); say(`합쳤습니다. 새로 추가된 풀이 기록 ${n}개`, true); } catch (x) { say(x instanceof SyntaxError ? '읽을 수 없는 파일입니다.' : x.message); } };
  bindSync(); $('#pk').onclick = () => $('#pkf').click();
  $('#pkf').onchange = async e => {
    const file = e.target.files[0]; if (!file) return; let p, x;
    try { p = JSON.parse(await file.text()); x = Logic.packError(p, TOPIC, T); } catch { x = '읽을 수 없는 파일입니다.'; }
    if (!x) { await Store.set('past_pack', p); usePack(); settings(); }
    $('#pmsg').innerHTML = `<div class="note ${x ? '' : 'ok'}" role="status">${x ? esc(x) : `기출 ${p.questions.length}문제를 넣었습니다.`}</div>`;
  };
  $('#reset').onclick = async () => { if (await ask('이 기기의 모든 기록을 지웁니다. 되돌릴 수 없습니다. 먼저 내보내기로 백업했는지 확인하세요.', '모두 지우기', 'danger')) { await Store.clear(); applyScale(); settings(); say('기록을 지웠습니다.', true); } };
}
const applyScale = () => document.documentElement.style.setProperty('--scale', Store.get('scale', '1'));

// ---------- 화면 전환 ----------
const routes = { home, theory, cloze: clozeSet, quiz: quizSet, review: () => review(), item, run, result, settings };
function route() {
  scrolls[current] = lastY; clearInterval(timer); if (packLater) { packLater = false; usePack(); }
  const h = location.hash.slice(1) || 'home', [name, arg] = h.split('/'); current = h;
  document.body.classList.toggle('running', name === 'run');
  (routes[name] || home)(arg);
  const tab = { item: 'review', result: '', settings: 'home', run: '' }[name] ?? name;
  $$('#tabs a').forEach(a => a.getAttribute('href') === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  lastY = scrolls[h] || 0; scrollTo(0, lastY); view.focus({ preventScroll: true });
}
let lastY = 0; addEventListener('scroll', () => { lastY = scrollY; }, { passive: true });

async function setupOffline() {
  if (!('serviceWorker' in navigator) || window.__CONTENT__) return;
  offline = false;
  const status = () => navigator.serviceWorker.controller?.postMessage('status');
  const redraw = () => { if (['', 'home'].includes(current)) home(); };
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'status') { offline = e.data.ready; const o = $('#off'); if (o) o.textContent = offText(); } });
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; status(); });
  try {
    const r = await navigator.serviceWorker.register('./sw.js');
    const watch = w => w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; redraw(); } });
    if (r.waiting && navigator.serviceWorker.controller) { waiting = r.waiting; redraw(); }
    watch(r.installing); r.addEventListener('updatefound', () => watch(r.installing));
  } catch (e) { console.warn('서비스 워커 등록 실패', e); if (!navigator.serviceWorker.controller) offline = null; }
  status(); navigator.storage?.persist?.().catch(() => {});
}
(async () => {
  C = window.__CONTENT__ || await (await fetch('./content.json')).json();
  Q = new Map(C.questions.map(q => [q.id, q])); CZ = new Map(C.clozes.map(c => [c.id, c])); T = new Map(C.theory.map(t => [t.id, t]));
  SEC = new Map(C.taxonomy.flatMap(s => s.sections.map(c => [c.id, c.name]))); TOPIC = new Map(C.taxonomy.flatMap(s => s.sections.flatMap(c => c.topics.map(t => [t.id, t.name]))));
  const bad = m => { $('#banner').textContent = m; };
  Store.onerror = () => bad('기록을 저장하지 못했습니다. 저장 공간을 확인하고 설정에서 기록을 내보내 주세요.');
  await Store.load(); if (!Store.persistent) bad('이 화면에서는 기록이 저장되지 않습니다. 창을 닫으면 풀이 기록이 사라집니다.');
  usePack(); applyScale(); if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  addEventListener('hashchange', route); route(); setupOffline();
  autoSync(); document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSync(); }); addEventListener('online', autoSync);
})().catch(e => { console.error(e); view.innerHTML = '<p>앱을 열지 못했습니다. 인터넷에 연결한 뒤 다시 열어 주세요.</p>'; });
})();
