const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

/* 本地模拟页面 | Simulate the local page */
const source = fs.readFileSync(path.join(__dirname, "..", "usst-course-helper.user.js"), "utf8");
const marker = "/* 独立显示辅助面板";
assert.ok(source.includes(marker));
const document = { body: {}, getElementById: () => null, querySelectorAll: () => [] };
const context = { document, location: { origin: "https://jwgl.usst.edu.cn" } };
vm.runInNewContext(source.replace(marker, "globalThis.testApi = { plan, decide, actionIn }; return; " + marker), context);
const { plan, decide, actionIn } = context.testApi;
const view = { getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1", pointerEvents: "auto" }) };
const button = {
  tagName: "BUTTON", innerText: "选课", getClientRects: () => [1],
  ownerDocument: { defaultView: view }, matches: () => false, closest: () => null
};
function row(id, teacher, status = "选课", selected = false) {
  return { id, code: id.split("-")[0], teacher, status, selected,
    cell: { innerText: status, querySelectorAll: () => [button] } };
}
const micro = plan.find((group) => group.code === "12002940");
test("计划包含八门待选课程", () => {
  assert.equal(plan.length, 8);
  assert.equal(new Set(plan.map((group) => group.code)).size, 8);
});
test("首选禁选时使用下一位教师", () => {
  const result = decide(micro, [row("12002940-07", "杨海马", "禁选"), row("12002940-02", "丁学明")]);
  assert.equal(result.id, "12002940-02");
});
test("已选其他班时保留原班", () => {
  assert.equal(decide(micro, [row("12002940-06", "肖儿良", "已选", true), row("12002940-07", "杨海马")]).kind, "manual");
});
test("已选目标班时跳过", () => {
  assert.equal(decide(micro, [row("12002940-07", "杨海马", "已选", true)]).kind, "done");
});
test("教师不匹配时跳过", () => {
  assert.equal(decide(micro, [row("12002940-07", "其他教师")]).kind, "unavailable");
});
test("禁选和已满不点击", () => {
  assert.equal(actionIn({ innerText: "禁选" }), null);
  assert.equal(actionIn({ innerText: "已满" }), null);
  assert.equal(actionIn({ innerText: "选课", querySelectorAll: () => [button] }), button);
});
