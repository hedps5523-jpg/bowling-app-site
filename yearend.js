/* 연말결산 이벤트: 1) 팀 수·팀원 수 → 2) 팀별 회원 선택 → 3) 대진표·점수 입력(개인전/팀전)
   - 회원명·1년 누적에버는 클럽 서버 자료(조회 전용)에서 가져와요.
   - 입력한 팀·시상·점수·정산은 홈페이지 서버(yearend_events, 연도별)에 저장해요. 입력·저장은 운영진·관리자만, 다른 회원은 보기만.
     이 기기 localStorage 는 잠깐 보관용(서버 저장 전·연결 끊김 대비). 클럽 게임기록에는 섞이지 않아요.
   - 순위: 에버 편차가 큰 순서. 편차 = 당일 게임 평균 − 평균에버 (개인은 본인, 팀은 팀원 전체). */
(function () {
  const root = document.getElementById("ye");
  const KEY = "yearendEvent";
  const MIN = 2, MAX = 6;
  let GAMES = [0, 1, 2, 3]; // 1단계 '게임 수'에 맞춰 바뀜(syncGames)
  const syncGames = () => { const n = Math.min(6, Math.max(1, +E.games || 4)); if (GAMES.length !== n) GAMES = Array.from({ length: n }, (_, i) => i); };
  const blank = () => ({ step: 1, teams: 4, size: 3, games: 4, picks: [], scores: {}, mode: "solo", orderSolo: [], tab: 0, result: {} });
  let E = blank();
  try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v && v.picks) E = Object.assign(blank(), v); } catch {}
  /* ---------- 서버 저장(홈페이지 club 함수: yearend_get / yearend_save) ---------- */
  const SRV = { year: new Date().getFullYear(), version: 0, canEdit: false, by: "", at: null, dirty: false, timer: 0, busy: false, msg: "불러오는 중", err: false };
  const VIEW = ["step", "mode", "tab"]; // 화면 위치는 사람마다 따로(서버 자료로 덮지 않음)
  const tok = () => { try { return localStorage.getItem("authToken") || ""; } catch { return ""; } };
  async function call(action, extra = {}, keepalive = false) {
    const r = await fetch(fn("club"), { method: "POST", headers, body: JSON.stringify({ token: tok(), action, ...extra }), keepalive });
    return { status: r.status, d: await r.json().catch(() => ({})) };
  }
  const hhmm = (t) => { if (!t) return ""; const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  function status(msg, err = false) { SRV.msg = msg; SRV.err = err; const e = document.getElementById("yeSrv"); if (e) { e.textContent = msg; e.classList.toggle("err", err); } }
  const savedMsg = () => (SRV.canEdit ? `서버 저장됨${SRV.at ? " " + hhmm(SRV.at) : ""}${SRV.by ? " · " + SRV.by : ""}` : `보기 전용 (입력: 운영진·관리자)${SRV.at ? " · " + hhmm(SRV.at) + " 저장분" : ""}`);
  function applyServer(data) { // 서버 자료로 바꾸되 내 화면 위치는 유지
    const keep = {}; VIEW.forEach((k) => (keep[k] = E[k]));
    E = Object.assign(blank(), data || {}); VIEW.forEach((k) => { if (keep[k] != null) E[k] = keep[k]; });
  }
  const payload = () => { const o = JSON.parse(JSON.stringify(E)); return o; };
  async function saveNow(keepalive = false) {
    clearTimeout(SRV.timer); if (!SRV.canEdit || !SRV.dirty || SRV.busy) return;
    SRV.busy = true; SRV.dirty = false; status("서버에 저장 중…");
    try {
      const r = await call("yearend_save", { year: SRV.year, version: SRV.version, data: payload() }, keepalive);
      if (r.status === 200 && r.d.ok) { SRV.version = r.d.version; SRV.at = new Date().toISOString(); SRV.by = "나"; setPend(false); status(savedMsg()); SRV.busy = false; return true; }
      else if (r.status === 409) { SRV.version = r.d.version || 0; applyServer(r.d.data); SRV.dirty = false; setPend(false); try { localStorage.setItem(KEY, JSON.stringify(E)); } catch {} toast("다른 운영진이 먼저 저장했어요. 최신 자료로 바꿨어요. 다시 입력해 주세요.", 5000); await pull(true); status(savedMsg()); draw(); }
      else if (r.status === 403) { SRV.canEdit = false; status(savedMsg()); toast(r.d.error || "운영진·관리자만 입력할 수 있어요.", 4200); draw(); }
      else { SRV.dirty = true; status("서버 저장 실패 · 잠시 뒤 다시 저장해요", true); SRV.timer = setTimeout(() => saveNow(), 8000); }
    } catch { SRV.dirty = true; status("연결 끊김 · 이 기기에 보관 중, 다시 연결되면 저장해요", true); SRV.timer = setTimeout(() => saveNow(), 8000); }
    SRV.busy = false;
    if (SRV.dirty && !SRV.timer) SRV.timer = setTimeout(() => saveNow(), 1500);
  }
  const PEND = KEY + ":pend"; // 서버에 아직 저장하지 않은 내용이 있음(값 = 기준 서버 버전)
  const setPend = (on) => { SRV.pend = on; try { on ? localStorage.setItem(PEND, String(SRV.version)) : localStorage.removeItem(PEND); } catch {} };
  const pendMsg = "이 기기에 임시 저장됨 · 4·5단계 '저장'을 누르면 서버에 저장돼요";
  const saveLocal = () => { try { localStorage.setItem(KEY, JSON.stringify(E)); } catch {} }; // 화면 이동 등: 내용 변경 표시 없이 이 기기에만
  const persist = () => { // 입력·수정은 모두 이 기기에만 1차 저장(서버는 4·5단계 '저장')
    saveLocal();
    if (!SRV.canEdit) return; // 보기 전용
    setPend(true); status(pendMsg);
  };
  /* 3단계 '저장': 이 기기에만 저장 · 4·5단계 '저장': 서버와 이 기기에 함께 저장 */
  async function saveStep() {
    if (!SRV.canEdit) return toast("운영진·관리자만 저장할 수 있어요.");
    if (E.step === 3) { persist(); return toast("이 기기에 저장했어요. 4단계에서 '저장'을 누르면 서버에도 저장돼요.", 3500); }
    if (await saveServer()) toast(`${E.step}단계 내용을 서버와 이 기기에 저장했어요.`);
  }
  async function saveServer() {
    saveLocal(); setPend(true);
    SRV.dirty = true; clearTimeout(SRV.timer); SRV.timer = 0;
    while (SRV.busy) await new Promise((r) => setTimeout(r, 200));
    return saveNow();
  }
  /* 3단계 'Clear': 게임기록(점수)과 4단계 결과·5단계 정산 내용을 지움. 팀 구성·회원·1단계 시상 목록은 남김 */
  async function clearGames() {
    if (!SRV.canEdit) return toast("운영진·관리자만 지울 수 있어요.");
    if (!confirm("서버에 저장된 게임 점수와 4단계(결과)·5단계(정산·보고) 내용을 모두 지울까요?\n팀 구성·회원 선택·1단계 시상 목록은 남아요. 지운 내용은 되돌릴 수 없어요.")) return;
    const r = result();
    E.scores = {}; E.orderSolo = []; E.mode = "solo";
    r.teamRank = {}; r.soloRank = {};
    r.awards.forEach((a) => { a.who = 0; a.note = ""; });
    r.donate = [{ name: "", memo: "", amt: 0 }]; r.sponsor = [{ name: "", memo: "", qty: "" }];
    r.income = [{ name: "참가비", memo: "", amt: 0 }]; r.expense = [{ name: "게임비", memo: "", amt: 0 }, { name: "락카비용", memo: "", amt: 0 }]; r.memo = "";
    draw(); if (await saveServer()) toast("게임 점수와 결과·정산 내용을 지웠어요.", 3500);
  }
  async function pull(quiet) { // 서버의 최신 자료 가져오기
    const r = await call("yearend_get", { year: SRV.year });
    if (r.status !== 200) throw new Error(r.d.error || "load");
    SRV.canEdit = !!r.d.canEdit; SRV.by = r.d.updated_by || ""; SRV.at = r.d.updated_at;
    const changed = r.d.version !== SRV.version; SRV.version = r.d.version || 0;
    return { data: r.d.data, changed };
  }
  window.addEventListener("pagehide", () => { if (SRV.dirty) saveNow(true); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && SRV.dirty) saveNow(true); });
  let members = [], byId = new Map(), everYear = 0;

  const narrow = () => window.innerWidth < 700 || window.innerHeight > window.innerWidth * 1.15;
  const f1 = (v) => (v == null ? "-" : v.toFixed(1));
  const signed = (v, d = 1) => { if (v == null) return "-"; const r = +v.toFixed(d); return (r > 0 ? "+" : "") + (r || 0).toFixed(d); };
  const cls = (v) => (v == null ? "" : v >= 0 ? "up" : "dn");
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  function loadMembers() {
    const thisYear = new Date().getFullYear();
    // 기준 평균에버 = 기록조회 '순위표'의 누적 에버(그 해 전 게임 평균, 재가입 회원은 재가입일부터) — 기록이 있는 가장 최근 해(새해 초에는 지난해). 기록이 없으면 기준에버
    everYear = S.games.reduce((y, g) => { const gy = +String(g.gameDate).slice(0, 4); return gy <= thisYear && gy > y ? gy : y; }, 0) || thisYear;
    const acc = new Map(), mm = new Map(Svc.getMembers().map((m) => [m.memberId, m]));
    S.games.filter((g) => +String(g.gameDate).slice(0, 4) === everYear).forEach((g) => {
      const m = mm.get(g.memberId); if (!m || (m.rejoinDate && g.gameDate < m.rejoinDate)) return; // 순위표와 같은 기준
      const a = acc.get(g.memberId) || { t: 0, n: 0 }; [g.s1, g.s2, g.s3, g.s4].forEach((v) => { if (v > 0) { a.t += v; a.n++; } }); acc.set(g.memberId, a);
    });
    members = Svc.getMembers().filter((m) => !Svc.isWithdrawn(m)).map((m) => { const a = acc.get(m.memberId); return { id: m.memberId, name: m.name, ever: a && a.n ? a.t / a.n : m.currentBaseAverage > 0 ? m.currentBaseAverage : 0 }; })
      .sort((a, b) => b.ever - a.ever || a.name.localeCompare(b.name, "ko"));
    byId = new Map(members.map((m) => [m.id, m]));
  }
  const fe = (v) => (v == null ? "-" : String(Math.round(v))); // 회원 누적에버 표시는 정수(반올림), 팀 평균에버는 f1(nnn.n). 계산은 원래 값
  const label = (m) => `${m.name}(${fe(m.ever)})`;

  /* 팀·팀원 수에 맞춰 선택 칸 정리(없어진 회원·넘치는 칸은 비움) */
  function fitPicks() {
    const used = new Set();
    E.picks = Array.from({ length: E.teams }, (_, t) => Array.from({ length: E.size }, (_, i) => { const id = (E.picks[t] || [])[i]; if (!id || !byId.has(id) || used.has(id)) return 0; used.add(id); return id; }));
  }
  const chosen = () => E.picks.flat().filter(Boolean);
  const ready = () => E.picks.length === E.teams && E.picks.every((t) => t.some(Boolean)); // 팀마다 1명 이상이면 진행(팀원 수를 다 못 채워도 됨)

  /* ---------- 계산 ---------- */
  const scoresOf = (id) => GAMES.map((g) => { const v = +((E.scores[id] || [])[g] || 0); return v > 0 ? v : null; });
  function person(id, team) {
    const m = byId.get(id), sc = scoresOf(id), got = sc.filter((v) => v != null);
    const total = got.length ? sum(got) : null;
    return { id, team, m, sc, total, avg: got.length ? total / got.length : null, dev: got.length ? total / got.length - m.ever : null };
  }
  const rankOf = (v, all) => (v == null ? null : 1 + all.filter((x) => x != null && x > v + 1e-9).length);
  function solo() {
    const l = E.picks.flatMap((t, k) => t.filter(Boolean).map((id) => person(id, k)));
    const devs = l.map((p) => p.dev); l.forEach((p) => (p.rank = rankOf(p.dev, devs)));
    return l;
  }
  function teams() {
    const list = E.picks.map((ids, k) => {
      const ps = ids.filter(Boolean).map((id) => person(id, k));
      const game = GAMES.map((g) => { const got = ps.filter((p) => p.sc[g] != null); if (!got.length) return { total: null, avg: null, dev: null }; const t = sum(got.map((p) => p.sc[g])); return { total: t, avg: t / got.length, dev: t / got.length - sum(got.map((p) => p.m.ever)) / got.length, n: got.length }; });
      const got = game.filter((x) => x.total != null);
      const total = got.length ? sum(got.map((x) => x.total)) : null, count = sum(got.map((x) => x.n));
      return { k, ps, game, base: sum(ps.map((p) => p.m.ever)), total, avg: got.length ? total / count : null, dev: got.length ? sum(got.map((x) => x.dev * x.n)) / count : null };
    });
    list.forEach((t) => { t.gameRank = GAMES.map((g) => rankOf(t.game[g].dev, list.map((x) => x.game[g].dev))); t.rank = rankOf(t.dev, list.map((x) => x.dev)); });
    return list;
  }
  /* 개인전 줄 순서: 저장할 때 정한 순서를 유지(입력 중에는 줄이 움직이지 않음) */
  function soloOrder(l) {
    const pos = new Map(E.orderSolo.map((id, i) => [id, i]));
    return l.slice().sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 999) - (pos.has(b.id) ? pos.get(b.id) : 999));
  }
  const sortSolo = () => { E.orderSolo = solo().sort((a, b) => (a.rank || 999) - (b.rank || 999) || (b.total || 0) - (a.total || 0)).map((p) => p.id); };

  /* ---------- 화면 ---------- */
  const btn = (t, onclick, extra = "", disabled = false) => { const b = h("button", { type: "button", class: "b " + extra, onclick }, t); b.disabled = disabled; return b; };
  const sel = (options, value, onchange, aria) => { const s = h("select", { "aria-label": aria }, options.map(([v, t]) => h("option", { value: String(v) }, t))); s.value = String(value); s.onchange = () => onchange(s.value); return s; };
  const go = (step) => { E.step = step; saveLocal(); draw(); };
  const range = (unit) => Array.from({ length: MAX - MIN + 1 }, (_, i) => [MIN + i, `${MIN + i}${unit}`]);

  function frame(body, foot) {
    const names = narrow() ? ["시상", "회원", "점수", "결과", "정산"].map((t, i) => (E.step === i + 1 ? `${i + 1} ${t}` : `${i + 1}`)) : ["1 팀·시상", "2 회원 선택", "3 대진표·점수 입력", "4 결과", "5 정산·보고"]; // 세로: 지금 단계만 이름까지
    // 단계 탭: 누르면 그 단계로(3~5단계는 팀마다 회원이 1명 이상 있어야 열림)
    const can = (n) => n <= 2 || ready();
    const st = h("div", { class: "ye-st" }, names.map((t, i) => { const n = i + 1, ok = can(n);
      return h("button", { type: "button", class: "ye-tab" + (E.step === n ? " on" : "") + (ok ? "" : " off"), "aria-current": E.step === n ? "step" : null, title: ok ? `${n}단계로 이동` : "2단계에서 팀마다 회원을 1명 이상 고르면 열려요",
        onclick: () => { if (E.step === n) return; if (!ok) return toast("2단계에서 팀마다 회원을 1명 이상 고르면 열려요."); if (n === 3 || n === 4) sortSolo(); if (n > 1) fitPicks(); go(n); } }, t); }));
    if (E.step === 3) { const m = sel([["solo", "개인전"], ["team", "팀전"]], E.mode, (v) => { E.mode = v; sortSolo(); saveLocal(); draw(); }, "경기 방식"); m.className = "mode"; st.append(m); }
    const bd = h("div", { class: "ye-bd" }, body);
    const wrap = h("div", { class: "ye" + (narrow() ? " narrow" : "") },
      h("div", { class: "ye-tb" }, h("b", {}, "연말결산 이벤트"), h("span", { class: "yr" }, `${everYear}년 누적에버`), h("span", { id: "yeSrv", class: "srv" + (SRV.err ? " err" : "") }, SRV.msg), h("button", { type: "button", class: "x", onclick: () => { if (SRV.pend && !confirm("서버에 저장하지 않은 입력이 있어요(이 기기에는 남아 있어요). 그래도 닫을까요?")) return; location.assign("/"); } }, "닫기")),
      st, bd, h("div", { class: "ye-ft" }, foot));
    root.textContent = ""; root.append(wrap);
    if (!SRV.canEdit) queueMicrotask(() => readOnly(wrap));
    return bd;
  }

  function step1() {
    const need = E.teams * E.size, short = need > members.length;
    frame([
      h("div", { class: "ye-pick" },
        h("label", {}, "팀 수", sel(range("팀"), E.teams, (v) => { E.teams = +v; E.orderSolo = []; persist(); draw(); }, "팀 수")),
        h("label", {}, "팀원 수", sel(range("명"), E.size, (v) => { E.size = +v; E.orderSolo = []; persist(); draw(); }, "팀원 수")),
        h("label", {}, "게임 수", sel(Array.from({ length: 6 }, (_, i) => [i + 1, `${i + 1}게임`]), E.games || 4, (v) => { E.games = +v; syncGames(); persist(); draw(); }, "게임 수"))),
      h("div", { class: "ye-sum" }, `${E.teams}팀 × ${E.size}명 = ${need}명 · ${E.games || 4}게임`, h("small", {}, short ? `활동 회원은 ${members.length}명이에요. 일부 팀은 팀원 수를 다 채우지 않고 진행할 수 있어요.` : `활동 회원 ${members.length}명`)),
      ...prizeSetup(),
    ], [
      chosen().length ? btn("새로 시작", () => { if (!confirm("선택한 회원과 입력한 점수를 모두 지울까요?")) return; const k = E; E = blank(); E.teams = k.teams; E.size = k.size; E.games = k.games; E.result = k.result; delete E.result.teamRank; delete E.result.soloRank; persist(); draw(); }) : null,
      h("span", { class: "g" }, btn("다음: 회원 선택", () => { fitPicks(); go(2); }, "p")),
    ].filter(Boolean));
  }

  /* 회원 고르기 목록: 5줄만 보이고 위·아래로 밀어 다른 회원을 봄 */
  function closePick() { const l = document.getElementById("yePick"); if (l) l.remove(); document.removeEventListener("pointerdown", outPick, true); }
  function outPick(e) { const l = document.getElementById("yePick"); if (l && !l.contains(e.target)) closePick(); }
  function openPick(anchor, options, cur, onPick) {
    closePick();
    const r = anchor.getBoundingClientRect();
    const list = h("div", { class: "ye-pk-list", id: "yePick", role: "listbox" }, options.map(([v, t]) => h("button", { type: "button", role: "option", class: "ye-pk-it" + (v === cur ? " on" : "") + (v ? "" : " none"), onclick: (e) => { e.stopPropagation(); closePick(); if (v !== cur) onPick(v); } }, t)));
    document.body.append(list);
    const w = Math.max(r.width, 170), left = Math.min(Math.max(6, r.left), window.innerWidth - w - 6);
    list.style.left = left + "px"; list.style.width = w + "px";
    const lh = list.offsetHeight, below = window.innerHeight - r.bottom;
    list.style.top = (below < lh + 8 && r.top > below ? Math.max(6, r.top - lh - 4) : r.bottom + 4) + "px";
    const on = list.querySelector(".on"); if (on) list.scrollTop = on.offsetTop - (list.clientHeight - on.offsetHeight) / 2;
    setTimeout(() => document.addEventListener("pointerdown", outPick, true), 0);
  }
  function step2() {
    fitPicks();
    const used = new Set(chosen());
    const nr = narrow();
    const cards = E.picks.map((ids, k) => {
      const base = sum(ids.filter(Boolean).map((id) => byId.get(id).ever));
      const opts = (id) => [[0, "회원 선택 (비우기)"], ...members.filter((m) => m.id === id || !used.has(m.id)).map((m) => [m.id, label(m)])];
      const choose = (i) => (v) => { E.picks[k][i] = +v; E.orderSolo = []; persist(); draw(); };
      const pick = (id, i) => { const m = id ? byId.get(id) : null; const b = h("button", { type: "button", class: "ye-pk" + (m ? "" : " e"), "aria-label": `${k + 1}팀 ${i + 1}번 회원` }, m ? label(m) : "회원 선택"); b.onclick = () => openPick(b, opts(id), id, choose(i)); return b; };
      // 휴대폰 세로: 팀을 한 행(1팀~n팀)에 세로 줄로, 칸에는 이름·에버를 두 줄로 보이고 누르면 목록이 열림
      if (nr) return h("div", { class: "ye-card" }, h("div", { class: "ye-th" }, h("b", {}, `${k + 1}팀`), h("small", {}, `${ids.filter(Boolean).length}명`), h("small", {}, base ? f1(base / ids.filter(Boolean).length) : "-")),
        ids.map((id, i) => { const m = id ? byId.get(id) : null; const c = h("button", { type: "button", class: "ye-mc" + (m ? "" : " e"), "aria-label": `${k + 1}팀 ${i + 1}번 회원` }, h("span", {}, m ? m.name : "선택"), h("small", {}, m ? fe(m.ever) : "▾")); c.onclick = () => openPick(c, opts(id), id, choose(i)); return c; }));
      return h("div", { class: "ye-card" }, h("div", { class: "ye-ch" }, h("span", {}, `${k + 1}팀`), h("small", {}, ids.some(Boolean) ? `${ids.filter(Boolean).length}명 · 평균에버 ${f1(base / ids.filter(Boolean).length)}` : "")),
        ids.map(pick));
    });
    const cols = nr ? E.teams : Math.min(E.teams, window.innerWidth >= 1100 ? E.teams : Math.min(4, E.teams));
    frame(h("div", { class: "ye-grid" + (nr ? " ye-row" : ""), style: `--cols:${cols}` }, cards), [
      btn("이전", () => go(1)),
      h("span", { class: "info" }, ready() ? `선택 ${chosen().length} / ${E.teams * E.size}` : "팀마다 1명 이상 골라 주세요"),
      h("span", { class: "g" }, btn("Reset", () => { if (!confirm("팀별 회원 선택을 모두 지울까요?")) return; E.picks = []; E.orderSolo = []; fitPicks(); persist(); draw(); }, "rs", !chosen().length),
        btn(narrow() ? "대진표" : "대진표 만들기", () => { sortSolo(); go(3); }, "p", !ready())),
    ]);
  }

  function step3() {
    const nr = narrow();
    const live = []; // 점수를 바꿀 때 계산 칸만 다시 채움(입력 칸은 그대로 → 커서 유지)
    const update = () => { const data = E.mode === "solo" ? new Map(solo().map((p) => [p.id, p])) : teams(); live.forEach((fn) => fn(data)); };
    const inputs = [];
    let showTeam = null; // 휴대폰 세로 팀전: 다음 칸이 다른 팀이면 그 팀 탭을 열어요
    const seq = () => inputs.map((x) => ({ x, t: E.picks.findIndex((p) => p.includes(x.ye.id)) })).map((o) => ({ ...o, m: E.picks[o.t].indexOf(o.x.ye.id) }))
      .sort((a, b) => a.t - b.t || a.x.ye.g - b.x.ye.g || a.m - b.m); // 팀 → 게임 → 팀원 순(세로 방향)
    const nextOf = (e) => { const l = seq(), i = l.findIndex((o) => o.x === e); return i >= 0 ? l[i + 1] : null; };
    const goNext = (e) => { const n = nextOf(e); if (!n) return false; if (showTeam && n.x.closest(".ye-card[hidden]")) showTeam(n.t); n.x.focus(); return true; };
    const input = (id, g) => {
      const e = h("input", { inputmode: "numeric", maxlength: "3", "aria-label": `${byId.get(id).name} ${g + 1}게임`, value: (E.scores[id] || [])[g] || "" });
      e.oninput = () => {
        let v = e.value.replace(/\D/g, "").slice(0, 3);
        if (v.length === 3 && +v > 300) { toast("점수는 1~300점까지만 입력할 수 있어요."); v = v.slice(0, 2); }
        e.value = v; (E.scores[id] = E.scores[id] || [])[g] = v; persist(); update();
        if (v.length === 3) goNext(e);
      };
      e.onfocus = () => { try { e.select(); } catch {} };
      e.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); if (!goNext(e)) e.blur(); } };
      e.setAttribute("enterkeyhint", "next");
      e.ye = { id, g }; inputs.push(e); return h("td", {}, e);
    };
    const cell = (fn, extra = "") => { const td = h("td", {}); live.push((d) => { const [t, c] = fn(d); td.textContent = t; td.className = [extra, c].filter(Boolean).join(" "); }); return td; };
    const nameCell = (m) => h("td", { class: "nm" }, nr ? [m.name, h("small", {}, `(${fe(m.ever)})`)] : label(m));
    const head = (cols) => [h("colgroup", {}, cols.map(([, w]) => h("col", w ? { style: `width:${w}` } : {}))), h("thead", {}, h("tr", {}, cols.map(([t]) => h("th", {}, t))))];
    const games = GAMES.map((g) => [`${g + 1}G`, ""]);
    let body;
    if (E.mode === "solo") {
      const order = soloOrder(solo());
      const cols = nr ? [["순위", "9%"], ["회원명", "23%"], ...games, ["Total", "12%"], ["편차", "12%"]]
        : [["순위", "7%"], ["회원명", "19%"], ["팀", "7%"], ...games, ["Total", "9%"], ["Avg", "9%"], ["에버 편차", "11%"]];
      const rows = order.map((p) => {
        const get = (d) => d.get(p.id);
        const rank = cell((d) => [get(d).rank == null ? "-" : String(get(d).rank), ""]);
        const tr = h("tr", {}, rank, nameCell(p.m), nr ? null : h("td", {}, `${p.team + 1}팀`), GAMES.map((g) => input(p.id, g)),
          cell((d) => [get(d).total == null ? "-" : String(get(d).total), ""]),
          nr ? null : cell((d) => [f1(get(d).avg), ""]),
          cell((d) => [signed(get(d).dev, 0), cls(get(d).dev)]));
        live.push((d) => { const r = get(d).rank; tr.className = r && r <= 3 ? "t" + r : ""; });
        return tr;
      });
      const tbody = h("tbody", {}, rows);
      body = h("table", {}, head(cols), tbody);
      // 점수 입력칸에서 벗어나면 에버 편차 순으로 다시 줄 세움(입력 중에는 줄이 움직이지 않음)
      const byRow = new Map(order.map((p, i) => [p.id, rows[i]]));
      tbody.addEventListener("focusout", () => setTimeout(() => {
        if (!tbody.isConnected || (document.activeElement && tbody.contains(document.activeElement) && document.activeElement.tagName === "INPUT")) return;
        sortSolo(); persist(); E.orderSolo.forEach((id) => { const tr = byRow.get(id); if (tr) tbody.append(tr); });
      }, 250));
    } else {
      const list = teams(), tight = !nr && window.innerWidth < 1400; // 3열이 좁으면 글자·칸을 줄이고 에버는 이름 아래에
      const cards = list.map((t, k) => {
                const lr = h("span", { class: "ye-lr" }); live.push((d) => (lr.textContent = `${tight ? "Rank" : "Last Rank"} : ${d[k].rank == null ? "-" : d[k].rank + "위"}`));
        const cols = [["회원명", tight ? "20%" : nr ? "22%" : "28%"], ...games, ["Total", tight ? "15%" : nr ? "13%" : "12%"], ["Avg", nr || tight ? "13%" : "12%"]];
        const rows = t.ps.map((p, i) => h("tr", {}, tight ? h("td", { class: "nm" }, p.m.name, h("small", {}, `(${fe(p.m.ever)})`)) : nameCell(p.m), GAMES.map((g) => input(p.id, g)),
          cell((d) => [d[k].ps[i].total == null ? "-" : String(d[k].ps[i].total), ""]), cell((d) => [f1(d[k].ps[i].avg), ""])));
        const ta = h("tr", { class: "ta" }, h("td", { class: "nm" }, nr || tight ? ["T_Avg", h("small", {}, `(${f1(teamEver(t))})`)] : `T_Avg(${f1(teamEver(t))})`), GAMES.map((g) => cell((d) => [f1(d[k].game[g].avg), ""])),
          cell((d) => [d[k].total == null ? "-" : won(d[k].total), ""]), cell((d) => [f1(d[k].avg), ""]));
        const dv = h("tr", { class: "dv" }, h("td", { class: "nm" }, tight ? "편차" : "에버 편차"), GAMES.map((g) => cell((d) => [signed(d[k].game[g].dev), cls(d[k].game[g].dev)])),
          h("td", {}), cell((d) => [signed(d[k].dev, 0), cls(d[k].dev)]));
        const rk = h("tr", { class: "rk" }, h("td", { class: "nm" }, tight || nr ? "순위" : "Ranking"), GAMES.map((g) => cell((d) => [d[k].gameRank[g] == null ? "-" : d[k].gameRank[g] + "위", ""])),
          cell((d) => [d[k].rank == null ? "-" : d[k].rank + "위", ""]), h("td", {}));
        return h("div", { class: "ye-card" }, h("div", { class: "ye-ch" }, h("span", {}, `${k + 1}팀(${f1(teamEver(t))})`), lr),
          h("table", {}, head(cols), h("tbody", {}, rows, ta, dv, rk)));
      });
      if (nr) { // 휴대폰 세로: 팀 탭(1팀~6팀)으로 한 팀씩, 옆으로 밀어도 넘어감
        E.tab = Math.min(Math.max(0, E.tab | 0), cards.length - 1);
        const show = (i) => { E.tab = (i + cards.length) % cards.length; saveLocal(); cards.forEach((c, k) => (c.hidden = k !== E.tab)); [...tabs.children].forEach((b, k) => b.classList.toggle("on", k === E.tab)); fitRows(); };
        const tabs = h("div", { class: "ye-tabs" }, cards.map((_, i) => h("button", { type: "button", class: i === E.tab ? "on" : "", onclick: () => show(i) }, `${i + 1}팀`)));
        cards.forEach((c, k) => (c.hidden = k !== E.tab));
        showTeam = show;
        const area = h("div", {}, tabs, cards);
        let x0 = null, y0 = 0;
        area.addEventListener("touchstart", (e) => { if (e.target.tagName !== "INPUT") { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } else x0 = null; }, { passive: true });
        area.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) show(E.tab + (dx < 0 ? 1 : -1)); }, { passive: true });
        body = area;
      } else body = h("div", { class: "ye-grid" + (tight ? " tight" : ""), style: "--cols:3" }, cards); // 가로: 1~3팀 첫 행, 4~6팀 둘째 행
    }
    frame(body, [
      btn(nr ? "이전" : "이전: 회원 변경", () => go(2)),
      h("span", { class: "g" }, btn(nr ? "이미지" : "결과 이미지 저장", saveImage), btn("저장", () => { sortSolo(); saveStep(); draw(); }), btn("Clear", clearGames, "rs"), btn(nr ? "결과" : "다음: 결과", () => { sortSolo(); go(4); }, "p")),
    ]);
    update();
    fitRows();
  }

  /* 3단계를 한 화면에: 기기 화면 높이에 맞춰 줄 높이·글자를 줄임(읽을 수 있는 최소 높이까지, 그래도 넘치면 밀어서 봄) */
  function fitRows() {
    const wrap = root.querySelector(".ye"), bd = root.querySelector(".ye-bd");
    if (!wrap || !bd || E.step !== 3) return;
    wrap.classList.add("fit");
    for (let rh = 34; rh >= 16; rh--) {
      wrap.style.setProperty("--rh", rh + "px"); wrap.style.setProperty("--fs", Math.min(14, Math.max(10, Math.round(rh * 0.6))) + "px");
      wrap.classList.toggle("cramped", rh < 27);
      if (bd.scrollHeight <= bd.clientHeight + 1) break;
    }
  }

  /* ---------- 시상 목록 · 정산 ---------- */
  const AWARDS = [["hg", "하이게임"], ["hs", "하이시리즈"], ["luck", "행운상"], ["last", "꼴찌상"]];
  const won = (v) => Number(v || 0).toLocaleString("ko-KR");
  const teamEver = (t) => (t.ps.length ? t.base / t.ps.length : null); // 팀 평균에버(팀원 누적에버의 평균)
  /* 시상 순위: 직접 지정한 순위가 우선, 나머지는 점수(편차) 순으로 빈 순위를 차례로. 제외(-1)는 순위 없음 */
  function awardOrder(list, manual, keyOf) {
    const taken = new Set(list.map((x) => manual[keyOf(x)]).filter((v) => v > 0));
    let next = 1;
    list.forEach((x) => { const m = manual[keyOf(x)]; x.auto = null; if (m > 0) x.aw = m; else if (m === -1) x.aw = null; else { while (taken.has(next)) next++; x.aw = x.dev == null ? null : next++; } });
    return list.slice().sort((a, b) => (a.aw || 999) - (b.aw || 999));
  }
  const bySort = (a, b) => (a.rank || 999) - (b.rank || 999) || (b.total || 0) - (a.total || 0);
  const rankPrize = (v) => (typeof v === "number" || v == null ? { goods: "", amt: v || 0 } : v); // 예전 저장값(금액만)도 그대로 씀
  function result() {
    const r = (E.result = E.result || {}); // 같은 객체를 계속 씀(입력칸이 붙잡고 있는 값이 사라지지 않게)
    // 목록(배열)은 바꿔치기하지 않고 그대로 씀(화면의 입력칸·단추가 붙잡고 있음)
    ["team", "solo"].forEach((k) => { if (!r[k] || !r[k].length) r[k] = [rankPrize(), rankPrize(), rankPrize()]; else r[k].forEach((v, i) => { if (!v || typeof v !== "object") r[k][i] = rankPrize(v); }); });
    if (!r.awards) r.awards = AWARDS.map(([key, name]) => ({ key, name, who: 0, note: "", goods: "", prize: 0 }));
    if (!r.donate) r.donate = [{ name: "", memo: "", amt: 0 }];
    if (!r.sponsor) r.sponsor = [{ name: "", memo: "", qty: "" }];
    if (!r.income) r.income = [{ name: "참가비", memo: "", amt: 0 }];
    if (!r.expense) r.expense = [{ name: "게임비", memo: "", amt: 0 }, { name: "락카비용", memo: "", amt: 0 }];
    r.memo = r.memo || "";
    r.solo.forEach((v, i) => { if (!v.rank) v.rank = i + 1; }); r.solo.sort((a, b) => a.rank - b.rank); // 개인전 시상은 고른 순위(1,2,3,5,8 …)만
    r.teamRank = r.teamRank || {}; r.soloRank = r.soloRank || {};
    return r;
  }
  function autoAward(key, players) { // 하이게임·하이시리즈는 점수에서 자동으로
    let best = null;
    players.forEach((p) => { const v = key === "hg" ? Math.max(0, ...p.sc.map((x) => x || 0)) : key === "hs" ? p.total || 0 : 0; if (v > 0 && (!best || v > best.v)) best = { id: p.id, v }; });
    return best;
  }
  const isCustom = (a) => !AWARDS.some(([k]) => k === a.key);
  const sumOf = (l) => sum(l.map((x) => x.amt || 0));
  function report() {
    const r = result(), players = awardOrder(solo().sort(bySort), r.soloRank, (p) => p.id), team = awardOrder(teams().sort(bySort), r.teamRank, (t) => t.k);
    const awards = r.awards.map((a) => { const au = autoAward(a.key, players), id = a.who || (au ? au.id : 0); return { a, au, id, name: id && byId.has(id) ? byId.get(id).name : "", note: a.note || (au && id === au.id ? String(au.v) : "") }; });
    const amtOf = (list, x) => (x.aw && list[x.aw - 1] && list[x.aw - 1].amt) || 0;
    const soloList = r.solo.map((z) => ({ z, p: players.find((p) => p.aw === z.rank) || null }));
    const teamPrize = sum(team.map((t) => amtOf(r.team, t))), soloPrize = sum(soloList.map((o) => (o.p && o.z.amt) || 0)), etcPrize = sum(r.awards.map((a) => a.prize || 0));
    const prize = teamPrize + soloPrize + etcPrize, donate = sumOf(r.donate), income = sumOf(r.income), expense = sumOf(r.expense);
    return { r, players, team, awards, soloList, teamPrize, soloPrize, etcPrize, prize, donate, income, expense, balance: donate + income - prize - expense };
  }
  const teamNames = (t) => t.ps.map((p) => p.m.name).join("·");

  const money = (obj, key, after) => {
    const e = h("input", { class: "money", inputmode: "numeric", value: obj[key] ? won(obj[key]) : "", placeholder: "0", "aria-label": "금액" });
    e.oninput = () => { const n = +e.value.replace(/\D/g, "").slice(0, 9) || 0; e.value = n ? won(n) : ""; obj[key] = n; persist(); if (after) after(); };
    return e;
  };
  const txt = (obj, key, placeholder, extra = "") => {
    const e = h("input", { class: "txt " + extra, placeholder, value: obj[key] || "", maxlength: "40", "aria-label": placeholder });
    e.oninput = () => { obj[key] = e.value; persist(); };
    return e;
  };
  const delBtn = (list, i) => h("button", { type: "button", class: "ye-del", "aria-label": "줄 삭제", onclick: () => { list.splice(i, 1); persist(); draw(); } }, "✕");
  const addBtn = (label2, fn) => h("button", { type: "button", class: "ye-link", onclick: () => { fn(); persist(); draw(); } }, label2);
  const listBox = (title, total, rows, add) => h("section", { class: "ye-sec" }, h("div", { class: "ye-sh" }, h("b", {}, title), total), h("div", { class: "ye-card ye-list" }, rows, add));

  /* 1단계의 시상 목록: 팀전 · 개인전 · 그 외 */
  function prizeSetup() {
    const r = result();
    const sums = [h("small", {}), h("small", {}), h("small", {})], all = h("span", {});
    const upd = () => {
      const t = sum(r.team.map((x) => x.amt || 0)), s = sum(r.solo.map((x) => x.amt || 0)), a = sum(r.awards.map((x) => x.prize || 0));
      [t, s, a].forEach((v, i) => (sums[i].textContent = `${won(v)}원`)); all.textContent = `${won(t + s + a)}원`;
    };
    const rank = (title, list, k) => listBox(title, sums[k], list.map((p, i) => h("div", { class: "ye-ln" }, h("b", { class: "k" }, `${i + 1}위`), txt(p, "goods", "상품·비고"), money(p, "amt", upd), delBtn(list, i))), addBtn("+ 순위 추가", () => list.push(rankPrize())));
    const soloBox = () => {
      const have = new Set(r.solo.map((p) => p.rank)), max = Math.max(members.length, ...have);
      const add = sel([[0, "+ 순위 추가 (순위 고르기)"], ...Array.from({ length: max }, (_, i) => i + 1).filter((n) => !have.has(n)).map((n) => [n, `${n}위 추가`])], 0, (v) => { if (!+v) return; r.solo.push({ rank: +v, goods: "", amt: 0 }); r.solo.sort((a, b) => a.rank - b.rank); persist(); draw(); }, "개인전 시상 순위 추가");
      add.className = "addrank";
      const del = (p, i) => h("button", { type: "button", class: "ye-del", "aria-label": `${p.rank}위 삭제`, onclick: () => { r.solo.splice(i, 1); Object.keys(r.soloRank).forEach((id) => { if (r.soloRank[id] === p.rank) delete r.soloRank[id]; }); persist(); draw(); } }, "✕");
      return listBox("개인전 시상", sums[1], r.solo.map((p, i) => h("div", { class: "ye-ln" }, h("b", { class: "k" }, `${p.rank}위`), txt(p, "goods", "상품·비고"), money(p, "amt", upd), del(p, i))), add);
    };
    const etc = listBox("그 외 시상", sums[2], r.awards.map((a, i) => h("div", { class: "ye-ln" }, isCustom(a) ? txt(a, "name", "시상 이름", "nm") : h("b", { class: "nm" }, a.name), txt(a, "goods", "상품"), money(a, "prize", upd), delBtn(r.awards, i))),
      addBtn("+ 시상 항목 추가", () => r.awards.push({ key: "c" + Date.now(), name: "", who: 0, note: "", goods: "", prize: 0 })));
    upd();
    const cols = narrow() ? 1 : window.innerWidth >= 1100 ? 3 : 2; if (cols === 2) etc.style.gridColumn = "1 / -1"; // 폭이 좁으면 그 외 시상은 아래 한 줄 전체
    return [h("div", { class: "ye-grid ye-res", style: `--cols:${cols}` }, rank("팀전 시상", r.team, 0), soloBox(), etc),
      h("div", { class: "ye-total" }, h("span", {}, "시상금 예정 합계"), all)];
  }

  /* 4단계 결과: 순위(자동)에 1단계 시상금이 붙고, 받는 회원만 확인 */
  let showAllSolo = false;
  function step4() {
    const nr = narrow(), d = report(), r = d.r;
    const totalEl = h("span", { class: "info" });
    const updTotal = () => (totalEl.textContent = `시상금 합계 ${won(report().prize)}원`);
    // 시상 목록보다 순위가 많을 때는, 금액을 직접 적은 경우에만 그 순위를 목록에 추가
    const prizeCell = (list, i) => { const p = list[i] || rankPrize(); return money(p, "amt", () => { while (list.length < i) list.push(rankPrize()); list[i] = p; persist(); updTotal(); }); };
    const sec = (title, right, ...kids) => h("section", { class: "ye-sec" }, h("div", { class: "ye-sh" }, h("b", {}, title), h("small", {}, right)), ...kids);
    const tbl = (widths, rows) => h("div", { class: "ye-card" }, h("table", {}, h("colgroup", {}, widths.map((w) => h("col", w ? { style: `width:${w}` } : {}))), h("tbody", {}, rows)));
    const goods = (p) => (p && p.goods ? ` · ${p.goods}` : "");
    // 시상 순위를 직접 지정(자동 / n위 / 제외)
    const rankSel = (manual, key, x, count, name) => { const v = manual[key] || 0; const e = sel([[0, x.aw && !v ? `${x.aw}위` : "자동"], ...Array.from({ length: count }, (_, i) => [i + 1, `${i + 1}위 지정`]), [-1, "제외"]], v, (nv) => { if (+nv) manual[key] = +nv; else delete manual[key]; persist(); draw(); }, `${name} 시상 순위`); e.className = "rank" + (v ? " set" : ""); return e; };
    const pz = (list, x) => (x.aw ? list[x.aw - 1] : null);
    const moneyCell = (list, x) => h("td", {}, x.aw ? prizeCell(list, x.aw - 1) : "-");
    const teamSec = sec("팀전 순위", "시상금", tbl(["22%", "", "30%"], d.team.map((t) => h("tr", {}, h("td", {}, rankSel(r.teamRank, t.k, t, d.team.length, `${t.k + 1}팀`)), h("td", { class: "nm" }, `${t.k + 1}팀(${f1(teamEver(t))})${goods(pz(r.team, t))}`, h("small", {}, teamNames(t)), h("small", { class: "dv" }, `에버 ${f1(t.avg)} · 편차 `, h("b", { class: cls(t.dev) }, signed(t.dev, 0)))), moneyCell(r.team, t)))));
    // 개인전: 1단계 시상 목록에 있는 순위만, 받는 회원은 자동(편차 순) 또는 직접 지정
    const pickFor = (n, p) => { const v = p && r.soloRank[p.id] === n ? p.id : 0; const e = sel([[0, p && !v ? `자동: ${label(p.m)}` : "자동"], ...d.players.map((x) => [x.id, label(x.m)])], v, (nv) => { Object.keys(r.soloRank).forEach((id) => { if (r.soloRank[id] === n) delete r.soloRank[id]; }); if (+nv) r.soloRank[+nv] = n; persist(); draw(); }, `${n}위 받는 회원`); e.className = "rank" + (v ? " set" : ""); return e; };
    const excluded = d.players.filter((p) => r.soloRank[p.id] === -1);
    const exSel = sel([[0, "+ 시상 제외 회원"], ...d.players.filter((p) => r.soloRank[p.id] !== -1).map((p) => [p.id, p.m.name])], 0, (v) => { if (+v) r.soloRank[+v] = -1; persist(); draw(); }, "시상 제외 회원");
    exSel.className = "addrank";
    const soloSec = sec("개인전 시상", "시상금", tbl(["16%", "", "32%"], d.soloList.map(({ z, p }) => h("tr", {}, h("td", {}, `${z.rank}위`),
        h("td", { class: "nm" }, pickFor(z.rank, p), h("small", { class: "dv" }, p ? `에버 ${f1(p.avg)} · 편차 ` : "해당 없음", p ? h("b", { class: cls(p.dev) }, signed(p.dev, 0)) : null, z.goods ? ` · ${z.goods}` : "")),
        h("td", {}, p ? money(z, "amt", updTotal) : "-")))),
      exSel, excluded.length ? h("div", { class: "ye-chips" }, excluded.map((p) => h("button", { type: "button", onclick: () => { delete r.soloRank[p.id]; persist(); draw(); } }, `제외: ${p.m.name} ✕`))) : null);
    const awardRows = d.awards.map(({ a, au }) => {
      const who = sel([[0, au && byId.has(au.id) ? `자동: ${byId.get(au.id).name}` : "회원 선택"], ...members.map((m) => [m.id, m.name])], a.who, (v) => { a.who = +v; persist(); draw(); }, `${a.name || "시상"} 회원`);
      return h("div", { class: "ye-aw" }, h("div", { class: "n" }, h("b", {}, a.name || "시상"), h("small", {}, a.goods || "")),
        h("div", { class: "f" }, who, txt(a, "note", au && !a.who ? String(au.v) : "내용"), money(a, "prize", updTotal)));
    });
    const etcSec = sec("그 외 시상", "회원 · 내용 · 시상금", ...awardRows);
    updTotal();
    frame(h("div", { class: "ye-grid ye-res", style: `--cols:${nr ? 1 : window.innerWidth >= 1000 ? 3 : 2}` }, teamSec, soloSec, etcSec), [
      btn("이전", () => go(3)), totalEl,
      h("span", { class: "g" }, btn("저장", () => saveStep()), btn(nr ? "정산" : "다음: 정산·보고", () => go(5), "p")),
    ]);
  }

  /* 5단계 정산·보고: 찬조금 · 협찬 · 기타 수입 · 지출을 직접 입력한 뒤 보고 이미지를 만듦 */
  function step5() {
    const nr = narrow(), r = result();
    const sums = [h("small", {}), h("small", {}), h("small", {}), h("small", {})], line = h("span", {}), bal = h("span", {});
    const upd = () => {
      const d = report();
      sums[0].textContent = `${won(d.donate)}원`; sums[1].textContent = `${r.sponsor.filter((x) => x.name || x.memo).length}건`; sums[2].textContent = `${won(d.income)}원`; sums[3].textContent = `${won(d.expense)}원`;
      line.textContent = `수입 ${won(d.donate + d.income)} − 시상금 ${won(d.prize)} − 지출 ${won(d.expense)}`;
      bal.textContent = `잔액 ${d.balance < 0 ? "−" : ""}${won(Math.abs(d.balance))}원`; bal.className = d.balance < 0 ? "dn" : "";
    };
    const moneyList = (title, list, k, ph1, ph2, addText) => listBox(title, sums[k], list.map((x, i) => h("div", { class: "ye-ln" }, txt(x, "name", ph1, "nm"), txt(x, "memo", ph2), money(x, "amt", upd), delBtn(list, i))), addBtn(addText, () => list.push({ name: "", memo: "", amt: 0 })));
    const sponsor = listBox("협찬 내역", sums[1], r.sponsor.map((x, i) => { const a = txt(x, "name", "협찬처", "nm"), b = txt(x, "memo", "품목"), c = txt(x, "qty", "수량", "qty"); a.addEventListener("input", upd); b.addEventListener("input", upd); return h("div", { class: "ye-ln" }, a, b, c, delBtn(r.sponsor, i)); }),
      addBtn("+ 협찬 추가", () => r.sponsor.push({ name: "", memo: "", qty: "" })));
    const memo = h("textarea", { class: "ye-memo", placeholder: "총평, 공지, 잔액 처리 등 자유 입력", maxlength: "500" }); memo.value = r.memo; memo.oninput = () => { r.memo = memo.value; persist(); };
    const grid = h("div", { class: "ye-grid ye-res", style: `--cols:${nr ? 1 : 2}` },
      moneyList("찬조금 (수입)", r.donate, 0, "찬조자", "내용", "+ 찬조 추가"), sponsor,
      moneyList("기타 수입", r.income, 2, "항목", "내용", "+ 수입 추가"), moneyList("지출", r.expense, 3, "항목", "내용", "+ 지출 추가"));
    upd();
    frame([grid, h("div", { class: "ye-total" }, line, bal), h("div", { class: "ye-sh" }, h("b", {}, "기타 내용")), memo], [
      btn("이전", () => go(4)),
      h("span", { class: "g" }, btn("저장", () => saveStep()), btn(nr ? "미리보기" : "보고 미리보기", previewReport), btn(nr ? "보고 JPG" : "결산 보고 JPG 만들기", saveReport, "p")),
    ]);
  }

  /* ---------- 결산 보고 JPG (세로) ---------- */
  function paintReport(x, W) {
    const d = report(), r = d.r, PAD = 40, IN = W - PAD * 2, now = new Date(), day = "일월화수목금토"[now.getDay()];
    let y = 0;
    const rect = (px, py, w, hh, c) => { x.fillStyle = c; x.fillRect(px, py, w, hh); };
    const text = (t, px, py, size, color, align = "center", bold = false, max) => { x.font = `${bold ? "bold " : ""}${size}px sans-serif`; x.fillStyle = color; x.textAlign = align; x.textBaseline = "middle"; x.fillText(String(t), px, py, max); };
    rect(0, 0, W, 210, "#1c2c4a");
    text(S.programTitle || "볼링 클럽", W / 2, 52, 28, "#c9d6ea");
    text(`${now.getFullYear()}년 연말결산 보고`, W / 2, 112, 54, "#fff", "center", true, IN);
    text(`${todayStr().replace(/-/g, ".")} (${day}) · 참가 ${d.players.length}명 · ${d.team.length}팀`, W / 2, 170, 28, "#c9d6ea");
    y = 236;
    const title = (t, right) => { rect(PAD, y, 9, 36, "#c99a35"); text(t, PAD + 24, y + 19, 32, "#1c2c4a", "left", true); if (right) text(right, W - PAD, y + 19, 26, "#53647d", "right", true); y += 52; };
    const table = (cols, rows) => {
      const all = cols.reduce((a, c) => a + c[1], 0), k = IN / all;
      const row = (vals, fill, color, bold) => { if (fill) rect(PAD, y, IN, 48, fill); let cx = PAD; vals.forEach((v, i) => { const w = cols[i][1] * k; text(v, cx + w / 2, y + 25, 24, color, "center", bold, w - 14); cx += w; }); rect(PAD, y + 47, IN, 1, "#e3e9f1"); y += 48; };
      row(cols.map((c) => c[0]), "#1c2c4a", "#fff", true);
      rows.forEach((r2) => row(r2.v, r2.fill, "#1c2c4a", false));
      y += 28;
    };
    const medal = (rank) => (rank && rank <= 3 ? ["#fbf0cf", "#eef1f5", "#f7ebe0"][rank - 1] : null);
    const mn = (v) => (v ? won(v) : "-"), rk = (v) => (v == null ? "-" : v), am = (p) => mn(p && p.amt);
    // 팀전(왼쪽)·개인전(오른쪽) 시상을 2열로
    const GAP = 24, CW = (IN - GAP) / 2, top = y;
    const column = (px, name, total, cols, rows) => {
      let cy = top;
      rect(px, cy, 8, 34, "#c99a35"); text(name, px + 20, cy + 18, 30, "#1c2c4a", "left", true); text(total, px + CW, cy + 18, 24, "#53647d", "right", true); cy += 50;
      const all = cols.reduce((n, c) => n + c[1], 0), k = CW / all;
      const line = (cells, hh, fill, color, bold) => {
        if (fill) rect(px, cy, CW, hh, fill);
        let cx = px;
        cells.forEach((c, i) => { const w = cols[i][1] * k, [v1, v2] = Array.isArray(c) ? c : [c, ""]; text(v1, cx + w / 2, cy + (v2 ? hh * 0.34 : hh / 2), 22, color, "center", bold, w - 8); if (v2) text(v2, cx + w / 2, cy + hh * 0.73, 18, "#53647d", "center", false, w - 8); cx += w; });
        rect(px, cy + hh - 1, CW, 1, "#e3e9f1"); cy += hh;
      };
      line(cols.map((c) => c[0]), 46, "#1c2c4a", "#fff", true);
      rows.forEach((o) => line(o.v, o.hh, o.fill, "#1c2c4a", false));
      return cy;
    };
    const L = column(PAD, "팀전 시상", `${won(d.teamPrize)}원`, [["순위", 52], ["팀 (팀원)", 210], ["에버", 84], ["편차", 80], ["시상금", 92]], // 팀명(팀 평균에버), 에버 = 당일 팀 평균
      d.team.map((t) => { const p = t.aw ? r.team[t.aw - 1] : null; return { hh: 66, fill: medal(t.aw), v: [rk(t.aw), [`${t.k + 1}팀(${f1(teamEver(t))})${p && p.goods ? " · " + p.goods : ""}`, teamNames(t)], f1(t.avg), signed(t.dev, 0), am(p)] }; }));
    const R = column(PAD + CW + GAP, "개인전 시상", `${won(d.soloPrize)}원`, [["순위", 52], ["회원명", 186], ["에버", 92], ["편차", 90], ["시상금", 100]], // 회원명(평균에버), 에버 = 당일 평균
      d.soloList.map(({ z, p }) => { const nm2 = p ? `${p.m.name}(${fe(p.m.ever)})` : "-"; return { hh: z.goods ? 62 : 44, fill: medal(z.rank), v: [z.rank, z.goods ? [nm2, z.goods] : nm2, p ? f1(p.avg) : "-", p ? signed(p.dev, 0) : "-", p ? am(z) : "-"] }; }));
    y = Math.max(L, R) + 30;
    const aw = d.awards.filter((w) => w.name || w.note || w.a.prize || w.a.goods);
    if (aw.length) { title("그 외 시상", `${won(d.etcPrize)}원`); table([["시상", 250], ["회원 / 내용", 410], ["상품", 230], ["시상금", 190]], aw.map((w) => ({ v: [w.a.name || "시상", [w.name, w.note].filter(Boolean).join(" ") || "-", w.a.goods || "-", mn(w.a.prize)] }))); }
    const moneyTable = (name, head, list, total) => { const l = list.filter((v) => v.amt || v.memo); if (!l.length) return; title(name, `${won(total)}원`); table([[head, 300], ["내용", 560], ["금액", 220]], l.map((v) => ({ v: [v.name || "-", v.memo || "-", mn(v.amt)] }))); };
    moneyTable("찬조금", "찬조자", r.donate, d.donate);
    const sp = r.sponsor.filter((v) => v.name || v.memo);
    if (sp.length) { title("협찬 내역", `${sp.length}건`); table([["협찬처", 300], ["품목", 560], ["수량", 220]], sp.map((v) => ({ v: [v.name || "-", v.memo || "-", v.qty || "-"] }))); }
    moneyTable("기타 수입", "항목", r.income, d.income);
    moneyTable("지출", "항목", r.expense, d.expense);
    title("정산");
    const sline = (a, b, fill, bold, color = "#1c2c4a") => { rect(PAD, y, IN, 54, fill); text(a, PAD + 24, y + 28, 27, "#1c2c4a", "left", bold, IN * 0.68); text(b, W - PAD - 24, y + 28, 27, color, "right", bold); rect(PAD, y + 53, IN, 1, "#dbe2ec"); y += 54; };
    sline(`수입 합계  (찬조금 ${won(d.donate)} + 기타 수입 ${won(d.income)})`, `${won(d.donate + d.income)}원`, "#f3f7fd", false);
    sline(`지출 합계  (시상금 ${won(d.prize)} + 비용 ${won(d.expense)})`, `${won(d.prize + d.expense)}원`, "#f3f7fd", false);
    sline("잔액", `${d.balance < 0 ? "−" : ""}${won(Math.abs(d.balance))}원`, "#fff7df", true, d.balance < 0 ? "#c83237" : "#1c2c4a");
    y += 30;
    if (r.memo.trim()) {
      title("기타 내용"); x.font = "26px sans-serif";
      const lines = [];
      r.memo.trim().split("\n").forEach((p) => { let cur = ""; for (const ch of p) { if (x.measureText(cur + ch).width > IN - 40) { lines.push(cur); cur = ch; } else cur += ch; } lines.push(cur); });
      const hh = lines.length * 40 + 30; x.strokeStyle = "#dbe2ec"; x.lineWidth = 2; x.strokeRect(PAD, y, IN, hh);
      lines.forEach((l, i) => text(l, PAD + 20, y + 35 + i * 40, 26, "#1c2c4a", "left")); y += hh + 30;
    }
    text("Bowling APP · 연말결산 이벤트", W / 2, y + 16, 22, "#9aa8b9"); y += 56;
    return Math.max(y, Math.round(W * 1.414));
  }
  function reportCanvas() {
    saveLocal();
    const W = 1080, c = document.createElement("canvas"); c.width = W; c.height = 12000;
    const H = paintReport(c.getContext("2d"), W);
    c.height = H; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); paintReport(x, W);
    return c;
  }
  const reportSet = () => [["보고", reportCanvas()], ["팀전 결과표", tablesCanvas("team")], ["개인전 결과표", tablesCanvas("solo")]];
  function previewReport() {
    const pics = reportSet().map(([t, c]) => h("figure", {}, h("figcaption", {}, t), h("img", { src: c.toDataURL("image/jpeg", 0.85), alt: `연말결산 ${t} 미리보기` })));
    const ov = h("div", { class: "ye-pv" }, h("div", { class: "bar" }, h("b", {}, "보고 미리보기 (3장)"), btn("JPG 저장", saveReport, "p"), btn("닫기", () => ov.remove())), h("div", { class: "pic" }, pics));
    root.querySelector(".ye").append(ov);
  }
  async function saveReport() {
    for (const [t, c] of reportSet()) { // 보고 · 팀전 결과표 · 개인전 결과표를 차례로 저장
      if (!(await download(c, `연말결산_${t.replace(/ /g, "_")}_${todayStr()}.jpg`, "image/jpeg", 0.92))) return;
      await new Promise((r) => setTimeout(r, 600));
    }
    toast("이미지 3장(보고·팀전 결과표·개인전 결과표)을 저장했어요.", 4200);
  }

  /* ---------- 결과 이미지(PNG) ---------- */
  function tables(mode) {
    if (mode === "solo") {
      const l = solo().sort((a, b) => (a.rank || 999) - (b.rank || 999) || (b.total || 0) - (a.total || 0));
      return [{ title: "개인전 순위", cols: [["순위", 70], ["회원명", 160], ["팀", 70], ["평균에버", 110], ...GAMES.map((g) => [`${g + 1}G`, 76]), ["Total", 90], ["Avg", 90], ["에버 편차", 110]],
        rows: l.map((p) => ({ fill: p.rank <= 3 ? ["#fbf0cf", "#eef1f5", "#f7ebe0"][p.rank - 1] : null, v: [p.rank == null ? "-" : p.rank, p.m.name, `${p.team + 1}팀`, fe(p.m.ever), ...p.sc.map((v) => v ?? "-"), p.total ?? "-", f1(p.avg), signed(p.dev, 0)] })) }];
    }
    return teams().map((t) => ({ title: `${t.k + 1}팀(${f1(teamEver(t))})   에버 편차 ${signed(t.dev, 0)}   Last Rank : ${t.rank == null ? "-" : t.rank + "위"}`,
      cols: [["회원명", 320], ...GAMES.map((g) => [`${g + 1}G`, 100]), ["Total", 120], ["Avg", 110]],
      rows: [...t.ps.map((p) => ({ v: [label(p.m), ...p.sc.map((v) => v ?? "-"), p.total ?? "-", f1(p.avg)] })),
        { fill: "#f3f7fd", v: [`T_Avg(${f1(teamEver(t))})`, ...t.game.map((g) => f1(g.avg)), t.total == null ? "-" : won(t.total), f1(t.avg)] },
        { v: ["에버 편차", ...t.game.map((g) => signed(g.dev)), "", signed(t.dev, 0)] },
        { fill: "#fff7df", v: ["Ranking", ...t.gameRank.map((r) => (r == null ? "-" : r + "위")), t.rank == null ? "-" : t.rank + "위", ""] }] }));
  }
  function tablesCanvas(mode) {
    const tb = tables(mode), W = 1090, RH = 46, PAD = 20;
    const H = 90 + tb.reduce((a, t) => a + 40 + RH * (t.rows.length + 1) + 24, 0) + 10;
    const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); x.fillStyle = "#1c2c4a"; x.fillRect(0, 0, W, 70);
    x.textBaseline = "middle"; x.fillStyle = "#fff"; x.font = "bold 30px sans-serif"; x.fillText(`${new Date().getFullYear()}년 연말결산 · ${mode === "solo" ? "개인전 결과표" : "팀전 결과표"}`, PAD, 36);
    let y = 90;
    tb.forEach((t) => {
      const sumW = t.cols.reduce((a, c2) => a + c2[1], 0), k = (W - PAD * 2) / sumW;
      x.textAlign = "left"; x.fillStyle = "#1c2c4a"; x.font = "bold 24px sans-serif"; x.fillText(t.title, PAD, y + 18); y += 40;
      const line = (vals, fill, color, bold) => {
        if (fill) { x.fillStyle = fill; x.fillRect(PAD, y, W - PAD * 2, RH); }
        let cx = PAD; x.textAlign = "center"; x.fillStyle = color; x.font = `${bold ? "bold " : ""}21px sans-serif`;
        vals.forEach((v, i) => { const w = t.cols[i][1] * k; x.fillText(String(v), cx + w / 2, y + RH / 2, w - 6); cx += w; });
        x.fillStyle = "#e3e9f1"; x.fillRect(PAD, y + RH - 1, W - PAD * 2, 1); y += RH;
      };
      line(t.cols.map((c2) => c2[0]), "#1c2c4a", "#fff", true);
      t.rows.forEach((r) => line(r.v, r.fill, "#1c2c4a", !!r.fill));
      y += 24;
    });
    return c;
  }
  const download = (canvas, name, type, q) => new Promise((done) => canvas.toBlob((blob) => { if (!blob) { toast("이미지를 만들지 못했어요."); return done(false); } const a = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); done(true); }, type, q));
  async function saveImage() {
    if (await download(tablesCanvas(E.mode), `연말결산_${E.mode === "solo" ? "개인전" : "팀전"}_${todayStr()}.png`, "image/png")) toast("결과 이미지를 저장했어요.");
  }

  /* 보기 전용(일반 회원): 입력칸·선택칸을 잠그고 바꾸는 단추는 숨김. 단계 이동·개인전/팀전 보기·이미지 저장은 그대로 */
  function readOnly(wrap) {
    wrap.classList.add("ro");
    wrap.querySelectorAll(".ye-bd input, .ye-bd textarea").forEach((e) => { e.readOnly = true; e.tabIndex = -1; });
    wrap.querySelectorAll(".ye-bd select, .ye-bd .ye-pk, .ye-bd .ye-mc").forEach((e) => (e.disabled = true));
    wrap.querySelectorAll(".ye-link, .ye-del, select.addrank, .ye-chips button").forEach((e) => (e.hidden = true));
    wrap.querySelectorAll(".ye-ft button.b").forEach((b) => { const t = b.textContent; if (t === "Reset" || t === "새로 시작" || t === "저장" || t === "Clear") b.hidden = true; });
  }
  setInterval(async () => { // 다른 운영진이 입력한 내용을 30초마다 반영(입력 중·저장 대기 중에는 건너뜀)
    if (document.hidden || SRV.dirty || SRV.pend || SRV.busy || !members.length) return;
    const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    try { const p = await pull(); if (p.changed && p.data) { applyServer(p.data); try { localStorage.setItem(KEY, JSON.stringify(E)); } catch {} draw(); } else status(savedMsg()); } catch {}
  }, 30000);
  function draw() {
    syncGames();
    const sc = root.querySelector(".ye-bd"), keep = sc ? [E.step, sc.scrollTop] : null;
    if (E.step > 1) fitPicks();
    if (E.step >= 3 && !ready()) E.step = 2;
    (E.step === 5 ? step5 : E.step === 4 ? step4 : E.step === 3 ? step3 : E.step === 2 ? step2 : step1)();
    if (keep && keep[0] === E.step) root.querySelector(".ye-bd").scrollTop = keep[1];
  }

  let shape = "";
  const shapeNow = () => `${narrow()}|${window.innerWidth >= 1000}|${window.innerWidth >= 1100}|${window.innerWidth >= 1400}`;
  window.addEventListener("resize", () => {
    if (!members.length || /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) return; // 자판이 올라와 화면이 줄어든 때는 다시 그리지 않음(입력 유지)
    if (shapeNow() === shape) return fitRows(); shape = shapeNow(); draw();
  });

  // 로그인 직후 서버 시각 차이 등으로 한 번 실패하면 잠시 뒤 다시 불러와요
  const retry = (p) => p.catch((e) => new Promise((r) => setTimeout(r, 2500)).then(() => { if (typeof albumBoxBoot !== "function") throw e; return albumBoxBoot(); }));
  retry(window.__albumData).then(async () => {
    loadMembers(); shape = shapeNow();
    try {
      const p = await pull();
      let pend = null; try { pend = localStorage.getItem(PEND); } catch {}
      if (p.data && SRV.canEdit && pend != null && +pend === SRV.version) { SRV.pend = true; } // 서버에 아직 저장하지 않은 이 기기 입력을 이어서 씀
      else if (p.data) { if (pend != null) { setPend(false); toast("이 기기에 임시 저장한 뒤 서버 자료가 바뀌어서 서버 자료로 불러왔어요.", 5000); } applyServer(p.data); } // 서버 자료가 기준
      else if (SRV.canEdit && E.picks && E.picks.some((t) => t && t.some(Boolean))) { setPend(true); } // 서버에 자료가 없으면 이 기기 입력을 그대로 씀(4·5단계 '저장' 때 서버로)
      else if (!SRV.canEdit) { const k = {}; VIEW.forEach((x) => (k[x] = E[x])); E = Object.assign(blank(), k); }
      status(SRV.pend ? pendMsg : savedMsg());
    } catch { SRV.canEdit = false; status("서버에 연결하지 못했어요 · 보기 전용", true); }
    if (E.step > 1) fitPicks();
    draw();
  }).catch(() => {
    root.textContent = "";
    root.append(h("div", { class: "ye-msg" }, h("p", {}, "클럽 자료를 불러오지 못했어요. 홈에서 로그인한 뒤 다시 열어 주세요."), h("p", {}, h("a", { href: "/" }, "홈으로"))));
  });
})();
