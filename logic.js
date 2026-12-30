// 화면·저장소와 무관한 순수 학습 로직. 브라우저와 Node 테스트가 같이 쓴다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAY = 86400000;
  const STEP = [0, 3, 7, 14];           // 단계 1·2·3의 간격(일). 단계 4 = 숙달
  const pad = n => String(n).padStart(2, '0');
  const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dayNum = key => { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
  const numDay = n => new Date(n * DAY).toISOString().slice(0, 10);
  const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

  function shuffle(a, rnd) {
    rnd = rnd || Math.random; a = a.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- 채점 ----------
  const gradeQuestion = (q, choice) => choice != null && q.answers.includes(choice);
  const squash = s => String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  function toNumber(s) {
    s = squash(s);
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
  }
  function gradeBlank(blank, input) {
    if (squash(input) === '') return false;
    if (blank.kind === 'number') {
      const v = toNumber(input);
      return v !== null && blank.accept.some(a => toNumber(a) === v);
    }
    return blank.accept.some(a => squash(a) === squash(input));
  }

  // ---------- 기록 ----------
  // '정답으로 인정'은 원래 기록을 고치지 않고 overrides 기록을 덧붙인다.
  function effective(answers) {
    const seen = new Set(), over = new Map(), out = [];
    for (const a of answers) if (a.overrides) over.set(a.overrides, a.correct);
    for (const a of answers) {
      if (a.overrides || seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(over.has(a.id) ? Object.assign({}, a, { correct: over.get(a.id) }) : a);
    }
    return out.sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1));
  }
  function byItem(answers) {
    const m = new Map();
    for (const a of effective(answers)) { if (!m.has(a.item)) m.set(a.item, []); m.get(a.item).push(a); }
    return m;
  }

  // ---------- 복습 일정 (설계안 5.4) ----------
  function reviewState(list, examDate) {
    let stage = 0, due = null, mastered = false;
    for (const a of list) {
      const d = dayNum(dayKey(a.at));
      if (!a.correct || a.conf === 'guess') { stage = 0; mastered = false; due = d + 1; continue; }
      if (mastered) continue;
      const early = due !== null && d < due;   // 예정일 전에 다시 맞힌 것은 단계를 올리지 않는다
      if (a.conf === 'sure') {
        if (early) continue;
        stage++;
        if (stage > 3) { mastered = true; due = null; } else due = d + STEP[stage];
      } else due = early ? Math.min(due, d + 2) : d + 2;
    }
    const last = list[list.length - 1];
    if (due !== null && examDate) {
      const eve = dayNum(examDate) - 1, lastDay = dayNum(dayKey(last.at));
      if (due > eve && lastDay < eve) {
        const room = Math.min(7, eve - lastDay);     // 응시 전 7일 안에서 나눈다
        due = eve - (hash(last.item) % room);
      }
    }
    return { stage, mastered, due: due === null ? null : numDay(due), last, count: list.length };
  }
  function dueItems(answers, examDate, now, limit) {
    const today = dayKey(now), out = [];
    for (const [id, list] of byItem(answers)) {
      const s = reviewState(list, examDate);
      if (s.due && s.due <= today) out.push(Object.assign({ id }, s));
    }
    out.sort((a, b) => (a.last.correct - b.last.correct) || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
    return limit ? out.slice(0, limit) : out;
  }

  // ---------- 출제 ----------
  function pickQuestions(questions, answers, opt) {
    const m = byItem(answers), flagged = opt.flagged || {}, rnd = opt.rnd || Math.random, today = dayKey(opt.now || Date.now());
    let pool = questions.filter(q => q.status === 'active' && !flagged[q.id]
      && (!opt.topics || q.topics.some(t => opt.topics.includes(t)))
      && (!opt.origin || opt.origin === 'all' || q.origin === opt.origin)
      && (!opt.ids || opt.ids.includes(q.id)));
    if (opt.mode === 'unseen') pool = pool.filter(q => !m.has(q.id));
    if (opt.mode === 'wrong') pool = pool.filter(q => { const l = m.get(q.id); return l && !l[l.length - 1].correct; });
    pool = shuffle(pool, rnd);
    if (opt.mode !== 'random') {
      const rank = q => {
        const l = m.get(q.id); let r;
        if (!l) r = 1;
        else { const s = reviewState(l, opt.examDate); r = s.due && s.due <= today ? 0 : 2; }
        return (q.priority === 'low' ? 10 : 0) + r;
      };
      const seenAt = q => { const l = m.get(q.id); return l ? l[l.length - 1].at : 0; };
      pool.sort((a, b) => rank(a) - rank(b) || (rank(a) % 10 === 2 ? seenAt(a) - seenAt(b) : 0));
    }
    const items = pool.slice(0, opt.count).map(q => ({
      id: q.id, ver: q.version,
      order: q.shuffle === false ? q.options.map((_, i) => i) : shuffle(q.options.map((_, i) => i), rnd)
    }));
    return { items, available: pool.length };
  }

  // ---------- 모의고사 ----------
  // plan: 세부항목별 문항 수. used: 문항별로 모의고사에 마지막으로 나온 시각(적게·오래전에 나온 것부터 고른다)
  function pickMock(questions, plan, opt) {
    const rnd = opt.rnd || Math.random, flagged = opt.flagged || {}, used = opt.used || {}, bySub = {}, lack = [];
    for (const sec of Object.keys(plan)) {
      const pool = shuffle(questions.filter(q => q.status === 'active' && !flagged[q.id] && q.topics[0].startsWith(sec + '-')), rnd)
        .sort((a, b) => (a.priority === 'low') - (b.priority === 'low') || (used[a.id] || 0) - (used[b.id] || 0));
      if (pool.length < plan[sec]) lack.push({ section: sec, need: plan[sec], have: pool.length });
      const s = sec.slice(0, 2); (bySub[s] = bySub[s] || []).push(...pool.slice(0, plan[sec]));
    }
    const items = Object.keys(bySub).sort().flatMap(s => shuffle(bySub[s], rnd)).map(q => ({
      id: q.id, ver: q.version, sub: q.topics[0].slice(0, 2),
      order: q.shuffle === false ? q.options.map((_, i) => i) : shuffle(q.options.map((_, i) => i), rnd)
    }));
    return { items: lack.length ? [] : items, lack };
  }
  // sub: { S1: [맞힌 수, 문항 수], … }
  function judgeMock(sub, rule) {
    const keys = Object.keys(sub).sort(), scores = {};
    for (const k of keys) scores[k] = sub[k][0] / sub[k][1] * 100;
    const average = keys.reduce((s, k) => s + scores[k], 0) / keys.length, low = keys.filter(k => scores[k] < rule.subject_min);
    return { scores, average, low, pass: !low.length && average >= rule.average_min };
  }
  // 기기 시계가 뒤로 바뀌면 바뀐 만큼 종료 시각도 옮겨 남은 시간을 지킨다
  function mockTime(a, now) {
    const back = a.seen && now < a.seen - 60000;
    if (back) { a.end += now - a.seen; a.clock = 1; }
    a.seen = back ? now : Math.max(a.seen || 0, now);
    return { left: Math.max(0, a.end - a.seen), back: !!back };
  }

  // 한 문장에서 가릴 칸을 고른다. 같은 묶음은 함께 가리지 않고, 직전에 가린 칸은 뒤로 미룬다.
  function pickBlanks(cloze, level, lastHidden, rnd) {
    rnd = rnd || Math.random; lastHidden = lastHidden || [];
    const want = level === 'hard' ? 2 + Math.floor(rnd() * 2) : 1;
    let idx = shuffle(cloze.blanks.map((_, i) => i), rnd);
    idx = idx.filter(i => !lastHidden.includes(i)).concat(idx.filter(i => lastHidden.includes(i)));
    const out = [], groups = new Set();
    for (const i of idx) {
      const g = cloze.blanks[i].exclusive_group;
      if (g && groups.has(g)) continue;
      if (g) groups.add(g);
      out.push(i); if (out.length === want) break;
    }
    return out.sort((a, b) => a - b);
  }
  // 한 문장에서 동시에 가릴 수 있는 칸 수(같은 묶음은 하나만)
  function maxBlanks(cloze) {
    const g = cloze.blanks.map(b => b.exclusive_group);
    return g.filter(x => !x).length + new Set(g.filter(Boolean)).size;
  }
  function pickClozes(clozes, answers, opt) {
    const m = byItem(answers), rnd = opt.rnd || Math.random, flagged = opt.flagged || {};
    let pool = clozes.filter(c => c.status === 'active' && !flagged[c.id]
      && (!opt.topics || opt.topics.includes(c.topic)) && (!opt.ids || opt.ids.includes(c.id)) && (opt.level !== 'hard' || maxBlanks(c) >= 2));
    pool = shuffle(pool, rnd).sort((a, b) => {
      const f = c => { const l = m.get(c.id); return l ? l[l.length - 1].at : 0; };
      return f(a) - f(b);
    });
    const items = pool.slice(0, opt.count).map(c => {
      const l = m.get(c.id), hide = pickBlanks(c, opt.level, l && l[l.length - 1].hidden, rnd);
      const it = { id: c.id, ver: c.version, hidden: hide };
      if (opt.level === 'easy') it.choices = shuffle([c.blanks[hide[0]].span].concat(shuffle(c.blanks[hide[0]].distractors, rnd).slice(0, 3)), rnd);
      return it;
    });
    return { items, available: pool.length };
  }

  // ---------- 단원 실력: 최근 10회 이상일 때만 ----------
  function skill(answers, topicOf) {
    const m = new Map();
    for (const a of effective(answers)) { const t = topicOf(a); if (!t) continue; if (!m.has(t)) m.set(t, []); m.get(t).push(a); }
    const out = {};
    for (const [t, l] of m) { const r = l.slice(-20); out[t] = { n: l.length, rate: r.length >= 10 ? r.filter(a => a.correct).length / r.length : null }; }
    return out;
  }

  // ---------- 기출 자료 파일: 형식이 맞는지 확인한다. 문제가 있으면 이유를, 없으면 null을 돌려준다 ----------
  function packError(p, topics, theory) {
    if (!p || p.app !== 'gas-study' || p.type !== 'past') return '기출 자료 파일이 아닙니다.';
    if (p.format !== 1) return '이 앱보다 새로운 형식의 파일입니다. 앱을 먼저 업데이트해 주세요.';
    const str = s => typeof s === 'string' && s.length > 0, seen = new Set();
    const ok = q => q && /^P-[\w-]+$/.test(q.id) && !seen.has(q.id) && seen.add(q.id) && q.origin === 'past' && str(q.stem) && str(q.explanation) && Array.isArray(q.options) && q.options.length === 4 && q.options.every(str)
      && Array.isArray(q.answers) && q.answers.length && q.answers.every(a => Number.isInteger(a) && a >= 0 && a < 4) && Array.isArray(q.topics) && q.topics.length && q.topics.every(t => topics.has(t))
      && Array.isArray(q.theory_refs) && q.theory_refs.length && q.theory_refs.every(t => theory.has(t)) && Array.isArray(q.sources) && q.sources.every(s => str(s.note)) && (q.figure === undefined || /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(q.figure));
    if (!Array.isArray(p.questions) || !p.questions.length) return '파일에 문제가 없습니다.';
    const bad = p.questions.find(q => !ok(q)); return bad ? '파일의 문제 형식이 맞지 않습니다: ' + String(bad.id || '').slice(0, 30) : null;
  }

  // ---------- 기록 합치기: 덮어쓰지 않는다 ----------
  function mergeRecords(a, b) {
    const uniq = (x, y, better) => {
      const m = new Map(x.map(r => [r.id, r]));
      for (const r of y) { const o = m.get(r.id); if (!o || (better && better(r, o))) m.set(r.id, r); }
      return [...m.values()];
    };
    return {
      answers: uniq(a.answers, b.answers),
      attempts: uniq(a.attempts, b.attempts, (n, o) => (!!n.submitted - !!o.submitted || (n.updated || 0) - (o.updated || 0)) > 0),
      kv: uniq(a.kv, b.kv, (n, o) => n.at > o.at)
    };
  }

  return { dayKey, dayNum, numDay, shuffle, gradeQuestion, gradeBlank, toNumber, effective, byItem, reviewState, dueItems, pickQuestions, pickMock, judgeMock, mockTime, pickBlanks, maxBlanks, pickClozes, skill, packError, mergeRecords };
});
