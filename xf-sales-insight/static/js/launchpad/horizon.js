/* 启动台的经营摘要、推荐轮换和沉浸控制。 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const S = LP.stage, esc = XF.esc;
  const welcome = document.querySelector(".welcome");
  const nav = document.querySelector(".nav-right");
  nav.insertBefore($("prefs-toggle"), $("nav-agent"));
  const svg = path => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  const chartPaths = {
    good: "M3 17l6-6 4 4 8-9m-6 0h6v6",
    risk: "M3 6l6 6 4-4 8 9m-6 0h6v-6",
    chance: "M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8a9 9 0 0 0-8-8Z"
  };

  function greet() {
    const d = new Date(), h = d.getHours();
    $("lp-hello").textContent = h < 5 ? "夜深了" : h < 9 ? "早上好" : h < 12 ? "上午好" : h < 14 ? "中午好" : h < 18 ? "下午好" : "晚上好";
    $("local-time").textContent = d.toLocaleTimeString("zh-CN", {hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
    $("lp-date").textContent = (d.getMonth()+1) + "月" + d.getDate() + "日　星期" + "日一二三四五六"[d.getDay()];
  }
  greet(); setInterval(greet, 10000);

  // 同时展现累计口径和最近一个会计期；直接带条件打开图表。
  function figure(label, value, change, basis, key) {
    const unit = Math.abs(value) >= 1e8 ? "亿" : Math.abs(value) >= 1e4 ? "万" : "元";
    const amount = (value / (unit === "亿" ? 1e8 : unit === "万" ? 1e4 : 1)).toFixed(2);
    const rate = change == null ? "" : '<span class="delta '+(change < 0 ? 'down':'up')+'">'+
      svg(change < 0 ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6") + XF.fmt.pct(Math.abs(change)) + '</span>';
    return '<button data-period="'+key+'" title="展开'+esc(label)+'的产品分析"><span class="m-label">'+esc(label)+'</span>'+
      '<span class="m-value">'+amount+'<small>'+unit+'</small></span><span class="m-rate">'+(rate ? basis+rate : "暂无可比基数")+'</span></button>';
  }
  S.on("summary", sm => {
    const p = sm.latest_period;
    if (!p) return;
    $("figures").innerHTML = figure("年累计报告金额",sm.ytd,sm.ytd_yoy,"同比","ytd") +
      figure(+p.slice(-2)+" 月报告金额",sm.month,sm.month_mom,"环比","month");
    const stamp = $("nav-source");
    const source = document.createElement("span");
    source.className = "measure-source";
    source.textContent = (sm.source==="csv" ? "数据截至 " : "演示数据 · ") + p.slice(0,4) + "." + p.slice(4);
    $("figures").prepend(source);
    if (stamp) stamp.textContent = '演示数据 · ' + p.slice(0,4) + '.' + p.slice(4);
    if (sm.source === "csv") {
      const label = $("nav-updated"); label.classList.add("imported"); label.textContent = "数据截至 " + sm.latest_label;
    }
  });
  $("figures").addEventListener("click", e => {
    const button = e.target.closest("[data-period]"); if (!button) return;
    const ytd = button.dataset.period === "ytd", p = LP.summary.latest_period;
    const title = ytd ? "今年累计报告金额同比如何？" : +p.slice(-2) + " 月报告金额环比如何？";
    const subject = {id:button.dataset.period,type:"sales",group:"product_name",title,from:"经营摘要",
      compare:ytd ? "yoy" : "mom",filters:{period_from:ytd ? p.slice(0,4)+"01" : p, period_to:p}};
    XF.track({kind:"click", item:subject.id, dim:subject.group, text:title});
    XF.drill.open(subject, {question:title});
  });

  let questions = [], start = 0;
  function showQuestions() {
    const list = $("lp-asks");
    $("shuffle").disabled = questions.length < 4;
    if (!questions.length && location.protocol === "file:") {
      list.innerHTML = '<a style="color:var(--gold)" href="http://127.0.0.1:8765/">打开本机驾驶舱 ↗</a><span>查询数据需要先运行项目中的 run.sh。</span>';
      return;
    }
    if (!questions.length) {
      list.innerHTML = '<button id="retry-home">暂时没有可用问题，点击重新读取</button>';
      $("retry-home").onclick = LP.ideas.reload;
      return;
    }
    const top = [];
    list.innerHTML = Array.from({length: Math.min(3,questions.length)}, (_, rank) => {
      const ix = (start + rank) % questions.length, q = questions[ix];
      top.push(q);
      const kind = q.rule?.includes("share") ? "chance" : q.type;
      return '<button class="suggestion" data-ix="'+ix+'" title="'+esc(q.why)+'"><i class="'+esc(kind)+'">'+
        svg(chartPaths[kind] || chartPaths.chance)+'</i><span>'+esc(q.text)+'</span>'+svg("M6 18 18 6M7 6h11v11")+'</button>';
    }).join("");
    LP.ideas.exposeAsks(top,"greet");
  }
  S.on("asks", items => { questions = items || []; start = 0; showQuestions(); });
  $("shuffle").onclick = () => { start = (start + 3) % questions.length; showQuestions(); };
  $("lp-asks").onclick = e => {
    const b = e.target.closest("[data-ix]"); if (b) LP.ideas.openAsk(+b.dataset.ix, "greet");
  };
  $("askbar").onsubmit = async e => {
    e.preventDefault();
    const text = $("topic").value.trim(), button = e.target.querySelector("button");
    if (!text || button.disabled) { $("topic").focus(); return; }
    const note = $("query-note"); note.textContent = ""; button.disabled = true;
    try {
      const r = await XF.post("analysis/follow", {text});
      if (r.subject) {
        XF.track({kind:"ask",dim:r.subject.group,item:r.subject.id,text});
        XF.drill.open(r.subject,{question:r.question});
      } else LP.toast(r.message);
      $("topic").value = "";
    } catch (err) { note.textContent = err.message; }
    finally { button.disabled = false; }
  };

  const pop = $("prefs"), toggle = $("prefs-toggle");
  async function prefs(show, angle) {
    toggle.setAttribute("aria-expanded", String(show)); pop.hidden = !show;
    if (!show) return;
    const hint = $("pref-state");
    try {
      const pref = angle == null ? await XF.api("analysis/preference", {uid:XF.uid()}) : await XF.post("analysis/preference",{angle});
      pop.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.angle === (pref.source === "explicit" ? pref.angle : ""))));
      hint.textContent = pref.source === "explicit" ? "已保存，下次分析生效。" : (pref.angle ? "根据历史反馈，当前优先展示"+(pref.angle === "growth" ? "增长" : "风险")+"。" : "将根据问题和你的选择调整顺序。");
    } catch (err) { hint.textContent = err.message; }
  }
  toggle.onclick = () => prefs(pop.hidden);
  pop.onclick = e => { if (e.target.dataset.angle !== undefined) prefs(true, e.target.dataset.angle); };
  document.addEventListener("click", e => { if (!pop.hidden && !toggle.contains(e.target) && !pop.contains(e.target)) prefs(false); });

  // 隐去业务信息时暂停推送，不改变用户的场景或点子节奏。
  function zen(on) {
    if (on && $("lp-rail").classList.contains("open")) document.querySelector(".rail-close").click();
    document.body.classList.toggle("zen", on);
    S.reframe();
    for (const el of [welcome, nav.parentElement, $("lp-rail-tab")]) el.inert = on;
    $("zen").setAttribute("aria-pressed", String(on));
    $("zen").title = on ? "退出沉浸模式（Esc）" : "沉浸模式";
    $("zen").setAttribute("aria-label", $("zen").title);
  }
  $("zen").onclick = () => zen(!document.body.classList.contains("zen"));
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!pop.hidden) { prefs(false); toggle.focus(); }
    if (document.body.classList.contains("zen") && $("hud-pop").hidden) zen(false);
  });

  // 程序合成连续湖浪，用户主动开启，不下载音频。
  let sound;
  $("ambience").onclick = async () => {
    try {
      if (!sound) {
        const ac = new AudioContext(), buffer = ac.createBuffer(2,6*ac.sampleRate,ac.sampleRate);
        for (let ch=0;ch<2;ch++) {
          const samples = buffer.getChannelData(ch);
          let amp=0;
          for (let i=0;i<samples.length;i++) { amp=.986*amp+.014*(Math.random()*2-1); samples[i]=amp; }
        }
        const src=ac.createBufferSource(), wash=ac.createBiquadFilter(), gain=ac.createGain();
        src.buffer=buffer; src.loop=true; wash.frequency.value=980; gain.gain.value=.0001;
        const lfo=ac.createOscillator(), depth=ac.createGain();
        lfo.frequency.value=.115; depth.gain.value=310;
        lfo.connect(depth).connect(wash.frequency); lfo.start();
        src.connect(wash).connect(gain).connect(ac.destination); src.start();
        sound={ac,gain};
      }
      const on = $("ambience").getAttribute("aria-pressed") !== "true";
      const {ac,gain} = sound;
      if (on) await ac.resume();
      gain.gain.setTargetAtTime(on ? .54 : .0001, ac.currentTime, .16);
      $("ambience").setAttribute("aria-pressed", String(on));
      if (!on) setTimeout(() => { if ($("ambience").getAttribute("aria-pressed") === "false") ac.suspend(); }, 1100);
    } catch { LP.toast("当前设备不支持环境音"); }
  };
})();
