/* 人力台账接口。读取和修订都绑定到同一数据版本。 */
(function () {
  "use strict";

  let base = null, metaPromise = null;
  function conflict() {
    if (document.querySelector(".hr-stale")) return;
    const alert = document.createElement("div");
    alert.className = "hr-stale";
    alert.setAttribute("role", "alert");
    alert.innerHTML = '人员台账已更新，请刷新后再核对。 <button class="btn" type="button">刷新</button>';
    alert.querySelector("button").onclick = () => location.reload();
    document.body.append(alert);
  }
  async function api(path, params) {
    const result = await XF.api("hr/" + path, params);
    if (result.base) {
      if (base && result.base !== base) {
        conflict();
        throw new Error("人员数据已变更，请刷新后再核对");
      }
      base = result.base;
    }
    return result;
  }
  async function post(path, body) {
    if (!base) await getMeta();
    try {
      const result = await XF.post("hr/" + path, {base, ...body});
      if (result.base) base = result.base;
      return result;
    } catch (err) {
      if (err.message.includes("已变更")) conflict();
      throw err;
    }
  }
  const getMeta = () => metaPromise || (metaPromise = api("meta").then(meta => {
    const title = document.querySelector("body.hr-workspace .screen-head .title-block");
    if (title && !title.querySelector(".hr-source")) {
      const mark = document.createElement("span");
      mark.className = "hr-source";
      mark.title = meta.name;
      mark.textContent = (meta.source === "demo" ? "虚构人员" : "在岗快照") + " · " + meta.as_of;
      title.append(mark);
    }
    return meta;
  }));

  window.HR = { api, post, getMeta };
})();
