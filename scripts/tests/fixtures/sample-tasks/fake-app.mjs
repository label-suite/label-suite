// A stand-in for the Label Suite frontend and API, for scripts/tests/sample-tasks-browser.test.mjs.
//
// It serves just enough of the sign-in page, the dashboard and the task API for seed.mjs to sign in
// and send its create requests. Every request is recorded, and every created task with its file,
// so a test can assert what was sent, that nothing was deleted, and how many tasks exist. Like the
// platform it refuses a creation without a whole dataset.
import { createServer } from "node:http";

const escape = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

function page(title, body, script = "") {
  return `<!doctype html><html lang="zh-TW"><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>${body}<script>${script}</script></body></html>`;
}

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
 * @param {string[]} [options.refused] task names whose creation is a 400
 * @param {number} [options.countOffset] how far the answered record count is off
 */
export async function startFakeApp(options = {}) {
  const requests = [];
  const created = [];
  const files = [];
  const tasks = [...(options.existing ?? [])];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://fake");
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const body = bytes.toString("utf8");
    requests.push({ method: request.method, path: url.pathname, headers: request.headers, body });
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
    } else if (url.pathname === "/api/v1/auth/login" || url.pathname === "/api/v1/session") {
      response.setHeader("set-cookie", "__Host-ls_csrf=fake-csrf; Path=/; Secure; SameSite=Lax");
      json(200, {});
    } else if (url.pathname === "/api/v1/tasks" && request.method === "GET") {
      const keyword = url.searchParams.get("keyword") ?? "";
      json(200, {
        items: tasks.filter((name) => name.includes(keyword)).map((name) => ({ name })),
      });
    } else if (url.pathname === "/api/v1/tasks" && request.method === "POST") {
      const form = await new Response(bytes, { headers: request.headers }).formData();
      const sent = JSON.parse(form.get("payload"));
      const refuse = (field, code) =>
        response
          .writeHead(400, { "content-type": "application/json" })
          .end(JSON.stringify({ code: "TASK_CREATE_INVALID", errors: [{ field, code }] }));
      const sources = form.getAll("datasetFiles");
      if (sources.length === 0 || sent.dataset?.files.length !== sources.length) {
        refuse("payload.dataset", "incomplete_dataset");
        return;
      }
      if (options.refused?.includes(sent.name)) {
        refuse("datasetFiles.0", "columns_differ");
        return;
      }
      const [file] = sources;
      const records = JSON.parse(await file.text());
      files.push({ name: file.name, records });
      tasks.push(sent.name);
      created.push(sent);
      json(201, {
        taskId: `task-${String(tasks.length)}`,
        datasetRecordCount: records.length + (options.countOffset ?? 0),
      });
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
    files,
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
