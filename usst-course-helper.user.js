// ==UserScript==
// @name         上理选课辅助
// @namespace    usst-course-plan-local
// @version      1.0.0
// @description  根据教学班号和教师匹配可见选课按钮，由用户启动
// @match        https://jwgl.usst.edu.cn/jwglxt/xsxk/zzxkyzb_cxZzxkYzbIndex.html*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";
  if (!document.body || document.getElementById("usst-course-plan-helper")) return;

  /* 教师和班号来自选课截图 | Teachers and class IDs come from the supplied screenshots */
  const plan = [
    { name: "数字电子技术", code: "12002070", options: [{ id: "12002070-03", teacher: "陈国平" }] },
    { name: "信号与系统", code: "12000731", options: [
      { id: "12000731-02", teacher: "朱俊杰" },
      { id: "12000731-01", teacher: "李林" }
    ] },
    { name: "单片机原理", code: "12002940", options: [
      { id: "12002940-07", teacher: "杨海马" },
      { id: "12002940-02", teacher: "丁学明" },
      { id: "12002940-01", teacher: "秦晓飞" }
    ] },
    { name: "毛泽东思想", code: "32000120", options: [
      { id: "32000120-06", teacher: "杨冬磊" },
      { id: "32000120-07", teacher: "杨冬磊" }
    ] },
    { name: "科学与工程伦理", code: "39850000", options: [{ id: "39850000-02", teacher: "张剑文" }] },
    { name: "交互综合英语", code: "15004980", options: [{ id: "15004980-04", teacher: "金朝晖" }] },
    { name: "羽毛球", code: "31100240", options: [{ id: "31100240-14", teacher: "" }] },
    { name: "马克思主义", code: "39000086", options: [{ id: "39000086-08", teacher: "张欢欢" }] }
  ];

  const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const visible = (element) => {
    if (!element || !element.getClientRects().length) return false;
    const view = element.ownerDocument.defaultView;
    if (!view) return false;
    const style = view.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
  };

  /* 仅读取页面上可见的表格 | Read rendered tables in the current page */
  function readRows() {
    const docs = [];
    const seen = new Set();
    function visit(doc) {
      if (!doc || seen.has(doc)) return;
      seen.add(doc);
      docs.push(doc);
      for (const frame of doc.querySelectorAll("iframe")) {
        if (!visible(frame)) continue;
        try {
          const child = frame.contentDocument;
          if (child && child.location.origin === location.origin) visit(child);
        } catch (_) { /* 忽略不可读取的框架 | Skip inaccessible frames */ }
      }
    }
    visit(document);
    const rows = [];
    for (const doc of docs) {
      for (const row of doc.querySelectorAll("tr")) {
        if (!visible(row) || row.cells.length < 3 || row.querySelector("table")) continue;
        const match = clean(row.cells[0].innerText).match(/(?:^|\D)(\d{8}-\d{2})(?!\d)/);
        if (!match) continue;
        const last = row.cells[row.cells.length - 1];
        const status = clean(last.innerText);
        rows.push({
          id: match[1],
          code: match[1].split("-")[0],
          teacher: clean(row.cells[1].innerText),
          selected: /^(已选|已选课|退选|退课)$/.test(status),
          status,
          cell: last
        });
      }
    }
    return rows;
  }

  function matches(row, option) {
    return row.id === option.id && (!option.teacher || row.teacher.includes(option.teacher));
  }

  function actionIn(cell) {
    if (/禁选|已满|已选|退选|不可选|未开放/.test(clean(cell.innerText))) return null;
    const controls = cell.querySelectorAll("a, button, input[type=button], input[type=submit], [role=button], [onclick]");
    for (const control of controls) {
      const label = clean(control.tagName === "INPUT" ? control.value : control.innerText);
      if (!/^(选课|选择|选)$/.test(label) || !visible(control)) continue;
      if (control.matches(":disabled") || control.closest("[disabled], [aria-disabled=true], [inert], .disabled, .is-disabled")) continue;
      if (control.ownerDocument.defaultView.getComputedStyle(control).pointerEvents === "none") continue;
      return control;
    }
    return null;
  }

  function decide(group, rows) {
    const related = rows.filter((row) => row.code === group.code);
    if (!related.length) return { kind: "missing", detail: "未发现班次，请展开课程列表" };
    const selected = related.filter((row) => row.selected);
    for (const option of group.options) {
      if (selected.some((row) => matches(row, option))) return { kind: "done", detail: "已选 " + option.id };
    }
    if (selected.length) return { kind: "manual", detail: "已选其他班 " + selected[0].id + "，需手动换班" };
    for (const option of group.options) {
      const row = related.find((item) => matches(item, option));
      const action = row && actionIn(row.cell);
      if (action) return { kind: "ready", detail: "可尝试 " + option.id, id: option.id, action };
    }
    const visibleOptions = related.filter((row) => group.options.some((option) => option.id === row.id));
    if (visibleOptions.some((row) => !group.options.some((option) => matches(row, option)))) {
      return { kind: "unavailable", detail: "班号存在但教师姓名不匹配，请核对" };
    }
    const statuses = Array.from(new Set(visibleOptions.map((row) => row.status || "未识别")));
    return { kind: "unavailable", detail: statuses.length ? "暂不可选或按钮未识别 " + statuses.join("、") : "目标班未显示" };
  }

  /* 独立显示辅助面板 | Render a self-contained helper panel */
  const host = document.createElement("div");
  host.id = "usst-course-plan-helper";
  host.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647;";
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = [
    ":host{font-family:Microsoft YaHei,Arial,sans-serif;color:#182b39;font-size:13px;}",
    "*{box-sizing:border-box;} .panel{width:min(340px,90vw);max-height:75vh;overflow:auto;background:#fff;border:1px solid #9eb0bb;border-radius:10px;box-shadow:0 4px 18px #0003;padding:12px;}",
    "summary{cursor:pointer;font-weight:700;color:#205270;font-size:15px;} p{line-height:1.5;margin:8px 0;}",
    ".choices{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:10px 0;} label{display:flex;align-items:center;gap:4px;}",
    "button{border:1px solid #9eb0bb;border-radius:6px;padding:6px 9px;margin:2px;background:#f4f7f9;color:#182b39;cursor:pointer;}",
    "button.primary{background:#205270;color:white;border-color:#205270;} button:disabled{opacity:.5;cursor:default;}",
    "pre{font:12px/1.55 Microsoft YaHei,Arial,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f7f9;padding:8px;border-radius:5px;max-height:230px;overflow:auto;}"
  ].join("");
  shadow.appendChild(style);
  const panel = document.createElement("details");
  panel.className = "panel";
  panel.open = true;
  shadow.appendChild(panel);
  const summary = document.createElement("summary");
  summary.textContent = "选课辅助";
  panel.appendChild(summary);
  const help = document.createElement("p");
  help.textContent = "先展开课程列表。检查仅查看状态，开始后会点击可用的选课按钮。出现确认框请手动确认。";
  panel.appendChild(help);
  const choices = document.createElement("div");
  choices.className = "choices";
  panel.appendChild(choices);
  const enabled = new Map();
  for (const group of plan) {
    const label = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = true;
    label.append(check, document.createTextNode(group.name));
    choices.appendChild(label);
    enabled.set(group.code, check);
  }
  const controls = document.createElement("div");
  panel.appendChild(controls);
  function button(text, primary) {
    const result = document.createElement("button");
    result.type = "button";
    result.textContent = text;
    if (primary) result.className = "primary";
    controls.appendChild(result);
    return result;
  }
  const inspect = button("检查计划", false);
  const start = button("按计划尝试", true);
  const stop = button("停止", false);
  stop.disabled = true;
  const output = document.createElement("pre");
  output.textContent = "等待检查。";
  panel.appendChild(output);

  let running = false;
  let stopRequested = false;
  const attempted = new Set();
  const chosenGroups = () => plan.filter((group) => enabled.get(group.code).checked);
  function controlsForRun(active) {
    running = active;
    inspect.disabled = active;
    start.disabled = active;
    stop.disabled = !active;
    for (const check of enabled.values()) check.disabled = active;
  }
  function inspectPlan() {
    const rows = readRows();
    const lines = chosenGroups().map((group) => {
      const result = decide(group, rows);
      const suffix = result.id && attempted.has(result.id) ? "，本页已尝试过" : "";
      return group.name + " " + result.detail + suffix;
    });
    output.textContent = lines.length ? lines.join("\n") : "未勾选课程。";
  }
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function waitForSelection(id) {
    const deadline = Date.now() + 45000;
    while (!stopRequested && Date.now() < deadline) {
      if (readRows().some((row) => row.id === id && row.selected)) return true;
      await delay(800);
    }
    return false;
  }

  /* 每个班只点击一次，等待页面显示结果 | Click each class once and await the visible result */
  async function runPlan() {
    if (running) return;
    stopRequested = false;
    controlsForRun(true);
    const log = [];
    const report = (line) => {
      log.push(line);
      output.textContent = log.join("\n");
      output.scrollTop = output.scrollHeight;
    };
    try {
      for (const group of chosenGroups()) {
        if (stopRequested) break;
        const result = decide(group, readRows());
        if (result.kind !== "ready") {
          report(group.name + " " + result.detail);
          continue;
        }
        if (attempted.has(result.id)) {
          report(group.name + " 本页已尝试过，请核对选课结果");
          continue;
        }
        attempted.add(result.id);
        report(group.name + " 正在尝试 " + result.id + "，如有确认框请手动确认");
        result.action.click();
        if (await waitForSelection(result.id)) {
          report(group.name + " 页面已显示选中");
        } else {
          report("已暂停。请核对刚才的选课结果，未继续点击其他班次。");
          break;
        }
      }
      if (stopRequested) report("已停止。已发出的选课操作请在系统中核对。");
      else report("本轮结束，请核对系统已选列表。");
    } catch (error) {
      report("操作中止，请核对系统结果。" + clean(error && error.message));
    } finally {
      controlsForRun(false);
    }
  }
  inspect.addEventListener("click", inspectPlan);
  start.addEventListener("click", runPlan);
  stop.addEventListener("click", () => { stopRequested = true; });
})();
