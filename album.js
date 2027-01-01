/* 기록앨범 만들기 (PC 클럽관리 입력 화면)
   모바일 볼링클럽 '기록앨범(ClubReportActivity)'을 웹으로 옮긴 화면이에요.
   선택한 항목을 1080×1920 한 장씩 그려서 JPG · PDF · 단독실행(독립뷰어 HTML)으로 만들어요.
   (club.js 다음, tablet.js 앞에서 불러와요.) */
(() => {
  "use strict";
  const LIBS = {
    html2canvas: "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
    jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
    jszip: "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
  };
  const loadLib = (k, test) => new Promise((res, rej) => {
    if (test()) return res();
    const url = (window.ALBUM_LIBS && window.ALBUM_LIBS[k]) || LIBS[k];
    const s = document.createElement("script"); s.src = url; s.onload = () => (test() ? res() : rej(new Error(k + " 로드 실패"))); s.onerror = () => rej(new Error("라이브러리를 불러오지 못했어요 (" + k + "). 인터넷 연결을 확인해 주세요."));
    document.head.append(s);
  });
  const need = { h2c: () => loadLib("html2canvas", () => !!window.html2canvas), pdf: () => loadLib("jspdf", () => !!(window.jspdf && window.jspdf.jsPDF)), zip: () => loadLib("jszip", () => !!window.JSZip) };

  /* ---------- 설정 ---------- */
  const PREF = "bcAlbumPrefs";
  const AL = { screen: "main", group: null, sel: new Set(), confirm: new Set(), qpick: new Set([0]), format: "jpg", maskName: false, maskPhone: true, mergePdf: true, running: false, outputs: [], status: "", progress: 0, items: [] };
  try { const p = JSON.parse(localStorage.getItem(PREF) || "{}"); ["format", "maskName", "maskPhone", "mergePdf"].forEach((k) => { if (p[k] != null) AL[k] = p[k]; }); } catch {}
  const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify({ format: AL.format, maskName: AL.maskName, maskPhone: AL.maskPhone, mergePdf: AL.mergePdf })); } catch {} };

  /* ---------- 자료 도우미 ---------- */
  const ko = new Intl.Collator("ko", { sensitivity: "base" });
  const today = () => todayStr();
  const Y = () => yearOf(today());
  /* 기록앨범에서 고른 연도(AL.year). 안 골랐으면 해당년도 — 홈 '기록앨범' 박스는 늘 해당년도 */
  const yr = () => AL.year || S.year;
  const past = () => yr() < Y();
  const ref = () => (past() ? `${yr()}-12-31` : today()); // 지난해 자료는 그해 말일 기준
  const dataYears = () => [...new Set([S.year, ...S.games.map((g) => yearOf(g.gameDate || "")), ...S.ledger.map((l) => yearOf(l.date || "")), ...S.fees.map((f) => f.year)])].filter((y) => y > 2000 && y <= S.year).sort((a, b) => b - a);
  const mn = (s) => +s.slice(5, 7), dn = (s) => +s.slice(8, 10);
  const won = (v) => Number(v || 0).toLocaleString("ko-KR");
  const signed = (v) => (v >= 0 ? "+" : "") + won(v);
  const withdrawn = (m, ref) => !!m.withdrawalDate && ref >= m.withdrawalDate && (!m.rejoinDate || ref < m.rejoinDate);
  const activeMembers = () => S.members.filter((m) => !m.deletedAt && !withdrawn(m, today()));
  const mById = () => new Map(S.members.map((m) => [m.memberId, m]));
  const clubName = () => cleanTitle(S.programTitle);
  const asOf = () => today().replace(/-/g, ".") + " 기준";
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const dowOf = (d) => DOW[new Date(d + "T00:00:00").getDay()];
  const isExec = (m) => ["회장", "총무", "감사", "고문", "운영"].some((k) => (m.grade || "").includes(k));
  const GRADE_ORDER = ["회장", "운영총무", "전산총무", "고문", "감사"];
  const gradeRank = (m) => { const i = GRADE_ORDER.indexOf((m.grade || "").replace(/ /g, "")); return i >= 0 ? i : isExec(m) ? GRADE_ORDER.length : GRADE_ORDER.length + 1; };
  const genderRank = (g) => (g === "MALE" ? 0 : g === "FEMALE" ? 1 : 2);
  const sortedMembers = () => activeMembers().sort((a, b) => gradeRank(a) - gradeRank(b) || (isExec(a) ? 0 : genderRank(a.gender)) - (isExec(b) ? 0 : genderRank(b.gender)) || ko.compare(a.name, b.name));
  const ymdShort = (d) => (d ? d.slice(2) : "-"); // yy-mm-dd
  const md = (d) => { const m = String(d || "").match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/); return m ? `${pad2(m[2])}-${pad2(m[3])}` : d || ""; };

  function qBase(m, date = today()) {
    if (!m) return 0;
    const y = yearOf(date), q = Math.floor((mn(date) - 1) / 3) + 1;
    const ex = S.sq[`${m.memberId}|${y}|${q}`]; if (ex != null) return ex;
    const [py, pq] = q === 1 ? [y - 1, 4] : [y, q - 1];
    const pv = S.sq[`${m.memberId}|${py}|${pq}`];
    return pv != null ? pv : m.currentBaseAverage;
  }
  const sc = (g) => [g.s1, g.s2, g.s3, g.s4];
  const gtype = (g) => (g.meetingType || "").trim() || "정모";
  const included = (m, d) => !!m && !m.deletedAt && !withdrawn(m, ref()) && (!m.rejoinDate || d >= m.rejoinDate);

  /* 개인정보 가리기 (앱과 같은 규칙) */
  const maskNm = (n) => { if (!AL.maskName) return n; return n.length >= 3 ? n[0] + "*" + n.slice(2) : n.length === 2 ? n[0] + "*" : n; };
  const maskTel = (raw) => {
    if (!raw) return "-"; if (!AL.maskPhone) return raw;
    const p = raw.split("-"); return p.length === 3 ? `${p[0]}-****-${p[2]}` : raw.length >= 8 ? raw.slice(0, 3) + "****" + raw.slice(-4) : raw;
  };

  /* 최고하이 · 에버하이 · 올카 (정모만) */
  function roleMap(list) {
    const mm = mById(), base = (g) => qBase(mm.get(g.memberId), g.gameDate), nk = (g) => String(g.note || "").replace(/\s+/g, "");
    const smax = (g) => Math.max(...sc(g));
    const out = new Map(), groups = new Map();
    for (const g of list) { const k = g.gameDate + "|" + gtype(g); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(g); }
    const maxBy = (arr, cmp) => arr.reduce((b, x) => (b == null || cmp(x, b) > 0 ? x : b), null);
    for (const grp of groups.values()) {
      if (gtype(grp[0]) !== "정모") continue;
      const topCmp = (a, b) => (smax(a) - smax(b)) || (base(a) - base(b));
      const marked = grp.filter((g) => nk(g).includes("최고하이"));
      const top = maxBy(marked.length ? marked : grp.filter((g) => smax(g) > 0), topCmp);
      if (top) out.set(top.recordId, { role: "HIGH", score: smax(top), diff: smax(top) - base(top) });
      const devCmp = (a, b) => ((smax(a) - base(a)) - (smax(b) - base(b))) || (base(a) - base(b));
      const markedEver = grp.filter((g) => nk(g).includes("에버하이") && (!top || g.memberId !== top.memberId));
      const ever = maxBy(markedEver, devCmp) || maxBy(grp.filter((g) => (!top || g.memberId !== top.memberId) && smax(g) > 0 && base(g) > 0), devCmp);
      if (ever) out.set(ever.recordId, { role: "EVER", score: smax(ever), diff: smax(ever) - base(ever) });
      grp.filter((g) => nk(g).includes("올카") && (!top || g.memberId !== top.memberId) && (!ever || g.memberId !== ever.memberId)).forEach((g) => out.set(g.recordId, { role: "ALL", score: smax(g), diff: smax(g) - base(g) }));
    }
    return out;
  }

  /* ---------- 항목 목록 (앱 ClubReportRenderer.buildItems) ---------- */
  const G_MEMBER = "회원목록", G_LEDGER = "장부기록", G_FEE = "회비기록", G_LOCKER = "락카현황", G_GAME = "게임기록";
  const GROUPS = [G_MEMBER, G_LEDGER, G_FEE, G_LOCKER, G_GAME];
  const ledgerAll = () => S.ledger.filter((l) => l.date && yearOf(l.date) === yr()).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ledgerId - b.ledgerId));
  const lockerTerm = (r) => {
    const cy = yearOf(today()), st = S.settings, md = (v) => { const m = String(v || "").trim().match(/^(\d{1,2})-(\d{1,2})$/); return m ? `${cy}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : ""; };
    let c = String(r.contract_date || ""), e = String(r.expiry_date || "");
    const ey = /^\d{4}-/.test(e) ? +e.slice(0, 4) : 0, up = ey && ey < cy ? cy - ey : 0, add = (v) => (up && /^\d{4}-/.test(v) ? (+v.slice(0, 4) + up) + v.slice(4).replace(/^-02-29/, "-02-28") : v);
    return { ...r, contract_date: add(c) || md(st.key_locker_contract_date || "01-01"), expiry_date: add(e) || md(st.key_locker_expiry_date || "12-31") };
  };
  const lockersShown = () => S.lockerRows.filter((r) => String(r.locker_number || "").trim()).filter((r) => { const m = mById().get(int(r.member_id)); return m && !m.deletedAt && !withdrawn(m, today()); }).map(lockerTerm)
    .sort((a, b) => (parseInt(a.locker_number, 10) || 1e9) - (parseInt(b.locker_number, 10) || 1e9) || String(a.locker_number).localeCompare(String(b.locker_number)));
  const meetings = () => {
    const g = new Map();
    S.games.filter((x) => x.gameDate && yearOf(x.gameDate) === yr()).forEach((x) => { const k = x.gameDate + "|" + gtype(x); if (!g.has(k)) g.set(k, { date: x.gameDate, type: gtype(x), records: [] }); g.get(k).records.push(x); });
    return [...g.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  };
  /* 개인기록: 선택 연도에 게임 기록이 있는 회원(기준일에 활동 중), 가나다순 */
  const gamesOf = (id) => S.games.filter((g) => g.memberId === id && g.gameDate && yearOf(g.gameDate) === yr() && sc(g).some((v) => v > 0));
  const personalList = () => S.members.filter((m) => !m.deletedAt && !withdrawn(m, ref())).map((m) => ({ m, games: gamesOf(m.memberId).filter((g) => included(m, g.gameDate)).reduce((a, g) => a + sc(g).filter((v) => v > 0).length, 0) })).filter((p) => p.games > 0).sort((a, b) => ko.compare(a.m.name, b.m.name));
  function buildItems() {
    const L = [], am = activeMembers();
    const it = (key, group, title, subtitle, fname) => L.push({ key, group, title, subtitle, fname });
    it("MEMBER", G_MEMBER, "회원목록", `${am.length}명 · 연락처/등급/성별/가입일/기준에버/락카`, "회원목록");
    it("MEMBER_CONTACT", G_MEMBER, "연락처(뷰)", `${am.length}명 · 회원명(에버)/락카/구분/연락처`, "연락처뷰");
    it("LEDGER_ANNUAL_WIDE", G_LEDGER, "1년결산", `${yr()}년 · 월별 현황 · 수입/지출 분류표`, "장부_1년결산");
    it("LEDGER_SUMMARY", G_LEDGER, "월별 요약", `${yr()}년 월별 수입·지출·잔액`, "장부_월별요약");
    const led = ledgerAll();
    [...new Set(led.map((l) => mn(l.date)))].sort((a, b) => a - b).forEach((m) => {
      const rows = led.filter((l) => mn(l.date) === m), bal = led.filter((l) => mn(l.date) <= m).reduce((a, l) => a + (l.type === "수입" ? l.amount : -l.amount), 0);
      it("LEDGER_M_" + pad2(m), G_LEDGER, `${m}월 상세`, `${rows.length}건 · 잔액 ${won(bal)}`, `장부_${pad2(m)}월`);
    });
    it("FEE", G_FEE, "회비기록", `${AL.year || Y()}년 · 완납/정상/예정/미납`, "회비기록");
    it("LOCKER", G_LOCKER, "락카현황", `${lockersShown().length}칸 · 보증금/사용료/계약·만료일`, "락카현황");
    it("GAME_RANK", G_GAME, "순위표", `${yr()}년 누적 평균`, "순위표");
    it("GAME_QUARTER", G_GAME, "분기에버", "분기 기준에버 변동", "분기에버");
    personalList().forEach((p) => it(`GAME_P_${p.m.memberId}`, G_GAME, p.m.name, `${p.games}G`, `개인기록_${p.m.name}`));
    meetings().forEach((mt) => it(`GAME_MEET_${mt.date}_${mt.type}`, G_GAME, `${mn(mt.date)}/${dn(mt.date)} ${mt.type}`, `${new Set(mt.records.map((r) => r.memberId)).size}명 참가`, `모임_${mt.date.slice(5).replace("-", "")}_${mt.type}`));
    return L;
  }
  const pathOf = (item) => {
    const k = item.key;
    if (k === "MEMBER") return ["회원현황", "회원목록", null]; if (k === "MEMBER_CONTACT") return ["회원현황", "연락처(뷰)", null];
    if (k === "GAME_RANK") return ["기록현황", "순위표", null]; if (k === "GAME_QUARTER") return ["기록현황", "분기에버", null];
    if (k.startsWith("GAME_MEET_")) return ["기록현황", "모임기록", item.title];
    if (k.startsWith("GAME_P_")) return ["기록현황", "개인기록", maskNm(item.title)];
    if (k === "LEDGER_ANNUAL_WIDE") return ["장부현황", "1년결산", null]; if (k === "LEDGER_SUMMARY") return ["장부현황", "월별 요약", null];
    if (k.startsWith("LEDGER_M_")) return ["장부현황", "월별 상세", item.title.replace(/ 상세$/, "")];
    if (k === "FEE") return ["회비현황", "회비 납부 현황", null]; if (k === "LOCKER") return ["락카현황", "락카 현황", null];
    return ["기록현황", item.title, null];
  };
  const MAJOR_ORDER = ["회원현황", "기록현황", "장부현황", "회비현황", "락카현황"];
  const MID_RANK = { "회원목록": 0, "연락처(뷰)": 1, "모임기록": 0, "순위표": 1, "분기에버": 2, "개인기록": 3, "1년결산": 0, "월별 요약": 1, "월별 상세": 2 };
  const orderedSel = (set) => AL.items.filter((i) => set.has(i.key)).sort((a, b) => {
    const pa = pathOf(a), pb = pathOf(b);
    return MAJOR_ORDER.indexOf(pa[0]) - MAJOR_ORDER.indexOf(pb[0]) || (MID_RANK[pa[1]] ?? 9) - (MID_RANK[pb[1]] ?? 9) || AL.items.indexOf(a) - AL.items.indexOf(b);
  });

  /* ---------- 페이지 그리기 (1080×1920) ---------- */
  const TONE = { ok: "alp-ok", warn: "alp-warn", bad: "alp-bad" };
  function newPage(title, per) {
    const root = h("div", { class: "alp" });
    const head = h("div", { class: "alp-head" }, h("div", { class: "alp-club" }, clubName()), h("div", { class: "alp-title" }, title), h("div", { class: "alp-per" }, per));
    const body = h("div", { class: "alp-body" }), foot = h("div", { class: "alp-foot" });
    root.append(head, body, foot);
    return { root, body, foot: (t) => { foot.textContent = t; } };
  }
  /* 상단 표준(A영역): 머리 142px · 요약칸 170px · 표 제목줄 64px 고정. rs = 표 글자·줄 높이의 시작 배율 */
  const std = (pg, rs) => { pg.root.classList.add("alp-compact", "alp-std"); if (rs) { pg.root.dataset.rs = rs; pg.root.classList.add("alp-meet"); } return pg; };
  const kpis = (list, small) => h("div", { class: "alp-kpis" + (small ? " sm" : "") }, list.map((k) => h("div", { class: "alp-kpi " + (TONE[k.tone] || "") }, h("small", {}, k.label), h("b", {}, k.value), k.sub ? h("em", {}, k.sub) : null)));
  const section = (t) => h("div", { class: "alp-sec" }, t);
  const legend = (items, extra) => h("div", { class: "alp-legend" }, items.flatMap(([c, l]) => [h("i", { style: c === "dash" ? "border:3px dashed #B9C6D3;background:transparent" : "background:" + c }), h("span", {}, l)]), extra ? h("span", {}, extra) : null);
  function monthBars(data) {
    const mx = Math.max(1, ...data.map((d) => Math.max(d[1], d[2])));
    return h("div", { class: "alp-bars" }, data.map(([l, a, b]) => h("div", { class: "alp-bar" }, h("div", { class: "alp-bcol" }, h("u", { style: `height:${Math.max(0, a) / mx * 100}%` }), h("s", { style: `height:${Math.max(0, b) / mx * 100}%` })), h("span", {}, l))));
  }
  function podium(top) {
    if (!top.length) return null;
    // 낮은 시상식 단상(2위 왼쪽 · 1위 가운데 가장 높게 · 3위 오른쪽): 단상 위에 이름·평균, 단상 안에 순위 — 표(순위표)가 더 많이 보이게 높이를 줄임
    const cols = ["#D9A021", "#8DA2B6", "#B57A4F"], hs = [96, 68, 46];
    return h("div", { class: "alp-pod" }, [1, 0, 2].filter((r) => r < top.length).map((r) => h("div", { class: "alp-pst" }, h("strong", {}, top[r][0]), h("span", {}, top[r][1]), h("div", { class: "alp-pcol", style: `height:${hs[r]}px;background:${cols[r]}` }, h("b", {}, r + 1)))));
  }
  const PILL = { green: "alp-pg", red: "alp-pr", blue: "alp-pb", gray: "alp-pgr", yellow: "alp-py" };
  /* cols: [{t, w, align, wrap}], rows: [[cell]], cell = 문자열 | {t, color, bold, pill, dot, small} */
  function table(cols, rows, o = {}) {
    const tw = cols.reduce((a, c) => a + c.w, 0);
    const cell = (v, c, tag = "td") => {
      const x = typeof v === "object" && v !== null ? v : { t: v };
      const td = h(tag, { class: (c.align ? "a-" + c.align : "") + (c.wrap ? " wr" : "") });
      if (x.dot != null) td.append(x.dot === "none" ? h("i", { class: "alp-dot none" }) : h("i", { class: "alp-dot", style: "background:" + x.dot }));
      else if (x.pill) td.append(h("span", { class: "alp-pill " + PILL[x.pill] }, x.t));
      else td.append(x.t ?? "");
      if (x.color) td.style.color = x.color; if (x.bold) td.style.fontWeight = "800"; if (x.small) td.style.fontSize = "calc(var(--rs,1) * 25px)";
      return td;
    };
    const top = o.highlightTop || 0, hi = o.highlightRows || new Set();
    const t = h("table", { class: "alp-t", style: `--fs:${o.fs || 29}px` }, h("colgroup", {}, cols.map((c) => h("col", { style: `width:${c.w / tw * 100}%` }))),
      h("thead", {}, h("tr", {}, cols.map((c) => h("th", {}, c.t)))),
      h("tbody", {}, rows.map((r, i) => r.gap ? h("tr", { class: "alp-gap" }, h("td", { colspan: String(cols.length) })) : r.group ? h("tr", {}, h("td", { colspan: String(cols.length), style: "text-align:left;padding-left:14px;font-weight:800;background:#E3EEF7;color:#0C447C" }, r.group)) : h("tr", { class: (i < top ? "top " : "") + (hi.has(i) ? "hl " : "") + (i % 2 ? "alt" : "") }, r.map((v, j) => cell(v, cols[j]))))));
    if (o.summary) { const sp = o.summarySpan || 1; t.append(h("tfoot", {}, h("tr", {}, o.summary.map((v, j) => { if (j > 0 && j < sp) return null; const td = cell(v, cols[Math.min(j, cols.length - 1)], "td"); if (j === 0 && sp > 1) { td.colSpan = sp; td.style.textAlign = "left"; td.style.paddingLeft = "16px"; } return td; })))); }
    return t;
  }
  const C = (t, w, align, wrap) => ({ t, w, align, wrap });
  const GRN = "#147A45", RED = "#B42332", MUT = "#6B7F93", MUTI = "#475467", GOLD = "#E0A82E", EXE = "#8A63C9";

  const pageMembers = (contact) => {
    const list = sortedMembers(), lockerOf = new Map(lockersShown().map((r) => [int(r.member_id), String(r.locker_number)]));
    const pg = std(newPage(contact ? "연락처" : "회원 현황", asOf()));
    pg.body.append(kpis([{ label: "활동 회원", value: `${list.length}명` }, { label: "운영진", value: `${list.filter(isExec).length}명` }, { label: "남 / 여", value: `${list.filter((m) => m.gender === "MALE").length} / ${list.filter((m) => m.gender === "FEMALE").length}` }, { label: "락카 사용", value: `${lockerOf.size}명`, tone: "ok" }]));
    if (!contact) {
      pg.body.append(table([C("No", 0.7), C("회원명", 1.5), C("연락처", 2.3), C("등급", 1.6), C("성별", 0.8), C("가입일", 1.4), C("기준에버", 1.2), C("락카", 0.9)],
        list.map((m, i) => [{ t: i + 1, bold: true }, { t: maskNm(m.name), bold: true }, maskTel(m.phone), { t: m.grade || "-", pill: isExec(m) ? "blue" : "gray" }, m.gender === "MALE" ? "남" : m.gender === "FEMALE" ? "여" : "-", ymdShort(m.joinDate), { t: qBase(m) > 0 ? String(qBase(m)) : "-", bold: true }, lockerOf.get(m.memberId) || "-"]), { fs: 29 }));
    } else {
      pg.body.append(table([C("No", 0.7), C("회원명(에버)", 2), C("락카", 0.9), C("구분", 1.6), C("연락처", 2.3)],
        list.map((m, i) => [{ t: i + 1, bold: true }, { t: maskNm(m.name) + (qBase(m) > 0 ? `(${qBase(m)})` : ""), bold: true }, lockerOf.get(m.memberId) || "-", { t: m.grade || "-", pill: isExec(m) ? "blue" : "gray" }, maskTel(m.phone)]), { fs: 29 }));
    }
    pg.foot("활동 회원 전체"); return pg;
  };

  const monthRows = () => {
    const led = ledgerAll(); let bal = 0;
    return [...new Set(led.map((l) => mn(l.date)))].sort((a, b) => a - b).map((m) => {
      const es = led.filter((l) => mn(l.date) === m), inc = es.filter((l) => l.type === "수입").reduce((a, l) => a + l.amount, 0), exp = es.filter((l) => l.type !== "수입").reduce((a, l) => a + l.amount, 0);
      const carry = es.filter((l) => l.type === "수입" && l.category.includes("이월")).reduce((a, l) => a + l.amount, 0);
      bal += inc - exp; return { m, inc, exp, bal, carry };
    });
  };
  const pageLedgerSummary = () => {
    const rows = monthRows(), ti = rows.reduce((a, r) => a + r.inc - r.carry, 0), te = rows.reduce((a, r) => a + r.exp, 0), bal = rows.length ? rows[rows.length - 1].bal : 0;
    const pg = newPage("장부 월별 요약", `${yr()}년 (${mmdd(ref())} 기준)`);
    pg.body.append(kpis([{ label: "연간 수입", value: won(ti), tone: "ok" }, { label: "연간 지출", value: won(te), tone: "bad" }, { label: "현재 잔액", value: won(bal) }], true), section("월별 수입·지출"), monthBars(rows.map((r) => [`${r.m}월`, r.inc - r.carry, r.exp])),
      legend([["#2D6F9F", "수입"], ["#D9534F", "지출"]], rows.some((r) => r.carry > 0) ? "※ 그래프는 이월금 제외" : null));
    pg.body.append(table([C("월", 0.62), C("이월금", 1.2), C("수입", 1.2), C("지출", 1.1), C("차액", 1.15), C("월말 잔액", 1.25)],
      rows.map((r, i) => { const d = r.inc - r.carry - r.exp; return [{ t: `${r.m}월`, bold: true }, { t: won(i === 0 ? r.carry : rows[i - 1].bal), color: MUTI, bold: true }, { t: won(r.inc - r.carry), color: GRN, bold: true }, { t: won(r.exp), color: RED, bold: true }, { t: signed(d), color: d >= 0 ? GRN : RED, bold: true }, { t: won(r.bal), bold: true }]; }),
      { fs: 27, summary: ["합계", "-", won(ti), won(te), signed(ti - te), won(bal)] }));
    pg.foot(`총 ${ledgerAll().length}건`); return pg;
  };
  const pageLedgerAnnual = () => {
    const rows = monthRows(), led = ledgerAll(), ti = rows.reduce((a, r) => a + r.inc - r.carry, 0), te = rows.reduce((a, r) => a + r.exp, 0), bal = rows.length ? rows[rows.length - 1].bal : 0;
    const pg = newPage("1년 결산", `${yr()}년 · ${asOf()}`);
    pg.body.append(kpis([{ label: "총수입(이월 제외)", value: won(ti), tone: "ok" }, { label: "총지출", value: won(te), tone: "bad" }, { label: "수지차액", value: signed(ti - te) }, { label: "현재 잔액", value: won(bal) }], true));
    pg.body.append(section("월별 현황"), table([C("월", 0.7), C("수입", 1.3), C("지출", 1.3), C("차액", 1.3), C("월말 잔액", 1.4)],
      rows.map((r) => { const d = r.inc - r.carry - r.exp; return [{ t: `${r.m}월`, bold: true }, { t: won(r.inc - r.carry), color: GRN }, { t: won(r.exp), color: RED }, { t: signed(d), color: d >= 0 ? GRN : RED }, { t: won(r.bal), bold: true }]; }), { fs: 26 }));
    const by = (income) => { const m = new Map(); led.filter((l) => (l.type === "수입") === income && !(income && l.category.includes("이월"))).forEach((l) => { const k = l.category.trim() || "기타"; m.set(k, (m.get(k) || 0) + l.amount); }); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
    const brk = (title, income, color) => { const list = by(income), tot = list.reduce((a, x) => a + x[1], 0); return h("div", { class: "alp-half" }, section(title), table([C("항목", 2, "left"), C("금액", 1.4, "right"), C("비율", 0.8)], list.map(([k, v]) => [{ t: k, bold: true }, { t: won(v), color }, tot ? (v / tot * 100).toFixed(1) + "%" : "-"]), { fs: 25, summary: ["합계", { t: won(tot), bold: true, color }, ""] })); };
    pg.body.append(h("div", { class: "alp-two" }, brk("수입 분류", true, GRN), brk("지출 분류", false, RED)));
    pg.foot(`총 ${led.length}건`); return pg;
  };
  const pageLedgerMonth = (month) => {
    const led = ledgerAll(), signedAmt = (l) => (l.type === "수입" ? l.amount : -l.amount);
    const start = led.filter((l) => mn(l.date) < month).reduce((a, l) => a + signedAmt(l), 0), rows = led.filter((l) => mn(l.date) === month);
    const inc = rows.filter((l) => l.type === "수입").reduce((a, l) => a + l.amount, 0), exp = rows.filter((l) => l.type !== "수입").reduce((a, l) => a + l.amount, 0), end = start + inc - exp;
    const carryM = rows.filter((l) => l.type === "수입" && l.category.trim() === "이월금").reduce((a, l) => a + l.amount, 0), incShown = inc - carryM;
    const pg = newPage("월별 장부 상세", `${yr()}년 ${month}월` + (!past() && month === mn(today()) ? ` (${mmdd(today())}까지)` : "") + ` · ${rows.length}건`); std(pg);
    pg.body.append(kpis([month === 1 ? { label: "전년 이월", value: won(start + carryM) } : { label: "전월 이월", value: won(start) }, { label: "수입", value: won(incShown), tone: "ok" }, { label: "지출", value: won(exp), tone: "bad" }, { label: "월말 잔액", value: won(end) }], true));
    let bal = start;
    pg.body.append(table([C("일자", 0.9), C("구분", 0.95), C("항목", 1.25), C("내용", 3.2, "left", true), C("금액", 1.4, "right"), C("잔액", 1.5, "right")],
      rows.map((l) => { bal += signedAmt(l); const isIn = l.type === "수입"; return [mmdd(l.date), { t: l.type, pill: isIn ? "green" : "red" }, l.category || "-", { t: l.note || "-", color: MUTI, small: true }, { t: (isIn ? "" : "-") + won(l.amount), color: isIn ? GRN : RED, bold: true }, won(bal)]; }),
      { fs: 27, summarySpan: 4, summary: [`${month}월 합계 (수입 − 지출)`, "", "", "", signed(incShown - exp), won(end)] }));
    pg.foot(`${month}월말 잔액 ${won(end)}원`); return pg;
  };

  function isFeeTarget(m, y, mo, pays) {
    if (m.feeExempt) return false;
    const key = y * 100 + mo, baseKey = m.feeStartYear * 100 + Math.min(12, Math.max(1, m.feeStartMonth || 1));
    if (key < baseKey) return false;
    const rjY = m.rejoinFeeStartYear > 0 ? m.rejoinFeeStartYear : m.rejoinDate ? yearOf(m.rejoinDate) : null;
    const rjM = m.rejoinFeeStartMonth >= 1 && m.rejoinFeeStartMonth <= 12 ? m.rejoinFeeStartMonth : m.rejoinDate ? mn(m.rejoinDate) : null;
    const rjKey = rjY != null && rjM != null ? rjY * 100 + rjM : null;
    let wKey = null;
    if (m.withdrawalDate) {
      const fin = pays.filter((p) => rjKey == null || p.year * 100 + p.month < rjKey).reduce((a, p) => Math.max(a, p.year * 100 + p.month), 0);
      wKey = fin ? (fin % 100 >= 12 ? (Math.floor(fin / 100) + 1) * 100 + 1 : fin + 1) : yearOf(m.withdrawalDate) * 100 + mn(m.withdrawalDate);
    }
    if (rjKey != null && key >= rjKey) return true;
    if (wKey != null && key >= wKey) return false;
    return true;
  }
  const pageFee = () => {
    const year = AL.year || Y(), tm = past() ? 13 : mn(today()), members = S.members.filter((m) => !m.deletedAt && !withdrawn(m, ref()) && !m.feeExempt), pays = S.fees.filter((p) => p.year === year);
    const built = members.map((m) => {
      const p = new Map(pays.filter((x) => x.memberId === m.memberId).map((x) => [x.month, x])), prior = S.fees.filter((x) => x.memberId === m.memberId);
      let hasUnpaid = false, curUnpaid = false, req = 0, allPaid = true;
      const cells = Array.from({ length: 12 }, (_, i) => {
        const mo = i + 1, fp = p.get(mo), active = isFeeTarget(m, year, mo, prior), exempt = active && m.executiveThreeMonthExempt && mo >= 10;
        if (active && !exempt) { req++; if (!fp) allPaid = false; }
        if (fp) return "P"; if (!active) return "N"; if (exempt) return "E";
        if (mo <= tm) { if (mo === tm) { curUnpaid = true; return "S"; } hasUnpaid = true; return "O"; }
        return "N";
      });
      return { m, cells, status: req > 0 && allPaid ? "완납" : hasUnpaid ? "미납" : curUnpaid ? "예정" : "정상", total: [...p.values()].reduce((a, x) => a + x.amount, 0) };
    });
    const rank = { 완납: 0, 정상: 1, 예정: 2, 미납: 3 };
    built.sort((a, b) => rank[a.status] - rank[b.status] || ko.compare(a.m.name, b.m.name));
    const cnt = (s) => built.filter((b) => b.status === s).length, total = built.reduce((a, b) => a + b.total, 0);
    const DOT = { P: GRN, S: GOLD, O: RED, E: EXE, N: "none" }, PL = { 완납: "green", 정상: "blue", 예정: "yellow", 미납: "red" };
    const pg = std(newPage("회비 납부 현황", `${year}년 · 월 회비 ${won(S.monthlyFee)}원 · ${asOf()}`));
    pg.body.append(kpis([{ label: "완납", value: `${cnt("완납")}명`, tone: "ok" }, { label: "정상", value: `${cnt("정상")}명` }, { label: "예정", value: `${cnt("예정")}명`, tone: "warn" }, { label: "미납", value: `${cnt("미납")}명`, tone: "bad" }], true));
    pg.body.append(table([C("회원", 1.6), ...Array.from({ length: 12 }, (_, i) => C(String(i + 1), 0.55)), C("상태", 1.2)],
      built.map((b) => [maskNm(b.m.name), ...b.cells.map((c) => ({ dot: DOT[c] })), { t: b.status, pill: PL[b.status] }]), { fs: 28 }));
    pg.body.append(legend([[GRN, "납부"], [GOLD, "예정(현재월)"], [RED, "미납(이전 달)"], [EXE, "운영진 면제"], ["dash", "대상 아님"]]));
    pg.foot(`${year}년 납부 합계 ${won(total)}원`); return pg;
  };
  const pageLocker = () => {
    const st = S.settings, dDep = int(st.key_locker_deposit), dFee = int(st.key_locker_yearly_fee), dCon = st.key_locker_contract_date || "", dExp = st.key_locker_expiry_date || "", mm = mById();
    const list = lockersShown(); let dep = 0, fee = 0;
    const rows = list.map((r) => {
      const m = mm.get(int(r.member_id)), d = int(r.deposit) || dDep, f = int(r.yearly_fee) || dFee, ex = md(r.expiry_date || dExp);
      dep += d; fee += f;
      return [{ t: String(r.locker_number), bold: true }, { t: maskNm(m ? m.name : "-"), bold: true }, d > 0 ? won(d) : "-", f > 0 ? won(f) : "-", md(r.contract_date || dCon) || "-", { t: ex || "-", pill: ex ? "yellow" : null }, ymdShort(m && m.joinDate)];
    });
    const pg = std(newPage("락카 현황", asOf()));
    pg.body.append(kpis([{ label: "전체", value: `${list.length}칸` }, { label: "사용중", value: `${list.length}칸` }, { label: "보증금 합계", value: won(dep) }, { label: "1년 사용료 합계", value: won(fee) }], true));
    pg.body.append(table([C("번호", 0.9), C("회원명", 2), C("보증금", 1.1), C("1년 사용료", 1.2), C("계약일", 1), C("만료일", 1), C("가입일", 1.1)], rows, { fs: 29 }));
    pg.foot(`1년 사용료 합계 ${won(fee)}원`); return pg;
  };
  // 환경설정 '주차별' 목록(매주 수요일 게임일)에서 그 기록이 속한 주의 게임일 'YYYY-MM-DD' (목록이 없으면 기록일 그대로)
  const wkDate = (d) => { let ws = []; try { ws = Svc.basicWeeks(yearOf(d)).filter((w) => w.date <= d); } catch {} return ws.length ? ws[ws.length - 1].date : d; };
  const pageMeeting = (mt) => {
    const mm = mById(), recs = mt.records, roles = roleMap(recs);
    const byM = new Map(); recs.forEach((g) => { if (!byM.has(g.memberId)) byM.set(g.memberId, g); });
    const rows = [...byM.values()].map((g) => { const played = sc(g).filter((v) => v > 0); return { g, sc: sc(g), total: played.reduce((a, b) => a + b, 0), avg: played.length ? played.reduce((a, b) => a + b, 0) / played.length : 0, role: roles.get(g.recordId) }; }).sort((a, b) => b.avg - a.avg);
    const gc = [0, 1, 2, 3].filter((i) => rows.some((r) => r.sc[i] > 0)), all = rows.flatMap((r) => r.sc.filter((v) => v > 0));
    const nm = (id) => maskNm((mm.get(id) || {}).name || "#" + id);
    const top = rows.find((r) => r.role && r.role.role === "HIGH"), ever = rows.find((r) => r.role && r.role.role === "EVER"), ac = rows.filter((r) => r.role && r.role.role === "ALL");
    const wd = wkDate(mt.date); // 환경설정 '주차별' 게임일(수요일) 기준으로 표시 (기록 입력일이 목요일 등이어도 그 주의 게임일)
    const pg = std(newPage("모임 결과", `${wd.replace(/-/g, ".")} (${dowOf(wd)}) ${mt.type} · ${gc.length}게임`), 0.92);
    pg.body.append(kpis([{ label: "참가", value: `${rows.length}명` }, { label: "최고하이", value: top ? nm(top.g.memberId) : "-", tone: "warn", sub: top ? `${top.role.score}점` : null }, { label: "에버하이", value: ever ? nm(ever.g.memberId) : "-", tone: "warn", sub: ever ? `${ever.role.score}점 · ${ever.role.diff >= 0 ? "+" : ""}${ever.role.diff}` : null }, { label: "전체 평균", value: all.length ? (all.reduce((a, b) => a + b, 0) / all.length).toFixed(1) : "-" }]));
    pg.body.append(table([C("순위", 0.8), C("회원", 1.4), ...gc.map((i) => C(`${i + 1}G`, 0.9)), C("합계", 1), C("평균", 1)],
      rows.map((r, i) => [{ t: i + 1, bold: true }, { t: nm(r.g.memberId), bold: !!(r.role && r.role.role === "ALL") }, ...gc.map((k) => { const v = r.sc[k], pill = v > 0 && r.role && v === r.role.score ? (r.role.role === "HIGH" ? "yellow" : r.role.role === "EVER" ? "blue" : null) : null; return { t: v > 0 ? String(v) : "-", pill }; }), { t: r.total, bold: true }, r.avg.toFixed(1)]),
      { highlightTop: 3, highlightRows: new Set(rows.map((r, i) => (r.role && r.role.role === "ALL" ? i : -1)).filter((i) => i >= 0)) }));
    pg.foot(ac.length ? "올카 : " + ac.map((r) => nm(r.g.memberId)).join(" / ") : `최고하이 ${top ? top.role.score : 0}` + (ever ? ` · 에버하이 ${ever.role.diff >= 0 ? "+" : ""}${ever.role.diff}` : "")); return pg;
  };
  const pageRank = () => {
    const mm = mById(), by = new Map();
    S.games.filter((g) => g.gameDate && yearOf(g.gameDate) === yr() && included(mm.get(g.memberId), g.gameDate)).forEach((g) => { if (!by.has(g.memberId)) by.set(g.memberId, []); by.get(g.memberId).push(...sc(g).filter((v) => v > 0)); });
    const rows = [...by.entries()].filter(([, v]) => v.length).map(([id, v]) => ({ id, avg: v.reduce((a, b) => a + b, 0) / v.length, n: v.length, hi: Math.max(...v) })).sort((a, b) => b.avg - a.avg);
    const nm = (id) => maskNm((mm.get(id) || {}).name || "#" + id);
    const pg = newPage("시즌 순위표", `${yr()}년 누적 · 게임 평균 기준`);
    pg.body.append(podium(rows.slice(0, 3).map((r) => [nm(r.id), r.avg.toFixed(1)])), table([C("순위", 0.8), C("회원", 1.5), C("평균", 1.1), C("게임수", 1), C("최고", 1)], rows.map((r, i) => [{ t: i + 1, bold: true }, nm(r.id), { t: r.avg.toFixed(1), bold: true }, String(r.n), String(r.hi)]), { highlightTop: 3 }));
    pg.foot(`총 ${rows.length}명`); return pg;
  };
  /* 분기에버 변동: 선택값(0=자동, 1~4) → 비교 구간 */
  function defaultQuarter() {
    const y = Y(), q = Math.floor((mn(today()) - 1) / 3) + 1, decided = activeMembers().some((m) => S.sq[`${m.memberId}|${y}|${q}`] != null);
    return decided ? [y, q] : q > 1 ? [y, q - 1] : [y - 1, 4];
  }
  /* 지금 분기의 마지막 달 마지막 주 모임이 지나면 '끝난 분기' → 진행중 화면 대신 분기 에버 변동(책정) 화면 */
  const curQuarterOver = () => {
    const t = today(), y = Y(), lm = (Math.floor((mn(t) - 1) / 3) + 1) * 3, iso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const count = new Map(); new Set(S.games.map((g) => g.gameDate).filter(Boolean)).forEach((x) => { const w = new Date(x + "T00:00:00").getDay(); count.set(w, (count.get(w) || 0) + 1); });
    let usual = null, best = 0; count.forEach((v, k) => { if (v > best) { best = v; usual = k; } });
    const d = new Date(y, lm, 0); if (usual != null) while (d.getDay() !== usual) d.setDate(d.getDate() - 1); // 마지막 달의 마지막 게임 요일
    const rec = S.games.map((g) => g.gameDate || "").filter((x) => yearOf(x) === y && mn(x) === lm).sort().pop() || "";
    return t > (rec > iso(d) ? rec : iso(d));
  };
  const spanOf = (choice) => { const y = yr(), c = choice || (y === Y() && curQuarterOver() ? Math.floor((mn(today()) - 1) / 3) + 1 : 0); if (c >= 1 && c <= 3) return [y, c, y, c + 1]; if (c === 4) return [y, 4, y + 1, 1]; const [ty, tq] = past() ? [y + 1, 1] : defaultQuarter(); return tq > 1 ? [ty, tq - 1, ty, tq] : [ty - 1, 4, ty, 1]; };
  const pageQuarter = (choice) => {
    const [sy, sq, ty, tq] = spanOf(choice), mm = mById();
    const carried = (id, fy, fq) => { let yy = fy, qq = fq; for (let i = 0; i < 8; i++) { const v = S.sq[`${id}|${yy}|${qq}`]; if (v != null) return v; if (qq === 1) { yy--; qq = 4; } else qq--; } return null; };
    const rows = activeMembers().map((m) => {
      const saved = S.sq[`${m.memberId}|${ty}|${tq}`], fb = m.currentBaseAverage > 0 ? m.currentBaseAverage : null;
      const prev = carried(m.memberId, sy, sq) ?? saved ?? fb, cur = saved ?? prev;
      const v = S.games.filter((g) => g.memberId === m.memberId && g.gameDate && yearOf(g.gameDate) === sy && Math.floor((mn(g.gameDate) - 1) / 3) + 1 === sq).flatMap((g) => sc(g).filter((x) => x > 0));
      return { m, prev, act: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, cur };
    }).sort((a, b) => (b.cur || 0) - (a.cur || 0) || (b.act || 0) - (a.act || 0) || ko.compare(a.m.name, b.m.name));
    const dl = (r) => (r.prev != null && r.cur != null ? r.cur - r.prev : null);
    const up = rows.filter((r) => (dl(r) || 0) > 0).length, dw = rows.filter((r) => (dl(r) || 0) < 0).length, cv = rows.map((r) => r.cur).filter((v) => v != null);
    const pg = newPage("분기 에버 변동", `${sy}년 ${sq}분기 → ${ty}년 ${tq}분기 책정에버`);
    const k = [{ label: "에버 상승", value: `${up}명`, tone: "ok" }]; if (dw) k.push({ label: "하락", value: `${dw}명`, tone: "bad" });
    k.push({ label: "유지", value: `${rows.length - up - dw}명` }, { label: `${tq}분기 평균`, value: cv.length ? (cv.reduce((a, b) => a + b, 0) / cv.length).toFixed(1) : "-" });
    pg.body.append(kpis(k), table([C("회원", 1.4), C(`${sq}분기 기준`, 1.2), C(`${sq}분기 누적`, 1.2), C(`${tq}분기 책정`, 1.2), C("변동", 1)],
      rows.map((r) => { const d = dl(r); return [{ t: maskNm(r.m.name), bold: (d || 0) > 0 }, r.prev != null ? String(r.prev) : "-", r.act != null ? r.act.toFixed(1) : "-", { t: r.cur != null ? String(r.cur) : "-", bold: true, color: (d || 0) > 0 ? GRN : null }, d == null ? { t: "-", color: MUT } : d > 0 ? { t: `▲ ${d}`, bold: true, pill: "green" } : d < 0 ? { t: `▼ ${-d}`, bold: true, color: RED } : { t: "유지", color: MUT }]; }),
      { highlightRows: new Set(rows.map((r, i) => ((dl(r) || 0) > 0 ? i : -1)).filter((i) => i >= 0)) }));
    pg.foot("에버 상승 회원 강조 · 하락 없음(유지/상승) · 관리자 책정값 우선 · 활동 회원 전체"); return pg;
  };
  /* 진행중인 분기 에버: 입력화면-분기에버와 같은 값(기준에버·누적에버·조정에버), 1차 기준에버 · 2차 누적에버 순 */
  const curQ = () => Math.floor((mn(today()) - 1) / 3) + 1;
  const pageQuarterNow = () => {
    const q = curQ(), rows = Svc.quarterRows(q);
    const diff = (r) => (r.base > 0 && r.cum > 0 ? r.cum - r.base : null);
    const up = rows.filter((r) => (diff(r) || 0) > 0).length, played = rows.filter((r) => r.cum > 0), bs = rows.map((r) => r.base).filter((v) => v > 0);
    const pg = newPage("분기 에버 (진행중)", `${yr()}년 ${q}분기 · ${today().slice(5).replace("-", "/")} 현재`);
    pg.body.append(kpis([{ label: "회원", value: `${rows.length}명` }, { label: "기록 있음", value: `${played.length}명` }, { label: "기준 초과", value: `${up}명`, tone: "ok" }, { label: `${q}분기 기준 평균`, value: bs.length ? (bs.reduce((a, b) => a + b, 0) / bs.length).toFixed(1) : "-" }]),
      table([C("순번", 0.7), C("회원", 1.4), C("기준에버", 1.1), C("누적에버", 1.1), C("차이", 1), C("조정에버", 1.1)],
        rows.map((r, i) => { const d = diff(r); return [{ t: i + 1, bold: true }, { t: maskNm(r.name), bold: (d || 0) > 0 }, r.base > 0 ? String(r.base) : "-", { t: r.cum > 0 ? r.cum.toFixed(1) : "-", bold: true }, d == null ? { t: "-", color: MUT } : d > 0 ? { t: `+${d.toFixed(1)}`, bold: true, color: GRN } : { t: d.toFixed(1), color: d < 0 ? RED : MUT }, r.adj != null ? String(r.adj) : "-"]; }),
        { highlightRows: new Set(rows.map((r, i) => ((diff(r) || 0) > 0 ? i : -1)).filter((i) => i >= 0)) }));
    pg.foot("진행중 분기 · 1차 기준에버 · 2차 누적에버 순 · 분기가 끝나면 책정에버가 결정돼요"); return pg;
  };

  /* 항목 → 페이지 목록 (분기에버는 선택한 분기마다 한 장) */
  /* 개인기록 쪽: 넉 달(1~4 / 5~8 / 9~12월)마다 한 장, 글자 크기는 모든 쪽 같게, 월 머리줄 아래 모임별 게임. 편차 = 평균 − 그 분기 기준에버 */
  const pagePersonal = (m, list, label) => {
    const roles = roleMap(S.games.filter((g) => g.gameDate && yearOf(g.gameDate) === yr()));
    const stat = (gs) => { const v = gs.flatMap((g) => sc(g).filter((x) => x > 0)); return { n: v.length, avg: v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0, hi: v.length ? Math.max(...v) : 0 }; };
    const all = stat(list), gc = [0, 1, 2, 3].filter((i) => list.some((g) => sc(g)[i] > 0)), rows = [];
    const NOTE = { HIGH: "최고하이", EVER: "에버하이", ALL: "올카" };
    [...new Set(list.map((g) => mn(g.gameDate)))].forEach((mo) => {
      const gs = list.filter((g) => mn(g.gameDate) === mo), st = stat(gs);
      if (rows.length) rows.push({ gap: true }); // 달 사이 간격
      rows.push({ group: `${mo}월  ·  ${gs.length}회 · ${st.n}G · 평균 ${st.avg.toFixed(1)}` });
      gs.forEach((g) => {
        const v = sc(g).filter((x) => x > 0), tot = v.reduce((a, b) => a + b, 0), avg = tot / v.length, b = qBase(m, g.gameDate), d = b > 0 ? avg - b : null, r = roles.get(g.recordId), wd = wkDate(g.gameDate);
        rows.push([`${mn(wd)}/${pad2(dn(wd))}`, gtype(g), ...gc.map((i) => (sc(g)[i] > 0 ? String(sc(g)[i]) : "-")), { t: String(tot), bold: true }, avg.toFixed(1), d == null ? "-" : { t: (d >= 0 ? "+" : "") + d.toFixed(1), color: d >= 0 ? GRN : RED }, r ? NOTE[r.role] || "" : ""]);
      });
    });
    const pg = std(newPage(`개인 기록 · ${maskNm(m.name)}`, `${yr()}년 · ${label}`));
    pg.body.append(kpis([{ label: "게임수", value: `${all.n}G` }, { label: "평균", value: all.avg.toFixed(1) }, { label: "최고", value: String(all.hi), tone: "warn" }, { label: "참가", value: `${list.length}회` }]));
    pg.body.append(table([C("게임일", 1.05), C("모임", 0.85), ...gc.map((i) => C(`${i + 1}G`, 0.8)), C("합계", 0.95), C("평균", 1.05), C("편차", 1), C("비고", 1.45)], rows, { fs: 32 }));
    pg.root.classList.add("alp-pers"); pg.foot("편차 = 평균 − 그 분기 기준에버"); return pg;
  };
  const personalPages = (item) => {
    const m = mById().get(+item.key.slice(7)); if (!m) return [];
    const mine = gamesOf(m.memberId).filter((g) => included(m, g.gameDate)).sort((a, b) => (a.gameDate < b.gameDate ? -1 : a.gameDate > b.gameDate ? 1 : a.recordId - b.recordId));
    return [["1~4월", 1, 4], ["5~8월", 5, 8], ["9~12월", 9, 12]].map(([label, a, b]) => { const l = mine.filter((g) => mn(g.gameDate) >= a && mn(g.gameDate) <= b); return l.length ? { item, el: pagePersonal(m, l, label), sub: label, suffix: `_${label.replace("~", "-")}` } : null; }).filter(Boolean);
  };
  function pagesOf(item) {
    const k = item.key, one = (el, extra = {}) => [{ item, el, ...extra }];
    if (k === "MEMBER") return one(pageMembers(false)); if (k === "MEMBER_CONTACT") return one(pageMembers(true));
    if (k === "LEDGER_ANNUAL_WIDE") return one(pageLedgerAnnual()); if (k === "LEDGER_SUMMARY") return one(pageLedgerSummary());
    if (k.startsWith("LEDGER_M_")) return one(pageLedgerMonth(+k.slice(9)));
    if (k === "FEE") return one(pageFee()); if (k === "LOCKER") return one(pageLocker()); if (k === "GAME_RANK") return one(pageRank());
    if (k === "GAME_QUARTER") { const ch = AL.qpick.size ? [...AL.qpick].sort() : [0]; return ch.map((c) => ({ item, el: pageQuarter(c), suffix: ch.length > 1 || c ? (c ? `_${c}분기` : "_자동") : "", sub: ch.length > 1 || c ? (c ? `${c}분기` : "자동") : null })); }
    if (k.startsWith("GAME_MEET_")) { const [, , d, t] = k.split("_"), mt = meetings().find((x) => x.date === d && x.type === t); return mt ? one(pageMeeting(mt)) : []; }
    if (k.startsWith("GAME_P_")) return personalPages(item);
    return [];
  }

  /* ---------- 그림으로 만들기 (html2canvas) ---------- */
  function fit(root) {
    const body = root.querySelector(".alp-body"), head = root.querySelector(".alp-head"), foot = root.querySelector(".alp-foot");
    const lim = () => 1920 - head.offsetHeight - foot.offsetHeight - 90;
    let rs = +root.dataset.rs || 1; root.style.setProperty("--rs", rs);
    const low = root.classList.contains("alp-std") ? 0.35 : 0.6; while (body.scrollHeight > lim() && rs > low) { rs = Math.round((rs - 0.04) * 100) / 100; root.style.setProperty("--rs", rs); root.classList.toggle("alp-compact", rs < 1); }
    if (body.scrollHeight > lim()) { const k = lim() / body.scrollHeight; body.style.width = 1080 / k + "px"; body.style.transformOrigin = "0 0"; body.style.transform = `scale(${k})`; body.style.height = lim() + "px"; }
  }
  let stage = null;
  const getStage = () => { if (!stage) { stage = h("div", { id: "alstage", "aria-hidden": "true" }); document.body.append(stage); } return stage; };
  async function snap(el0) {
    const el = el0.root || el0;
    const st = getStage(); st.textContent = ""; st.append(el); fit(el);
    await new Promise((r) => requestAnimationFrame(() => r()));
    const canvas = await window.html2canvas(el, { scale: 1, width: 1080, height: 1920, backgroundColor: "#ffffff", logging: false, useCORS: true, windowWidth: 1080 });
    const rects = {}; const base = el.getBoundingClientRect();
    el.querySelectorAll("[data-pg]").forEach((n) => { const r = n.getBoundingClientRect(); (rects[n.dataset.pg] = rects[n.dataset.pg] || []).push([r.left - base.left, r.top - base.top, r.width, r.height]); });
    const url = canvas.toDataURL("image/jpeg", 0.9);
    st.textContent = ""; return { url, rects };
  }
  const dataToBlob = (u) => { const b = atob(u.split(",")[1]), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: "image/jpeg" }); };
  const stamp = () => { const d = new Date(); return `${String(d.getFullYear()).slice(2)}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`; };
  const safe = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, "_");

  /* 색인 쪽(표지 + 분류별 색인): 합친 PDF와 독립뷰어에 넣어요 */
  function indexPage(pages) {
    const pg = newPage("기록앨범 색인", `${yr()}년 · 총 ${pages.length + 1}쪽`);
    const wrap = h("div", { class: "alp-idx" });
    MAJOR_ORDER.forEach((maj, n) => {
      const mine = pages.map((p, i) => ({ p, no: i + 2 })).filter((x) => x.p.major === maj); if (!mine.length) return;
      wrap.append(h("div", { class: "alp-imaj", "data-pg": mine[0].no }, h("b", {}, `${n + 1}. ${maj}`), h("span", {}, `${mine[0].no}쪽`)));
      let lastMid = null;
      mine.forEach((x) => {
        if (x.p.middle !== lastMid) { lastMid = x.p.middle; wrap.append(h("div", { class: "alp-imid", "data-pg": x.no }, h("span", {}, x.p.middle), h("span", {}, `${x.no}쪽`))); }
        if (x.p.minor) wrap.append(h("div", { class: "alp-imin", "data-pg": x.no }, h("span", {}, x.p.minor), h("span", {}, `${x.no}쪽`)));
      });
    });
    pg.body.append(wrap); pg.foot(`${clubName()} · ${asOf()}`); return pg.root;
  }

  /* ---------- 독립뷰어 HTML ---------- */
  function viewerHtml(meta, pages) {
    const data = JSON.stringify({ club: meta.club, year: meta.year, made: meta.made, pages: pages.map((p) => ({ t: p.title, major: p.major, mid: p.middle, minor: p.minor, img: p.url })) }).replace(/</g, "\\u003c");
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${meta.club.replace(/[<>&]/g, "")} 기록앨범 ${meta.year}</title><style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,"Malgun Gothic","Apple SD Gothic Neo",sans-serif;background:#eef3f8;color:#1d2b3a}
header{background:linear-gradient(135deg,#14304f,#2d6f9f);color:#fff;padding:28px 20px;text-align:center}header h1{margin:0 0 6px;font-size:26px}header p{margin:0;opacity:.85}
main{max-width:1100px;margin:0 auto;padding:16px}h2{font-size:17px;margin:22px 4px 8px;color:#14304f}
.idx{background:#fff;border-radius:14px;padding:6px 14px;border:1px solid #e3eaf1}.idx .mj{font-weight:800;margin:10px 0 2px;color:#14304f}.idx a{display:flex;justify-content:space-between;padding:7px 10px;border-radius:8px;color:#1d2b3a;text-decoration:none;cursor:pointer;font-size:14px}.idx a:hover{background:#e8f1f8}.idx a.mn{padding-left:28px;color:#475467}
.th{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.th figure{margin:0;background:#fff;border:1px solid #e3eaf1;border-radius:12px;padding:8px;cursor:pointer}.th img{width:100%;display:block;border-radius:6px}.th figcaption{font-size:12px;text-align:center;margin-top:6px;color:#475467}
#fs{position:fixed;top:0;left:0;width:100%;height:100vh;height:100dvh;padding-bottom:env(safe-area-inset-bottom);background:#0b1622;display:none;flex-direction:column;z-index:9}#fs.on{display:flex}#bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:calc(6px + env(safe-area-inset-top)) 10px 6px;color:#fff;background:#14304f}#bar b{order:-1;flex:1 1 100%;font-size:13px;text-align:center}@media(min-width:700px){#bar b{order:0;flex:1 1 140px;text-align:left}}#fs.bare #bar{display:none}#bar button{background:#2d6f9f;color:#fff;border:0;border-radius:8px;padding:8px 11px;font-size:14px;cursor:pointer}
#stage{flex:1;min-height:0;overflow:auto;display:flex}#stage img{max-width:none;display:block;background:#fff;margin:auto;flex:none}
</style></head><body><header><h1>${meta.club.replace(/[<>&]/g, "")}</h1><p>${meta.year}년 기록앨범 · 총 <span id="n"></span>쪽 · ${meta.made} 작성</p></header>
<main><h2>색인</h2><div class="idx" id="idx"></div><h2>쪽 보기</h2><div class="th" id="th"></div></main>
<div id="fs"><div id="bar"><button id="pv">◀ 이전</button><button id="nx">다음 ▶</button><b id="tt"></b><button id="zo">축소</button><button id="zi">확대</button><button id="fit">맞춤</button><button id="full">전체화면</button><button id="cl">닫기</button></div><div id="stage"><img id="im"></div></div>
<script>
const D=${data};const P=D.pages;let cur=0,zoom=0;const $=i=>document.getElementById(i);$("n").textContent=P.length;
const idx=$("idx");let lm=null,ll=null;P.forEach((p,i)=>{if(p.major!==lm){lm=p.major;ll=null;const d=document.createElement("div");d.className="mj";d.textContent=p.major;idx.append(d)}
if(p.mid!==ll){ll=p.mid;const a=document.createElement("a");a.innerHTML="<span></span><span>"+(i+1)+"쪽</span>";a.firstChild.textContent=p.mid;a.onclick=()=>open(i);idx.append(a)}
if(p.minor){const a=document.createElement("a");a.className="mn";a.innerHTML="<span></span><span>"+(i+1)+"쪽</span>";a.firstChild.textContent=p.minor;a.onclick=()=>open(i);idx.append(a)}});
P.forEach((p,i)=>{const f=document.createElement("figure");f.innerHTML="<img loading=lazy><figcaption></figcaption>";f.firstChild.src=p.img;f.lastChild.textContent=(i+1)+". "+(p.minor?p.mid+" · "+p.minor:p.mid);f.onclick=()=>open(i);$("th").append(f)});
let fz=0;function fitZ(){const s=$("stage"),im=$("im"),r=(im.naturalWidth||1080)/(im.naturalHeight||1920);zoom=fz=Math.min(s.clientWidth,(s.clientHeight-4)*r)/1080;apply()}
function sizeFs(){const v=window.visualViewport,h=v&&v.scale<=1.01?v.height:innerHeight;$("fs").style.height=Math.floor(h)+"px"}
function refit(){if(!$("fs").classList.contains("on"))return;sizeFs();fitZ()}
function apply(){$("im").style.width=Math.floor(1080*zoom)+"px"}
const de=document.documentElement,isFull=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
function goFull(){const f=de.requestFullscreen||de.webkitRequestFullscreen;if(f&&!isFull()){try{const p=f.call(de);if(p&&p.catch)p.catch(()=>{})}catch(e){}}}
function outFull(){const f=document.exitFullscreen||document.webkitExitFullscreen;if(f&&isFull()){try{const p=f.call(document);if(p&&p.catch)p.catch(()=>{})}catch(e){}}}
function setBare(on){$("fs").classList.toggle("bare",on);refit()}
function close_(){$("fs").classList.remove("on","bare");document.body.style.overflow="";outFull()}
function show(i){cur=(i+P.length)%P.length;$("im").src=P[cur].img;$("tt").textContent=(cur+1)+" / "+P.length+" · "+(P[cur].minor?P[cur].mid+" · "+P[cur].minor:P[cur].mid);$("stage").scrollTop=0}
function open(i){$("fs").classList.add("on");document.body.style.overflow="hidden";goFull();sizeFs();show(i);fitZ();setTimeout(refit,350)}
$("pv").onclick=()=>show(cur-1);$("nx").onclick=()=>show(cur+1);$("cl").onclick=close_;$("full").onclick=()=>{goFull();setBare(true)};$("im").onload=fitZ;
let tx=null,ty=0,swiped=false;$("stage").addEventListener("touchstart",e=>{swiped=false;tx=e.touches.length===1&&zoom<=fz*1.01?e.touches[0].clientX:null;if(tx!==null)ty=e.touches[0].clientY},{passive:true});
$("stage").addEventListener("touchend",e=>{if(tx===null)return;const dx=e.changedTouches[0].clientX-tx,dy=e.changedTouches[0].clientY-ty;tx=null;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5){swiped=true;show(cur+(dx<0?1:-1))}},{passive:true});
$("stage").onclick=()=>{if(swiped){swiped=false;return}setBare(!$("fs").classList.contains("bare"))};
document.addEventListener("fullscreenchange",()=>setTimeout(()=>{if(!isFull())$("fs").classList.remove("bare");refit()},100));
if(window.visualViewport)visualViewport.addEventListener("resize",()=>{if(visualViewport.scale<=1.01)refit()});addEventListener("orientationchange",()=>setTimeout(refit,300));$("zi").onclick=()=>{zoom*=1.25;apply()};$("zo").onclick=()=>{zoom/=1.25;apply()};$("fit").onclick=fitZ;
addEventListener("keydown",e=>{if(!$("fs").classList.contains("on"))return;if(e.key==="ArrowLeft")show(cur-1);else if(e.key==="ArrowRight")show(cur+1);else if(e.key==="Escape")close_()});
addEventListener("resize",refit);
<\/script></body></html>`;
  }

  /* ---------- 만들기 실행 ---------- */
  async function run() {
    if (AL.running) return; AL.running = true; AL.outputs = []; AL.screen = "result"; AL.progress = 0; AL.status = "라이브러리를 불러오는 중…"; draw();
    const setP = (n, t) => { AL.progress = n; AL.status = t; paintResult(); };
    try {
      await need.h2c(); const fm = AL.format;
      if (fm === "pdf" || fm === "both" || fm === "viewer") await need.pdf().catch((e) => { if (fm !== "viewer") throw e; });
      await need.zip().catch(() => {});
      const items = orderedSel(AL.confirm), isAll = items.length === AL.items.length;
      const pages = [];
      for (const it of items) for (const p of pagesOf(it)) pages.push(p);
      if (!pages.length) throw new Error("만들 항목이 없어요.");
      const done = [];
      for (let i = 0; i < pages.length; i++) {
        setP(Math.round((i / pages.length) * 90), `${i + 1} / ${pages.length} 장 그리는 중…`);
        const p = pages[i], path = pathOf(p.item);
        const r = await snap(p.el);
        done.push({ title: p.item.title + (p.sub ? ` ${p.sub}` : ""), major: path[0], middle: path[1], minor: path[2] ? path[2] + (p.sub ? ` ${p.sub}` : "") : (p.sub || null), fname: p.item.fname + (p.suffix || ""), url: r.url });
        await new Promise((r2) => setTimeout(r2, 0));
      }
      setP(92, "파일로 묶는 중…");
      const st = stamp(), add = (name, blob, note) => AL.outputs.push({ name, blob, note });
      const wantJpg = fm === "jpg" || fm === "both", wantPdf = fm === "pdf" || fm === "both";
      if (wantJpg) {
        const names = done.map((d, i) => `${pad2(i + 1)}_${safe(d.fname)}.jpg`);
        if (done.length === 1) add(names[0], dataToBlob(done[0].url), "JPG 1장");
        else { const z = new JSZip(), dir = isAll ? z.folder(`전체_${st}`) : z; done.forEach((d, i) => dir.file(names[i], dataToBlob(d.url))); add(`기록앨범_JPG_${st}.zip`, await z.generateAsync({ type: "blob" }), `JPG ${done.length}장 (ZIP)`); }
      }
      if (wantPdf) {
        const { jsPDF } = window.jspdf, mk = () => new jsPDF({ unit: "px", format: [1080, 1920], orientation: "portrait", hotfixes: ["px_scaling"], compress: true });
        if (isAll || (AL.mergePdf && done.length > 1)) {
          const ix = await snap(indexPage(done)), doc = mk();
          doc.addImage(ix.url, "JPEG", 0, 0, 1080, 1920); doc.setProperties({ title: `${clubName()} 기록앨범 ${yr()}` });
          Object.entries(ix.rects).forEach(([pgNo, list]) => list.forEach(([x, y, w, hh]) => doc.link(x, y, w, hh, { pageNumber: +pgNo })));
          const outline = doc.outline, nodes = new Map();
          done.forEach((d, i) => {
            doc.addPage([1080, 1920], "portrait"); doc.addImage(d.url, "JPEG", 0, 0, 1080, 1920);
            const pgn = i + 2, key1 = d.major, key2 = d.major + "|" + d.middle;
            if (!nodes.has(key1)) nodes.set(key1, outline.add(null, d.major, { pageNumber: pgn }));
            if (!nodes.has(key2)) nodes.set(key2, outline.add(nodes.get(key1), d.middle, { pageNumber: pgn }));
            if (d.minor) outline.add(nodes.get(key2), d.minor, { pageNumber: pgn });
          });
          add(`기록앨범_${st}.pdf`, doc.output("blob"), `PDF 1개 · ${done.length + 1}쪽 (색인·책갈피)`);
        } else if (done.length === 1) { const doc = mk(); doc.addImage(done[0].url, "JPEG", 0, 0, 1080, 1920); add(`${safe(done[0].fname)}.pdf`, doc.output("blob"), "PDF 1개"); }
        else { const z = new JSZip(); done.forEach((d, i) => { const doc = mk(); doc.addImage(d.url, "JPEG", 0, 0, 1080, 1920); z.file(`${pad2(i + 1)}_${safe(d.fname)}.pdf`, doc.output("arraybuffer")); }); add(`기록앨범_PDF_${st}.zip`, await z.generateAsync({ type: "blob" }), `PDF ${done.length}개 (ZIP)`); }
      }
      if (fm === "viewer") {
        const html = viewerHtml({ club: clubName(), year: yr(), made: today() }, done);
        add(`hangaram_album_${yr()}.html`, new Blob([html], { type: "text/html" }), `독립뷰어 1개 · ${done.length}쪽 (인터넷 없이 열려요)`);
      }
      setP(100, "완료! 아래에서 내려받으세요.");
    } catch (e) { console.error(e); AL.status = "만들지 못했어요: " + e.message; AL.failed = true; }
    AL.running = false; paintResult();
  }
  const download = (o) => { const a = document.createElement("a"); a.href = URL.createObjectURL(o.blob); a.download = o.name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); };

  /* ---------- 화면 ---------- */
  const mount = () => view;
  const stateOf = (keys, set = AL.sel) => { const n = keys.filter((k) => set.has(k)).length; return n === 0 ? 0 : n === keys.length ? 2 : 1; };
  const cb = (st, onclick) => h("button", { type: "button", class: "alcb s" + st, onclick, "aria-label": "선택" }, st === 2 ? "✓" : st === 1 ? "–" : "");
  const gi = (g) => AL.items.filter((i) => i.group === g);
  const checkRow = (st, title, sub, count, onCheck, onOpen) => h("div", { class: "alrow" }, cb(st, onCheck), h("div", { class: "altx", onclick: onOpen || onCheck }, h("b", {}, title), sub ? h("small", {}, sub) : null), count ? h("span", { class: "alcnt" }, count) : null, onOpen ? h("button", { type: "button", class: "alopen", onclick: onOpen }, "세부항목 ›") : null);
  const itemRow = (it, indent) => h("div", { class: "alrow" + (indent ? " ind" : "") }, cb(AL.sel.has(it.key) ? 2 : 0, () => { AL.sel.has(it.key) ? AL.sel.delete(it.key) : AL.sel.add(it.key); draw(); }), h("div", { class: "altx", onclick: () => { AL.sel.has(it.key) ? AL.sel.delete(it.key) : AL.sel.add(it.key); draw(); } }, h("b", {}, it.title), h("small", {}, it.subtitle)));
  const hint = (t, right, onRight) => h("div", { class: "alhint" }, h("b", {}, t), right ? (onRight ? h("button", { type: "button", class: "alopen", onclick: onRight }, right) : h("span", {}, right)) : null);
  const abtn = (t, onclick, cls = "", dis = false) => h("button", { type: "button", class: "albtn " + cls, onclick, disabled: dis }, t);
  const allBar = (label, st, sub, onclick) => h("div", { class: "alall" }, cb(st, onclick), h("b", {}, label), h("span", {}, sub));

  function quarterPicker() {
    const opts = [[0, "자동"], [1, "1→2분기"], [2, "2→3분기"], [3, "3→4분기"], [4, `4분기→${yr() + 1} 1분기`]];
    return h("div", { class: "alq" }, h("b", {}, "분기에버 분기 선택 (선택한 분기마다 한 장)"), h("div", {}, opts.map(([v, t]) => h("label", { class: "alqo" }, h("input", { type: "checkbox", checked: AL.qpick.has(v), onchange: (e) => { e.target.checked ? AL.qpick.add(v) : AL.qpick.delete(v); if (!AL.qpick.size) AL.qpick.add(0); } }), t))));
  }
  function renderMain() {
    const allKeys = AL.items.map((i) => i.key), left = h("div", { class: "alcol" }), right = h("div", { class: "alcol" });
    const gsel = GROUPS.filter((g) => gi(g).some((i) => AL.sel.has(i.key))).length;
    left.append(allBar("전체 선택", stateOf(allKeys), `${gsel} / ${GROUPS.length} 메뉴 선택`, () => { if (stateOf(allKeys) === 2) AL.sel.clear(); else { allKeys.forEach((k) => AL.sel.add(k)); AL.qpick = new Set([1, 2, 3, 4]); } draw(); }), hint("기록앨범 항목", "세부항목 →"));
    const card = h("div", { class: "alcard alscroll" });
    GROUPS.forEach((g) => {
      const list = gi(g); if (!list.length) return; const keys = list.map((i) => i.key);
      const sub = list.length === 1 ? list[0].subtitle : g === G_LEDGER ? "1년결산 + 월별 요약 + 월별 상세" : g === G_GAME ? "모임기록 · 순위표 · 분기에버 · 개인기록" : `${list.length}개 항목`;
      card.append(checkRow(stateOf(keys), g, sub, list.length > 1 ? `${keys.filter((k) => AL.sel.has(k)).length} / ${keys.length}` : null, () => { stateOf(keys) === 2 ? keys.forEach((k) => AL.sel.delete(k)) : keys.forEach((k) => AL.sel.add(k)); draw(); }, list.length > 1 ? () => { AL.group = g; AL.screen = "sub"; draw(); } : null));
    });
    left.append(card);
    right.append(hint("파일 형식"));
    const seg = h("div", { class: "alseg" }, [["jpg", "이미지(JPG)"], ["pdf", "PDF"], ["both", "JPG + PDF"], ["viewer", "단독실행"]].map(([v, t]) => h("button", { type: "button", class: AL.format === v ? "on" : "", onclick: () => { AL.format = v; savePref(); draw(); } }, t)));
    const sw = (t, key) => h("label", { class: "alsw" }, h("span", {}, t), h("input", { type: "checkbox", checked: AL[key], onchange: (e) => { AL[key] = e.target.checked; savePref(); } }));
    right.append(seg, h("div", { class: "alcard" }, sw("이름 가운데 글자 가리기", "maskName"), sw("연락처 가운데 4자리 가리기", "maskPhone"), sw("선택 항목 PDF 한 파일로 합치기", "mergePdf")));
    right.append(h("div", { class: "alnote" }, "※ 파일은 이 컴퓨터로 내려받아요. 전체 선택 시 JPG는 ‘전체_날짜’ 폴더가 든 ZIP으로, PDF는 대분류(회원현황/기록현황/장부현황/회비현황/락카현황) 순서로 묶은 한 파일로 만들고 색인쪽과 PDF 책갈피(대분류 › 중분류 › 소분류)를 넣어요."));
    if (AL.format === "viewer") right.append(h("div", { class: "alnote" }, "※ 단독실행: 선택한 항목을 인터넷·앱 없이 열리는 독립뷰어 HTML 파일 1개로 만들어요. 표지(클럽명·연도·총 쪽수), 분류별 색인(누르면 해당 쪽 이동), 쪽 목록, 전체화면 보기(이전/다음·확대)가 들어 있어요."));
    return [h("div", { class: "alcols" }, left, right), h("div", { class: "albar" }, abtn(AL.sel.size ? `선택 항목 ${AL.sel.size}개 만들기` : "항목을 선택하세요", () => { AL.confirm = new Set(AL.sel); AL.screen = "confirm"; draw(); }, "pri", !AL.sel.size))];
  }
  function renderSub() {
    const g = AL.group, list = gi(g), keys = list.map((i) => i.key), left = h("div", { class: "alcol" }), right = h("div", { class: "alcol" });
    left.append(allBar("전체 선택", stateOf(keys), `${keys.filter((k) => AL.sel.has(k)).length} / ${keys.length} 선택`, () => { stateOf(keys) === 2 ? keys.forEach((k) => AL.sel.delete(k)) : keys.forEach((k) => AL.sel.add(k)); draw(); }));
    if (g === G_LEDGER) {
      const months = list.filter((i) => i.key.startsWith("LEDGER_M_"));
      left.append(h("div", { class: "alcard" }, list.filter((i) => !i.key.startsWith("LEDGER_M_")).map((i) => itemRow(i))));
      right.append(hint(`월별 상세 (${yr()}년)`, "최근 3개월 선택", () => { months.forEach((i) => AL.sel.delete(i.key)); months.slice(-3).forEach((i) => AL.sel.add(i.key)); draw(); }), h("div", { class: "alcard alscroll" }, months.map((i) => itemRow(i))));
    } else if (g === G_GAME) {
      const meets = list.filter((i) => i.key.startsWith("GAME_MEET_")), mk = meets.map((i) => i.key);
      const people = list.filter((i) => i.key.startsWith("GAME_P_")), pk = people.map((i) => i.key);
      left.append(h("div", { class: "alcard" }, list.filter((i) => !i.key.startsWith("GAME_MEET_") && !i.key.startsWith("GAME_P_")).map((i) => itemRow(i))), quarterPicker());
      right.append(hint("모임기록 (일자별)", `${mk.filter((k) => AL.sel.has(k)).length} / ${mk.length}`),
        h("div", { class: "alcard alscroll" }, meets.length ? [checkRow(stateOf(mk), "모임기록 전체", `${meets.length}회`, null, () => { stateOf(mk) === 2 ? mk.forEach((k) => AL.sel.delete(k)) : mk.forEach((k) => AL.sel.add(k)); draw(); }), ...meets.map((i) => itemRow(i, true))] : h("div", { class: "alnote" }, "선택한 연도의 모임기록이 없습니다.")));
      if (people.length) right.append(hint("개인기록 (회원별)", `${pk.filter((k) => AL.sel.has(k)).length} / ${pk.length}`),
        h("div", { class: "alcard alscroll" }, [checkRow(stateOf(pk), "회원 전체", `${people.length}명`, null, () => { stateOf(pk) === 2 ? pk.forEach((k) => AL.sel.delete(k)) : pk.forEach((k) => AL.sel.add(k)); draw(); }), ...people.map((i) => itemRow(i, true))]));
    } else left.append(h("div", { class: "alcard" }, list.map((i) => itemRow(i))));
    return [h("div", { class: "alcols" }, left, right), h("div", { class: "albar" }, abtn("해제", () => { keys.forEach((k) => AL.sel.delete(k)); draw(); }), abtn(`${keys.filter((k) => AL.sel.has(k)).length}개 선택 완료`, () => { AL.screen = "main"; draw(); }, "pri"))];
  }
  function renderConfirm() {
    const list = orderedSel(AL.sel), n = AL.confirm.size, isAll = n === AL.items.length, f = AL.format;
    const chips = []; if (f === "viewer") chips.push(`독립뷰어 HTML 1개(${n}항목)`); if (f === "jpg" || f === "both") chips.push(`JPG ${n}장`); if (f === "pdf" || f === "both") chips.push(isAll || (AL.mergePdf && n > 1) ? "PDF 1개(책갈피 색인)" : `PDF ${n}개`);
    if (AL.maskPhone) chips.push("연락처 가림"); if (AL.maskName) chips.push("이름 가림");
    const left = h("div", { class: "alcol" }, hint("만들 항목 (체크 해제 시 제외)", `${n}개`), h("div", { class: "alcard alscroll" }, list.map((it) => checkRow(AL.confirm.has(it.key) ? 2 : 0, `${pathOf(it)[1]} ${pathOf(it)[2] || ""}`.trim() === it.title ? it.title : `${it.group} · ${it.title}`, null, null, () => { AL.confirm.has(it.key) ? AL.confirm.delete(it.key) : AL.confirm.add(it.key); draw(); }))));
    const right = h("div", { class: "alcol" }, h("div", { class: "alcard" }, h("div", { class: "alchips" }, chips.join("   ·   ")), h("div", { class: "alnote" }, "저장: 내려받기 폴더(브라우저 설정)" + (isAll && (f === "jpg" || f === "both") ? "\n전체 선택: JPG는 ZIP 안 ‘전체_날짜’ 폴더에 담겨요." : ""))));
    return [h("div", { class: "alcols" }, left, right), h("div", { class: "albar" }, abtn("취소", () => { AL.screen = "main"; draw(); }), abtn("실행", run, "pri", n === 0))];
  }
  let resultBox = null;
  function paintResult() {
    if (!resultBox || !resultBox.isConnected) return;
    resultBox.textContent = "";
    resultBox.append(h("div", { class: "alstatus" + (AL.failed ? " bad" : "") }, AL.status), h("div", { class: "alprog" }, h("i", { style: `width:${AL.progress}%` })));
    if (!AL.running) {
      AL.outputs.forEach((o) => resultBox.append(h("div", { class: "alout" }, h("div", {}, h("b", {}, o.name), h("small", {}, o.note + " · " + (o.blob.size / 1048576).toFixed(1) + "MB")), abtn("내려받기", () => download(o), "pri"))));
      resultBox.append(h("div", { class: "albar" }, abtn("처음으로", () => { AL.screen = "main"; AL.failed = false; draw(); })));
    }
  }
  function renderResult() { resultBox = h("div", { class: "alresult" }); setTimeout(paintResult, 0); return [resultBox]; }

  function yearPick() {
    const years = dataYears();
    if (AL.screen !== "main") return `${yr()}년 자료`;
    return h("select", { class: "alyear", "aria-label": "자료 연도 선택", style: "width:auto;font:inherit;color:inherit;font-weight:700;background:#fff;border:1px solid #b9cbdc;border-radius:8px;padding:2px 6px", onchange: (e) => { const v = +e.target.value; AL.year = v === S.year ? null : v; AL.sel.clear(); AL.qpick = new Set([0]); draw(); } },
      years.map((y) => h("option", { value: String(y), selected: y === yr() }, `${y}년 자료`)));
  }
  function draw() {
    if (AL.year && !dataYears().includes(AL.year)) AL.year = null;
    AL.items = buildItems();
    const valid = new Set(AL.items.map((i) => i.key)); [...AL.sel].forEach((k) => { if (!valid.has(k)) AL.sel.delete(k); });
    // 같은 화면에서 항목을 선택·해제할 때 목록이 맨 위로 올라가지 않도록 스크롤 위치를 기억했다가 되돌린다
    const scrollSel = ".alscroll,.alcols,.alcol,.alcard", sameScr = AL._scr === AL.screen + "|" + (AL.group || "");
    const keep = sameScr ? [...view.querySelectorAll(scrollSel)].map((e) => e.scrollTop) : null, keepY = sameScr ? window.scrollY : 0, phone = document.body.classList.contains("phmode");
    AL._scr = AL.screen + "|" + (AL.group || "");
    const parts = AL.screen === "sub" ? renderSub() : AL.screen === "confirm" ? renderConfirm() : AL.screen === "result" ? renderResult() : renderMain();
    const title = AL.screen === "sub" ? `${AL.group} 세부항목` : AL.screen === "confirm" ? "기록앨범 만들기 확인" : "기록앨범 만들기";
    const root = h("div", { class: "tbroot alroot" }, h("div", { class: "altitle" }, title, h("small", {}, `${clubName()} · `, yearPick())), ...parts);
    // 세로(폰) 고정 영역: 기록앨범 만들기 = 제목 줄('한가람 B.C · 2026년 자료')까지 고정·아래는 스크롤 /
    //   장부기록·게임기록 세부항목 = 위쪽 전체(전체 선택·항목·'최근 3개월 선택' 또는 '0 / 46' 줄)까지 고정·아래 목록만 스크롤. 만들기/완료 버튼 줄은 맨 아래 고정
    const fixedPh = phone && AL.screen !== "result", subFix = fixedPh && AL.screen === "sub" && (AL.group === G_LEDGER || AL.group === G_GAME);
    if (fixedPh) { root.classList.add("alph"); if (subFix) root.classList.add("alsubfix"); }
    view.textContent = ""; view.append(root);
    const nav = $("bnav"), navTop = nav && !nav.hidden && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect().top : window.innerHeight;
    if (phone && !fixedPh) { root.style.height = ""; document.documentElement.classList.remove("fitpage"); window.scrollTo(0, keepY); } // 만드는 중 화면: 길면 화면 전체 스크롤
    else { window.scrollTo(0, 0); const hh = Math.max(420, navTop - root.getBoundingClientRect().top - 6) + "px"; root.style.height = hh; root.style.setProperty("--alph", hh); document.documentElement.classList.add("fitpage"); } // --alph: 폰 CSS 의 height:auto!important 를 이기기 위한 값
    if (window.tbSqueeze) window.tbSqueeze(); // 목록이 잘리지 않게 줄 간격 자동 조절
    if (keep) { const els = [...root.querySelectorAll(scrollSel)]; if (els.length === keep.length) els.forEach((e, i) => { if (keep[i] > 0) e.scrollTop = keep[i]; }); }
  }
  /* ---------- 홈 화면 '기록앨범' 박스 (albumbox.html 안에서만 사용) ----------
     홈이 같은 출처 iframe 으로 이 화면을 끼워 넣고 AlbumBox.groups() / show() 를 불러요.
     분류(기록현황·장부현황·회비현황·락카현황·회원현황)별로 항목을 묶어 드롭메뉴에 보여 줘요.
       meet 최근 모임 / quarter 분기에버(분기가 끝나 책정에버가 결정된 뒤에만) / annual 1년결산 / summary 월별 요약 / month 이번 달 월별 장부 상세
       fee 회비 납부 현황 / locker 락카 현황 / member 회원 목록(연락처 가운데 4자리 가림) */
  // 환경설정 '주차별' 목록(매주 수요일 게임일)에서 그 기록이 속한 주의 일자 → 'M/DD일' (예: 11/26 기록 → 11월 4주차 11/25일)
  const wkDay = (d) => { const wd = wkDate(d); return `${mn(wd)}/${pad2(dn(wd))}일`; };
  const masked = (fn) => { const old = AL.maskPhone; AL.maskPhone = true; try { return fn(); } finally { AL.maskPhone = old; } }; // 홈에서는 연락처 가운데 4자리를 항상 가림
  /* 홈 박스의 자료 연도(분류별): 1월인데 해당년도 입력이 아직 없으면 전년도를 보여 주고, 첫 입력이 들어오면 해당년도.
     기록현황 = 점수 기록, 장부현황 = 장부 내역, 회비현황 = 회비 납부. 락카·회원은 늘 해당년도. */
  const useYear = (kind) => {
    if (!window.ALBUM_BOX) return;
    const has = /^(annual|summary|month|lm@)/.test(kind) ? (y) => S.ledger.some((l) => l.date && yearOf(l.date) === y)
      : kind === "fee" ? (y) => S.fees.some((f) => f.year === y)
      : /^(meet|rank|quarter|qnow|q@)/.test(kind) ? (y) => S.games.some((g) => g.gameDate && yearOf(g.gameDate) === y) : null;
    AL.year = has && mn(today()) === 1 && S.year === Y() && !has(Y()) && has(Y() - 1) ? Y() - 1 : null;
  };
  const boxPick = (kind) => {
    useYear(kind);
    const curMonth = () => { const months = [...new Set(ledgerAll().map((l) => mn(l.date)))].sort((a, b) => a - b); return months.length ? (!past() && months.includes(mn(today())) ? mn(today()) : months[months.length - 1]) : 0; };
    if (kind === "meet") { const ms = meetings(); const mt = ms[ms.length - 1]; return mt ? { label: `최근 모임 (${wkDay(mt.date)} ${mt.type})`, make: () => pageMeeting(mt) } : null; }
    if (kind.startsWith("meet@")) { const [, d, t] = kind.split("@"), mt = meetings().find((x) => x.date === d && x.type === t); return mt ? { label: `${wkDay(mt.date)} ${mt.type} 모임 결과`, make: () => pageMeeting(mt) } : null; }
    if (kind.startsWith("lm@")) { const m = +kind.slice(3); return ledgerAll().some((l) => mn(l.date) === m) ? { label: `${m}월 장부 상세`, make: () => pageLedgerMonth(m) } : null; }
    if (kind === "rank") return S.games.some((g) => g.gameDate && yearOf(g.gameDate) === yr()) ? { label: `순위표 (${yr()}년 누적)`, make: () => pageRank() } : null;
    if (kind === "contact") return { label: "연락처(뷰)", make: () => masked(() => pageMembers(true)) };
    if (kind === "quarter") {
      const [sy, sq, ty, tq] = spanOf(0); // 지난 분기(책정에버가 결정된 가장 최근 구간)
      return { label: `지난 분기에버 (${sy !== ty ? pad2(sy % 100) + "년 " : ""}${sq}→${tq}분기)`, make: () => pageQuarter(0) };
    }
    if (kind.startsWith("q@")) { // 분기에버 소분류: 지난 분기는 'q분기 기준·누적 → 다음 분기 책정', 지금 분기는 진행중 화면, 아직 오지 않은 분기는 없음
      const q = +kind.slice(2), cq = curQ();
      if (!(q >= 1 && q <= 4) || (yr() === Y() && q > cq)) return null;
      if (yr() === Y() && q === cq && !curQuarterOver()) return Svc.quarterRows ? { label: `${q}분기 (진행중)`, make: () => pageQuarterNow() } : null;
      return { label: `${q}분기 (${q < 4 ? q + 1 + "분기" : "다음해 1분기"} 책정)`, make: () => pageQuarter(q) };
    }
    if (kind === "qnow") return Svc.quarterRows && !past() && !curQuarterOver() ? { label: `진행중 분기에버 (${curQ()}분기)`, make: () => pageQuarterNow() } : null;
    if (kind === "annual") return ledgerAll().length ? { label: `1년결산 (${yr()}년)`, make: () => pageLedgerAnnual() } : null;
    if (kind === "summary") { const m = curMonth(); return m ? { label: `월별 요약 (${m}월 기준)`, make: () => pageLedgerSummary() } : null; }
    if (kind === "month") { const m = curMonth(); return m ? { label: `${m}월 장부 상세`, make: () => pageLedgerMonth(m) } : null; }
    if (kind === "fee") return { label: "회비 납부 현황", make: () => pageFee() };
    if (kind === "locker") return lockersShown().length ? { label: "락카 현황", make: () => pageLocker() } : null;
    if (kind === "member") return { label: "회원목록", make: () => masked(() => pageMembers(false)) };
    return null;
  };
  const BOX_GROUPS = [["기록현황", ["meet", "quarter", "qnow"]], ["장부현황", ["annual", "summary", "month"]], ["회비현황", ["fee"]], ["락카현황", ["locker"]], ["회원현황", ["member"]]];
  /* 두 손가락 확대(핀치): 팝업 제목줄·박스 크기는 그대로 두고 그림(결과물)만 같은 비율로 키워요. 확대하면 그림 화면 안에서 손가락으로 밀어 이동하고, 다시 오므리면(1배) 원래대로.
     한 화면 맞춤(fit)에서는 그림 화면을 팝업 본문 크기로 넓히고, 돋보기(pin)에서는 확대 배율만 곱해요. 브라우저 자체 확대는 touch-action 으로 막아 두었어요(albumbox.html). */
  const UZ = {
    U: 1, mode: null,
    // 최대 배율은 기기 화면 크기에서 정해요: 한 장의 설계 크기(1080px 기준)의 1.2배까지(글자가 설계 크기를 넘어 커지지 않게), 최소 2배·최대 6배. 가로·세로는 항상 같은 비율로 키움.
    maxFor(base) { return Math.min(6, Math.max(2, 1.2 / base)); },
    setFit(box, root, base, W, H, wd, hgt) { Object.assign(this, { mode: "fit", U: 1, box, root, base, W, H, wd, hgt, max: this.maxFor(base) }); },
    setPin(apply, base, W, H, box) { Object.assign(this, { mode: "pin", U: 1, apply, base, W, H, box, max: this.maxFor(base) }); },
    to(U, fx, fy) {
      if (!this.mode) return;
      U = Math.max(1, Math.min(this.max || 4, U)); if (U < 1.08) U = 1; /* 거의 1배면 1배로 붙임 */ const box = this.box, fe = window.frameElement, old = this.base * this.U, now = this.base * U;
      const leftOld = this.mode === "fit" ? (parseFloat(this.root.style.left) || 0) : 0;
      if (this.mode === "pin") fy -= box.getBoundingClientRect().top; // B 영역(A 아래)을 기준으로
      const cx = (box.scrollLeft + fx - leftOld) / old, cy = (box.scrollTop + fy) / old; // 두 손가락 가운데 점의 그림 안 위치
      if (this.mode === "fit") {
        const root = this.root, big = U > 1.001;
        if (fe) { fe.style.width = (big ? this.W : this.wd) + "px"; fe.style.height = (big ? this.H : this.hgt) + "px"; }
        box.style.width = (big ? this.W : this.wd) + "px"; box.style.height = (big ? this.H : this.hgt) + "px"; box.style.overflow = big ? "auto" : "hidden";
        root.style.transform = `scale(${now})`; root.style.left = big ? Math.max(0, (this.W - 1080 * now) / 2) + "px" : "0px";
      } else { this.apply(now); box.style.overflowX = U > 1.001 ? "auto" : "hidden"; }
      this.U = U;
      if (U > 1.001) { const leftNew = this.mode === "fit" ? (parseFloat(this.root.style.left) || 0) : 0; box.scrollLeft = cx * now + leftNew - fx; box.scrollTop = cy * now - fy; } else { box.scrollLeft = 0; box.scrollTop = 0; }
    },
  };
  if (window.ALBUM_BOX) {
    let g = null; const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    document.addEventListener("touchstart", (e) => { g = e.touches.length === 2 ? { d: dist(e.touches) || 1, U0: UZ.U } : null; }, { passive: true });
    document.addEventListener("touchmove", (e) => { if (g && e.touches.length === 2) { e.preventDefault(); UZ.to(g.U0 * dist(e.touches) / g.d, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2); } }, { passive: false });
    document.addEventListener("touchend", (e) => { if (e.touches.length < 2) g = null; }, { passive: true });
  }
  /* 돋보기(확대) 모드: 기기 화면 폭(W)을 최대 폭으로 삼아 그 안에 한 장을 가득 채워 보여 주되, 글자는 키워서 보여 줘요.
     (돋보기 버튼은 없앴고 세로 팝업은 항상 이 방식이에요) 한 장(1080px 설계)의 바깥 여백·칸 안쪽 여백을 줄이고(.alz), 표 글자가 잘리지 않는 범위에서 가장 좁은 설계 폭(최대 1080/1.8)으로 다시 배치한 뒤
     그 폭을 화면 폭 W 에 맞춰 늘려 그려요 → 좌우로 밀 필요 없이 화면 폭을 꽉 채우고 글자도 커져요. 위·아래 스크롤은 이 화면 안에서, 제목~첫 표 필드명 줄은 위에 고정. */
  async function pinShow(box, root, W, H) {
    // A영역(제목 배너 + 요약 카드): 확대하지 않고 위에 고정 / B영역(표·그래프·꼬리말): 글자를 키워 폭을 채우고 위·아래 스크롤·두 손가락 확대
    const rootA = root.cloneNode(true);
    const hd = root.querySelector(".alp-head"), bd = root.querySelector(".alp-body"), ft = root.querySelector(".alp-foot");
    const kp = bd && bd.querySelector(".alp-kpis");
    root.classList.add("alz", "alb"); hd.style.display = "none"; if (kp) kp.style.display = "none"; // B: 제목부·요약 카드는 A 에서 보여 줌
    const tick = () => new Promise((r) => setTimeout(r, 60));
    // ----- A 영역: 설계 폭(1080)을 화면 폭에 맞춘 크기(확대 없음), 위에 고정 -----
    const wrap = h("div", { id: "awrap" }), aEl = h("div", { id: "aA" });
    view.textContent = ""; view.append(wrap); wrap.append(aEl, box); aEl.append(rootA);
    rootA.classList.add("ala"); rootA.style.width = "1080px"; rootA.style.height = "4000px";
    const bdA = rootA.querySelector(".alp-body"), kpA = bdA && bdA.querySelector(".alp-kpis"), hdA = rootA.querySelector(".alp-head");
    let hA = 0;
    if (bdA) { let past = false; [...bdA.children].forEach((c) => { if (past) c.style.display = "none"; if (c === kpA) past = true; }); } // 요약 카드까지만 보이게
    rootA.querySelector(".alp-foot").style.display = "none";
    if (!kpA && bdA) bdA.style.display = "none";
    void rootA.offsetHeight; hA = Math.ceil((kpA ? kpA.getBoundingClientRect().bottom : hdA.getBoundingClientRect().bottom) - rootA.getBoundingClientRect().top) + 8;
    const kA = Math.max(0.1, W / 1080), hAs = Math.floor(hA * kA);
    rootA.style.height = hA + "px"; rootA.style.transform = `scale(${kA})`; aEl.style.width = W + "px"; aEl.style.height = hAs + "px";
    const Hb = Math.max(140, (H > 0 ? H : 99999) - hAs); // B 영역에 남은 높이
    // ----- B 영역 -----
    root.style.width = "1080px"; root.style.height = "4000px"; void root.offsetHeight; try { await document.fonts.ready; } catch {} await tick(); // 이 한 장에 쓰는 글꼴이 로드되기를 기다린 뒤 글자 폭을 재요
    let Wd = 1080, need = 0, fixPx = 0;
    // 실제로 보여 줄 구조(위 고정 복제본 + 본문)를 만든 상태에서 잘림을 재야 정확해요
    const build = (w) => {
      Wd = w; root.style.transform = "none"; root.style.width = Wd + "px"; root.style.height = "4000px";
      need = Math.max(300, bd.scrollHeight + ft.offsetHeight + 56); root.style.height = need + "px";
      const top0 = root.getBoundingClientRect().top, th = root.querySelector("thead"), k0 = Math.max(0.1, W / Wd);
      fixPx = th ? th.getBoundingClientRect().bottom - top0 + 4 : 0; // 표 필드명 줄까지는 B 안에서도 위에 고정
      if (fixPx > need * 0.5 || fixPx * k0 > Hb * 0.5) fixPx = 0; // 고정 영역이 B 의 절반을 넘으면(그래프가 있는 월별 요약 등) 고정하지 않음
      // 필드명 줄 고정: 스크롤 영역(#abox) 밖에 따로 둔 고정 줄(#apin)이라 드래그해도 행이 겹치거나 밀리지 않아요(sticky 를 쓰지 않음)
      const old = wrap.querySelector("#apin"); if (old) old.remove();
      const apin = h("div", { id: "apin" }), ain = h("div", { id: "ain" }), clone = root.cloneNode(true);
      box.textContent = ""; box.classList.add("zpin"); wrap.insertBefore(apin, box); box.append(ain); ain.append(root); apin.append(clone);
      box.onscroll = () => { clone.style.left = -box.scrollLeft + "px"; }; // 확대해서 좌우로 밀 때 필드명 줄도 같이 이동
      const apply = (kk) => {
        const sw = Math.floor(Wd * kk), sh = Math.floor(need * kk), fp0 = Math.floor(fixPx * kk), fp = fp0 > Hb * 0.5 ? 0 : fp0; // 두 손가락 확대로 고정 영역이 B 의 절반을 넘으면 고정을 풀어 내용이 보이게
        root.style.transform = clone.style.transform = `scale(${kk})`;
        apin.style.width = W + "px"; apin.style.height = fp + "px"; ain.style.width = sw + "px"; ain.style.height = sh + "px"; ain.style.marginTop = -fp + "px";
        box.style.width = W + "px"; box.style.height = Math.max(40, Math.min(Hb - fp, sh - fp)) + "px"; apin.style.width = (box.clientWidth || W) + "px"; clone.style.left = -box.scrollLeft + "px";
      };
      apply(k0);
      const sb = box.offsetWidth - box.clientWidth; // 세로 스크롤바가 생기면 그 폭만큼만 줄여 다시(폭을 넘지 않게)
      const kf = sb > 0 ? Math.max(0.1, (W - sb) / Wd) : k0; if (sb > 0) apply(kf);
      UZ.setPin(apply, kf, W, Hb, box);
    };
    const clipped = () => root.scrollWidth > root.clientWidth + 1 || [...root.querySelectorAll("td,th")].some((c) => c.scrollWidth > c.clientWidth + 2);
    // 시작 배율: 좁은 기기는 최대 1.8배(설계 폭 600px)까지, 넓은 기기(Z 폴드 메인·8인치 태블릿 세로 등)는 글자가 화면에서 설계 글자의 0.72배(약 21px)를 넘지 않게 낮춰요
    const z0 = Math.max(1, Math.floor(Math.min(1.8, 1080 / Math.max(600, W / 0.72)) * 10) / 10);
    // 글자가 커져도 한 줄로 보이게: 칸 글자는 줄바꿈 없음(.alz nowrap, 긴 비고(.wr)만 예외)이라 한 줄에 안 들어가면 잘림으로 잡혀 배율을 낮춤. 설계 폭(1.0배)에서도 안 맞으면 0.7배까지 더 낮춰요
    for (let z = z0; z >= 0.7; z = Math.round((z - 0.1) * 10) / 10) { build(Math.round(1080 / z)); await tick(); if (!clipped()) break; }
    return { width: W, height: Math.ceil(wrap.getBoundingClientRect().height), zoom: Math.round((1080 / Wd) * 100) / 100, hA: hAs };
  }
  window.AlbumBox = {
    // 가로 홈 왼쪽 접힘·펼침 목록: 기록앨범에서 고를 수 있는 전체 목록을 분류별로. [{g, items:[[kind,라벨]], subs:[{name, unit, items}]}]
    async tree() {
      await window.__albumData;
      const L = (k) => { const p = boxPick(k); return p ? [k, p.label] : null; };
      useYear("meet");
      const ms = meetings().slice().reverse().map((mt) => [`meet@${mt.date}@${mt.type}`, `${wkDay(mt.date)} ${mt.type} · ${new Set(mt.records.map((r) => r.memberId)).size}명`]);
      const qs = [1, 2, 3, 4].map((q) => L(`q@${q}`)).filter(Boolean); // 분기에버 소분류: 1분기~(진행중인) 이번 분기
      useYear("annual");
      const months = [...new Set(ledgerAll().map((l) => mn(l.date)))].sort((a, b) => b - a).map((m) => [`lm@${m}`, `${m}월 상세`]);
      return [
        { g: "기록현황", items: [L("meet"), L("rank")].filter(Boolean), subs: [ms.length ? { name: "모임기록 (일자별)", mid: `모임기록-${ms.length}회`, unit: "회", items: ms } : null, qs.length ? { name: "분기에버", unit: "개", items: qs } : null].filter(Boolean) },
        { g: "장부현황", items: [L("annual"), L("summary")].filter(Boolean), subs: months.length ? [{ name: "월별 상세", mid: "월별상세", unit: "개월", items: months }] : [] },
        { g: "회비현황", items: [L("fee")].filter(Boolean), subs: [] },
        { g: "락카현황", items: [L("locker")].filter(Boolean), subs: [] },
        { g: "회원현황", items: [L("member"), L("contact")].filter(Boolean), subs: [] },
      ].filter((x) => x.items.length || x.subs.length);
    },
    // [[분류, [[kind, 라벨], …]], …] — 표시할 수 있는 항목만
    async groups() { await window.__albumData; return BOX_GROUPS.map(([g, ks]) => [g, ks.map((k) => { const p = boxPick(k); return p ? [k, p.label] : null; }).filter(Boolean)]).filter(([, l]) => l.length); },
    // W·H: 쓸 수 있는 폭·높이(px). 1080×1920 한 장을 폭과 높이에 모두 맞춰 스크롤 없이 한 화면에 보이게 줄여서 그려요. 반환: {width, height}
    async show(kind, W, H, pin) {
      await window.__albumData; try { await document.fonts.ready; } catch {} // 글꼴이 다 로드된 뒤 글자 폭을 재야 잘림 판정이 맞아요
      UZ.mode = null; UZ.U = 1; const p = boxPick(kind); view.textContent = "";
      if (!p) { view.append(h("p", { class: "abmsg" }, "표시할 기록이 없어요.")); return { width: W, height: 80 }; }
      const pg = p.make(), root = pg.root || pg, box = h("div", { id: "abox" });
      view.append(box); box.append(root);
      if (pin) return await pinShow(box, root, W, H);
      fit(root);
      // 내용 아래 빈 공간은 잘라서(꼬리말은 바로 아래에 붙임) 같은 화면에서 더 크게 보이게 해요
      const hd = root.querySelector(".alp-head"), bd = root.querySelector(".alp-body"), ft = root.querySelector(".alp-foot");
      const need = Math.min(1920, Math.max(900, hd.offsetHeight + bd.scrollHeight + ft.offsetHeight + 56));
      root.style.height = need + "px";
      const k = Math.max(0.1, Math.min(W / 1080, H > 0 ? H / need : 1));
      root.style.transform = `scale(${k})`;
      const wd = Math.floor(1080 * k), hgt = Math.floor(need * k); box.style.width = wd + "px"; box.style.height = hgt + "px";
      UZ.setFit(box, root, k, W, H, wd, hgt);
      return { width: wd, height: hgt };
    },
  };
  window.ClubAlbum = { render: draw };
  TABS.album = { render: draw };
  TITLES.album = "기록앨범";
})();
