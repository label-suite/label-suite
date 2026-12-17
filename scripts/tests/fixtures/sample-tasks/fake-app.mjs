// A stand-in for the Label Suite frontend and API, for scripts/tests/sample-tasks-browser.test.mjs.
//
// It serves just enough of the sign-in page, the dashboard, New Task's four steps, the task
// detail page and the task API for seed.mjs to walk them with the same roles, labels and test ids
// as the real page. Every request is recorded, with every create body, so a test can assert what
// was sent, that nothing was deleted, and how many tasks exist.
import { createServer } from "node:http";

import { loadCatalogs } from "../../../sample-tasks/transform.mjs";

const escape = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

function page(title, body, script = "") {
  return `<!doctype html><html lang="zh-TW"><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>${body}<script>${script}</script></body></html>`;
}

/** The choices of step one, as the real page names them, from the backend catalogs. */
function choices() {
  const { options, outputTypes } = loadCatalogs();
  const names = Object.fromEntries(outputTypes.map((type) => [type.key, type.name["zh-TW"]]));
  const categories = options.categories
    .map((category) => {
      const control = category.selection === "single" ? "radio" : "checkbox";
      const outputs = category.outputTypes
        .map(
          (key) =>
            `<label><input type="${control}" name="out-${category.key}" value="${key}">${escape(names[key])}</label>`,
        )
        .join("");
      return `<label><input type="checkbox" value="${category.key}">${escape(category.name["zh-TW"])}</label>${outputs}`;
    })
    .join("");
  const inputs = options.inputTypes
    .map(
      (type) =>
        `<label><input type="radio" name="input-type" value="${type.key}">${escape(type.name["zh-TW"])}</label>`,
    )
    .join("");
  return categories + inputs;
}

const WIZARD = `
<section data-step="1"><h2>基本資訊</h2>
  <label>任務名稱<input type="text" id="name"></label>
  <input type="file" id="dataset" accept=".json">
  <ul id="rows"></ul><div id="roles"></div>
  ${"{{choices}}"}
</section>
<section data-step="2" hidden><h2>標記設定檔</h2>
  <input type="file" id="config" accept=".yaml,.yml,.json">
  <p id="loaded" hidden>設定檔已載入，請按「儲存」套用</p>
  <button type="button" id="save">儲存</button>
  <h3 id="preview" hidden>標記預覽</h3>
</section>
<section data-step="3" hidden><h2>啟動設定</h2>
  <label>每回合抽樣筆數<input type="number" id="count" value=""></label>
</section>
<section data-step="4" hidden><h2>標記說明</h2>
  <label>標記說明內容<textarea id="guideline"></textarea></label>
</section>
<button type="button" id="next" disabled>下一步</button>
<button type="button" id="create" hidden>建立任務</button>`;

const WIZARD_SCRIPT = `
const api = {{api}};
let step = 1, records = [], saved = false;
const $ = (id) => document.getElementById(id);
const show = () => {
  for (const s of document.querySelectorAll("section")) s.hidden = Number(s.dataset.step) !== step;
  $("next").hidden = step === 4; $("create").hidden = step !== 4;
  $("next").disabled = (step === 1 && records.length === 0) || (step === 2 && !saved) ||
    (step === 3 && !(Number($("count").value) >= 1));
};
$("dataset").addEventListener("change", async (event) => {
  records = JSON.parse(await event.target.files[0].text());
  const columns = [...new Set(records.flatMap((r) => Object.keys(r)))];
  $("rows").innerHTML = '<li data-testid="dataset-file-row" data-status="ready">' + event.target.files[0].name + "</li>";
  $("roles").innerHTML = columns.map((c) => '<select aria-label="角色：' + c + '" data-column="' + c + '">' +
    ["unused", "evidence", "input", "output"].map((r) => '<option value="' + r + '">' + r + "</option>").join("") +
    "</select>").join("");
  show();
});
$("count").addEventListener("input", show);
$("config").addEventListener("change", () => { $("loaded").hidden = false; });
$("save").addEventListener("click", () => { saved = true; $("preview").hidden = false; show(); });
$("next").addEventListener("click", () => { step += 1; show(); });
$("create").addEventListener("click", async () => {
  const roles = Object.fromEntries([...document.querySelectorAll("select[data-column]")]
    .map((s) => [s.dataset.column, s.value]).filter(([, r]) => r !== "unused"));
  const response = await fetch(api + "/api/v1/tasks", { method: "POST", credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: $("name").value, datasetRecordCount: records.length, fieldRoles: roles }) });
  const body = await response.json();
  location.href = "/task-management/task-detail?task_id=" + body.data.id;
});
show();`;

