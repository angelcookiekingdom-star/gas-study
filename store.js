// 저장소. 화면 코드는 load / append / put / exportAll / merge / clear 만 쓴다.
const Store = (() => {
  const NAMES = ['answers', 'attempts', 'kv'];
  const PACK = 'past_pack', SYNC = 'past_sync', LOCAL = [PACK, SYNC];   // 기출 자료와 자동 업데이트에 쓰는 키. 기록 백업에 넣지 않고, 기록을 초기화해도 남긴다
  const mem = { answers: [], attempts: [], kv: [] };
  let db = null, persistent = false;
  const open = () => new Promise((ok, no) => {
    const r = indexedDB.open('gas-study', 1);
    r.onupgradeneeded = () => NAMES.forEach(n => r.result.createObjectStore(n, { keyPath: 'id' }));
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  });
  const write = (name, rows) => !db ? Promise.resolve() : new Promise((ok, no) => {
    const tx = db.transaction(name, 'readwrite'); rows.forEach(r => tx.objectStore(name).put(r));
    tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error);
  });
  const up = (name, row) => { const i = mem[name].findIndex(r => r.id === row.id); if (i < 0) mem[name].push(row); else mem[name][i] = row; };
  const fail = e => { console.error('저장 실패', e); if (Store.onerror) Store.onerror(e); };
  return {
    data: mem, get persistent() { return persistent; }, onerror: null,
    async load() {
      try {
        db = await open();
        for (const n of NAMES) mem[n] = await new Promise((ok, no) => { const r = db.transaction(n).objectStore(n).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
        persistent = true;
      } catch (e) { db = null; console.warn('기기 저장소를 쓸 수 없음', e); }
    },
    append(rows) { rows = rows.filter(r => !mem.answers.some(a => a.id === r.id)); mem.answers.push(...rows); return write('answers', rows).catch(fail); },
    put(attempt) { attempt.updated = Date.now(); up('attempts', attempt); return write('attempts', [JSON.parse(JSON.stringify(attempt))]).catch(fail); },
    get(id, def) { const r = mem.kv.find(k => k.id === id); return r ? r.v : def; },
    set(id, v) { const r = { id, v, at: Date.now() }; up('kv', r); return write('kv', [r]).catch(fail); },
    async replace(id, v) { const r = { id, v, at: Date.now() }; await write('kv', [r]); up('kv', r); },   // 기기에 다 저장된 뒤에만 바꾼다. 실패하면 예외
    exportAll() { return { app: 'gas-study', format: 1, exported: new Date().toISOString(), answers: mem.answers, attempts: mem.attempts, kv: mem.kv.filter(k => !LOCAL.includes(k.id)) }; },
    async merge(file) {
      const list = v => Array.isArray(v) && v.every(r => r && typeof r === 'object' && typeof r.id === 'string');
      if (!file || file.app !== 'gas-study' || file.format !== 1 || !NAMES.every(n => list(file[n]))) throw new Error('이 앱의 기록 파일이 아닙니다.');
      const before = mem.answers.length, m = Logic.mergeRecords(mem, { ...file, kv: file.kv.filter(k => !LOCAL.includes(k.id)) });
      for (const n of NAMES) { mem[n] = m[n]; await write(n, m[n]); }
      return mem.answers.length - before;
    },
    async clear() {
      const keep = mem.kv.filter(k => LOCAL.includes(k.id));
      for (const n of NAMES) { mem[n] = []; if (db) await new Promise((ok, no) => { const t = db.transaction(n, 'readwrite'); t.objectStore(n).clear(); t.oncomplete = ok; t.onerror = () => no(t.error); }); }
      if (keep.length) { mem.kv.push(...keep); await write('kv', keep); }
    }
  };
})();
