/* 연말결산 이벤트: 1) 팀 수·팀원 수 → 2) 팀별 회원 선택 → 3) 대진표·점수 입력(개인전/팀전)
   - 회원명·1년 누적에버는 클럽 서버 자료(조회 전용)에서 가져와요.
   - 입력한 팀·점수는 이 기기에만 저장해요(localStorage). 클럽 게임기록에는 섞이지 않아요.
   - 순위: 에버 편차(점수 − 누적에버) 가 큰 순서. 팀은 팀원 에버합 기준. */
(function () {
  const root = document.getElementById("ye");
  const KEY = "yearendEvent";
  const MIN = 2, MAX = 6, GAMES = [0, 1, 2, 3];
  const blank = () => ({ step: 1, teams: 4, size: 3, picks: [], scores: {}, mode: "solo", orderSolo: [] });
  let E = blank();
  try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v && v.picks) E = Object.assign(blank(), v); } catch {}
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(E)); } catch {} };
  let members = [], byId = new Map(), everYear = 0;

  const narrow = () => window.innerWidth < 700 || window.innerHeight > window.innerWidth * 1.15;
  const f1 = (v) => (v == null ? "-" : v.toFixed(1));
  const signed = (v, d = 1) => (v == null ? "-" : (v >= 0 ? "+" : "") + v.toFixed(d));
  const cls = (v) => (v == null ? "" : v >= 0 ? "up" : "dn");
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  function loadMembers() {
    const thisYear = new Date().getFullYear();
    // 1년 누적에버: 기록이 있는 가장 최근 해(새해 초에는 지난해)의 전 게임 평균, 기록이 없으면 기준에버
    everYear = S.games.reduce((y, g) => { const gy = +String(g.gameDate).slice(0, 4); return gy <= thisYear && gy > y ? gy : y; }, 0) || thisYear;
    const acc = new Map();
    S.games.filter((g) => +String(g.gameDate).slice(0, 4) === everYear).forEach((g) => { [g.s1, g.s2, g.s3, g.s4].forEach((v) => { if (v > 0) { if (!acc.has(g.memberId)) acc.set(g.memberId, []); acc.get(g.memberId).push(v); } }); });
    members = Svc.getMembers().filter((m) => !Svc.isWithdrawn(m)).map((m) => { const l = acc.get(m.memberId); return { id: m.memberId, name: m.name, ever: l && l.length ? Math.round(sum(l) / l.length * 10) / 10 : m.currentBaseAverage > 0 ? m.currentBaseAverage : 0 }; })
      .sort((a, b) => b.ever - a.ever || a.name.localeCompare(b.name, "ko"));
    byId = new Map(members.map((m) => [m.id, m]));
  }
  const label = (m) => `${m.name}(${m.ever.toFixed(1)})`;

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
    return { id, team, m, sc, total, avg: got.length ? total / got.length : null, dev: got.length ? total - m.ever * got.length : null };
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
      const game = GAMES.map((g) => { const got = ps.filter((p) => p.sc[g] != null); if (!got.length) return { total: null, avg: null, dev: null }; const t = sum(got.map((p) => p.sc[g])); return { total: t, avg: t / got.length, dev: t - sum(got.map((p) => p.m.ever)), n: got.length }; });
      const got = game.filter((x) => x.total != null);
      const total = got.length ? sum(got.map((x) => x.total)) : null, count = sum(got.map((x) => x.n));
      return { k, ps, game, base: sum(ps.map((p) => p.m.ever)), total, avg: got.length ? total / count : null, dev: got.length ? sum(got.map((x) => x.dev)) : null };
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
  const go = (step) => { E.step = step; persist(); draw(); };
  const range = (unit) => Array.from({ length: MAX - MIN + 1 }, (_, i) => [MIN + i, `${MIN + i}${unit}`]);

  function frame(body, foot) {
    const names = narrow() ? ["1 팀", "2 회원", "3 점수 입력"] : ["1 팀 구성", "2 회원 선택", "3 대진표·점수 입력"];
    const st = h("div", { class: "ye-st" }, names.map((t, i) => h("span", { class: E.step === i + 1 ? "on" : "" }, t)));
    if (E.step === 3) { const m = sel([["solo", "개인전"], ["team", "팀전"]], E.mode, (v) => { E.mode = v; sortSolo(); persist(); draw(); }, "경기 방식"); m.className = "mode"; st.append(m); }
    const bd = h("div", { class: "ye-bd" }, body);
    const wrap = h("div", { class: "ye" + (narrow() ? " narrow" : "") },
      h("div", { class: "ye-tb" }, h("b", {}, "연말결산 이벤트"), h("span", {}, `${everYear}년 누적에버`), h("button", { type: "button", class: "x", onclick: () => location.assign("/") }, "닫기")),
      st, bd, h("div", { class: "ye-ft" }, foot));
    root.textContent = ""; root.append(wrap);
    return bd;
  }

  function step1() {
    const need = E.teams * E.size, short = need > members.length;
    frame([
      h("div", { class: "ye-pick" },
        h("label", {}, "팀 수", sel(range("팀"), E.teams, (v) => { E.teams = +v; E.orderSolo = []; persist(); draw(); }, "팀 수")),
        h("label", {}, "팀원 수", sel(range("명"), E.size, (v) => { E.size = +v; E.orderSolo = []; persist(); draw(); }, "팀원 수"))),
      h("div", { class: "ye-sum" }, `${E.teams}팀 × ${E.size}명 = ${need}명`, h("small", {}, short ? `활동 회원은 ${members.length}명이에요. 일부 팀은 팀원 수를 다 채우지 않고 진행할 수 있어요.` : `활동 회원 ${members.length}명`)),
    ], [
      chosen().length ? btn("새로 시작", () => { if (!confirm("선택한 회원과 입력한 점수를 모두 지울까요?")) return; const k = E; E = blank(); E.teams = k.teams; E.size = k.size; persist(); draw(); }) : null,
      h("span", { class: "g" }, btn("다음: 회원 선택", () => { fitPicks(); go(2); }, "p")),
    ].filter(Boolean));
  }

  function step2() {
    fitPicks();
    const used = new Set(chosen());
    const cards = E.picks.map((ids, k) => {
      const base = sum(ids.filter(Boolean).map((id) => byId.get(id).ever));
      return h("div", { class: "ye-card" }, h("div", { class: "ye-ch" }, h("span", {}, `${k + 1}팀`), h("small", {}, ids.some(Boolean) ? `${ids.filter(Boolean).length}명 · 에버합 ${base.toFixed(1)}` : "")),
        ids.map((id, i) => sel([[0, "회원 선택"], ...members.filter((m) => m.id === id || !used.has(m.id)).map((m) => [m.id, label(m)])], id, (v) => { E.picks[k][i] = +v; E.orderSolo = []; persist(); draw(); }, `${k + 1}팀 ${i + 1}번 회원`)));
    });
    const cols = narrow() ? 1 : Math.min(E.teams, window.innerWidth >= 1100 ? E.teams : Math.min(4, E.teams));
    frame(h("div", { class: "ye-grid", style: `--cols:${cols}` }, cards), [
      btn("이전", () => go(1)),
      h("span", { class: "info" }, ready() ? `선택 ${chosen().length} / ${E.teams * E.size}` : "팀마다 1명 이상 골라 주세요"),
      h("span", { class: "g" }, btn(narrow() ? "대진표" : "대진표 만들기", () => { sortSolo(); go(3); }, "p", !ready())),
    ]);
  }

  function step3() {
    const nr = narrow();
    const live = []; // 점수를 바꿀 때 계산 칸만 다시 채움(입력 칸은 그대로 → 커서 유지)
    const update = () => { const data = E.mode === "solo" ? new Map(solo().map((p) => [p.id, p])) : teams(); live.forEach((fn) => fn(data)); };
    const inputs = [];
    const input = (id, g) => {
      const e = h("input", { inputmode: "numeric", maxlength: "3", "aria-label": `${byId.get(id).name} ${g + 1}게임`, value: (E.scores[id] || [])[g] || "" });
      e.oninput = () => {
        let v = e.value.replace(/\D/g, "").slice(0, 3);
        if (v.length === 3 && +v > 300) { toast("점수는 1~300점까지만 입력할 수 있어요."); v = v.slice(0, 2); }
        e.value = v; (E.scores[id] = E.scores[id] || ["", "", "", ""])[g] = v; persist(); update();
        if (v.length === 3) { const n = inputs[inputs.indexOf(e) + 1]; if (n) n.focus(); }
      };
      e.onfocus = () => { try { e.select(); } catch {} };
      e.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); const n = inputs[inputs.indexOf(e) + 1]; if (n) n.focus(); else e.blur(); } };
      e.setAttribute("enterkeyhint", "next");
      inputs.push(e); return h("td", {}, e);
    };
    const cell = (fn, extra = "") => { const td = h("td", {}); live.push((d) => { const [t, c] = fn(d); td.textContent = t; td.className = [extra, c].filter(Boolean).join(" "); }); return td; };
    const nameCell = (m) => h("td", { class: "nm" }, nr ? [m.name, h("small", {}, `(${m.ever.toFixed(1)})`)] : label(m));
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
          cell((d) => [signed(get(d).dev, nr ? 0 : 1), cls(get(d).dev)]));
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
        const cols = [["회원명", nr || tight ? "22%" : "28%"], ...games, ["Total", nr || tight ? "13%" : "12%"], ["Avg", nr || tight ? "13%" : "12%"]];
        const rows = t.ps.map((p, i) => h("tr", {}, tight ? h("td", { class: "nm" }, p.m.name, h("small", {}, `(${p.m.ever.toFixed(1)})`)) : nameCell(p.m), GAMES.map((g) => input(p.id, g)),
          cell((d) => [d[k].ps[i].total == null ? "-" : String(d[k].ps[i].total), ""]), cell((d) => [f1(d[k].ps[i].avg), ""])));
        const ta = h("tr", { class: "ta" }, h("td", { class: "nm" }, "T_Avg"), GAMES.map((g) => cell((d) => [d[k].game[g].avg == null ? "-" : d[k].game[g].avg.toFixed(nr || tight ? 0 : 1), ""])),
          cell((d) => [d[k].total == null ? "-" : String(d[k].total), ""]), cell((d) => [f1(d[k].avg), ""]));
        const dv = h("tr", { class: "dv" }, h("td", { class: "nm" }, tight ? "편차" : "에버 편차"), GAMES.map((g) => cell((d) => [signed(d[k].game[g].dev, nr || tight ? 0 : 1), cls(d[k].game[g].dev)])),
          cell((d) => [signed(d[k].dev, nr || tight ? 0 : 1), cls(d[k].dev)]), h("td", {}));
        const rk = h("tr", { class: "rk" }, h("td", { class: "nm" }, "Ranking"), GAMES.map((g) => cell((d) => [d[k].gameRank[g] == null ? "-" : d[k].gameRank[g] + "위", ""])),
          cell((d) => [d[k].rank == null ? "-" : d[k].rank + "위", ""]), h("td", {}));
        return h("div", { class: "ye-card" }, h("div", { class: "ye-ch" }, h("span", {}, `${k + 1}팀`, h("small", {}, `에버합 ${t.base.toFixed(1)}`)), lr),
          h("table", {}, head(cols), h("tbody", {}, rows, ta, dv, rk)));
      });
      body = h("div", { class: "ye-grid" + (tight ? " tight" : ""), style: `--cols:${nr ? 1 : 3}` }, cards); // 가로: 1~3팀 첫 행, 4~6팀 둘째 행
    }
    frame(body, [
      btn(nr ? "이전" : "이전: 회원 변경", () => go(2)),
      h("span", { class: "g" }, btn(nr ? "이미지 저장" : "결과 이미지 저장", saveImage), btn("저장", () => { sortSolo(); persist(); draw(); toast("이 기기에 저장했어요."); }, "p")),
    ]);
    update();
  }

  /* ---------- 결과 이미지(PNG) ---------- */
  function tables() {
    if (E.mode === "solo") {
      const l = solo().sort((a, b) => (a.rank || 999) - (b.rank || 999) || (b.total || 0) - (a.total || 0));
      return [{ title: "개인전 순위", cols: [["순위", 70], ["회원명", 200], ["팀", 70], ["1G", 80], ["2G", 80], ["3G", 80], ["4G", 80], ["Total", 90], ["Avg", 90], ["에버 편차", 110]],
        rows: l.map((p) => ({ fill: p.rank <= 3 ? ["#fbf0cf", "#eef1f5", "#f7ebe0"][p.rank - 1] : null, v: [p.rank == null ? "-" : p.rank, label(p.m), `${p.team + 1}팀`, ...p.sc.map((v) => v ?? "-"), p.total ?? "-", f1(p.avg), signed(p.dev)] })) }];
    }
    return teams().map((t) => ({ title: `${t.k + 1}팀   에버합 ${t.base.toFixed(1)}   Last Rank : ${t.rank == null ? "-" : t.rank + "위"}`,
      cols: [["회원명", 320], ["1G", 100], ["2G", 100], ["3G", 100], ["4G", 100], ["Total", 120], ["Avg", 110]],
      rows: [...t.ps.map((p) => ({ v: [label(p.m), ...p.sc.map((v) => v ?? "-"), p.total ?? "-", f1(p.avg)] })),
        { fill: "#f3f7fd", v: ["T_Avg", ...t.game.map((g) => f1(g.avg)), t.total ?? "-", f1(t.avg)] },
        { v: ["에버 편차", ...t.game.map((g) => signed(g.dev)), signed(t.dev), ""] },
        { fill: "#fff7df", v: ["Ranking", ...t.gameRank.map((r) => (r == null ? "-" : r + "위")), t.rank == null ? "-" : t.rank + "위", ""] }] }));
  }
  function saveImage() {
    const tb = tables(), W = 1090, RH = 46, PAD = 20;
    const H = 90 + tb.reduce((a, t) => a + 40 + RH * (t.rows.length + 1) + 24, 0) + 10;
    const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); x.fillStyle = "#1c2c4a"; x.fillRect(0, 0, W, 70);
    x.textBaseline = "middle"; x.fillStyle = "#fff"; x.font = "bold 30px sans-serif"; x.fillText(`연말결산 이벤트 · ${everYear}년`, PAD, 36);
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
    c.toBlob((blob) => { if (!blob) return toast("이미지를 만들지 못했어요."); const a = h("a", { href: URL.createObjectURL(blob), download: `연말결산_${E.mode === "solo" ? "개인전" : "팀전"}_${todayStr()}.png` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast("결과 이미지를 저장했어요."); }, "image/png");
  }

  function draw() {
    const sc = root.querySelector(".ye-bd"), keep = sc ? [E.step, sc.scrollTop] : null;
    if (E.step > 1) fitPicks();
    if (E.step === 3 && !ready()) E.step = 2;
    (E.step === 3 ? step3 : E.step === 2 ? step2 : step1)();
    if (keep && keep[0] === E.step) root.querySelector(".ye-bd").scrollTop = keep[1];
  }

  let shape = "";
  const shapeNow = () => `${narrow()}|${window.innerWidth >= 1100}|${window.innerWidth >= 1400}`;
  window.addEventListener("resize", () => { if (!members.length || shapeNow() === shape) return; shape = shapeNow(); draw(); });

  // 로그인 직후 서버 시각 차이 등으로 한 번 실패하면 잠시 뒤 다시 불러와요
  const retry = (p) => p.catch((e) => new Promise((r) => setTimeout(r, 2500)).then(() => { if (typeof albumBoxBoot !== "function") throw e; return albumBoxBoot(); }));
  retry(window.__albumData).then(() => {
    loadMembers(); shape = shapeNow();
    if (E.step > 1) fitPicks();
    draw();
  }).catch(() => {
    root.textContent = "";
    root.append(h("div", { class: "ye-msg" }, h("p", {}, "클럽 자료를 불러오지 못했어요. 홈에서 로그인한 뒤 다시 열어 주세요."), h("p", {}, h("a", { href: "/" }, "홈으로"))));
  });
})();