const SIGN_IN = `
<label>電子郵件<input type="email" id="email"></label>
<label>密碼<input type="password" id="password"></label>
<button type="button" id="submit">登入</button>`;

const SIGN_IN_SCRIPT = `
const api = {{api}};
if ({{probe}}) fetch(api + "/api/v1/session", { credentials: "include" }).catch(() => {});
document.getElementById("submit").addEventListener("click", async () => {
  try {
    await fetch(api + "/api/v1/auth/login", { method: "POST", credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: document.getElementById("email").value,
        password: document.getElementById("password").value }) });
    location.href = "/dashboard/dashboard";
  } catch {}
});`;

/**
 * Starts the fake app on 127.0.0.1.
 *
 * @param {object} options
 * @param {string} [options.apiOrigin] where the pages send API calls; default the app itself
 * @param {string} [options.signInRedirect] answer the sign-in page with a 302 to this address
 * @param {boolean} [options.probeOnLoad] the sign-in page calls the API as soon as it loads
 * @param {string[]} [options.existing] task names that already exist
 */
export async function startFakeApp(options = {}) {
  const requests = [];
  const created = [];
  const tasks = [...(options.existing ?? [])];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://fake");
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, path: url.pathname, body });
    const api = JSON.stringify(options.apiOrigin ?? "");
    const html = (text) => response.writeHead(200, { "content-type": "text/html" }).end(text);
    const json = (status, data) =>
      response
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify({ data }));
    if (url.pathname === "/account/login") {
      if (options.signInRedirect) {
        response.writeHead(302, { location: options.signInRedirect }).end();
        return;
      }
      html(
        page(
          "登入",
          SIGN_IN,
          SIGN_IN_SCRIPT.replace("{{api}}", api).replace(
            "{{probe}}",
            String(Boolean(options.probeOnLoad)),
          ),
        ),
      );
    } else if (url.pathname === "/dashboard/dashboard") {
      html(page("儀表板", "<h1>儀表板</h1>"));
    } else if (url.pathname === "/task-management/task-new") {
      html(
        page(
          "新增任務",
          WIZARD.replace("{{choices}}", choices()),
          WIZARD_SCRIPT.replace("{{api}}", api),
        ),
      );
    } else if (url.pathname === "/task-management/task-detail") {
      html(page("任務詳情", "<h1>任務詳情</h1>"));
    } else if (url.pathname === "/api/v1/auth/login" || url.pathname === "/api/v1/session") {
      json(200, {});
    } else if (url.pathname === "/api/v1/tasks" && request.method === "GET") {
      const keyword = url.searchParams.get("keyword") ?? "";
      json(200, {
        items: tasks.filter((name) => name.includes(keyword)).map((name) => ({ name })),
      });
    } else if (url.pathname === "/api/v1/tasks" && request.method === "POST") {
      const sent = JSON.parse(body);
      tasks.push(sent.name);
      created.push(sent);
      json(201, { id: `task-${String(tasks.length)}` });
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    port,
    requests,
    created,
    tasks,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** A server that only counts what reaches it: the "remote host" of the guard tests. */
export async function startObserver() {
  const hits = [];
  const server = createServer((request, response) => {
    hits.push(`${request.method} ${String(request.headers.host)}${request.url}`);
    response.end("reached");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    hits,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
