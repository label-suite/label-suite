// A stand-in for uvicorn or Vite in the dev.mjs tests.
//
//   node fake-server.mjs <pid file> [--grandchild <pid file>] [--exit <code> <pid file>...]
//
// Writes its pid to the pid file, then keeps running until a signal ends it. With
// --grandchild it first starts a long-running child of its own (like pnpm starting
// Vite), which writes its pid too. With --exit it ends with <code> as soon as every
// other pid file is written: ended any earlier, a server the test wants to see
// ended may never have started. It gives up after a minute, with code 98.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [pidFile, ...rest] = process.argv.slice(2);
const exitAt = rest.indexOf("--exit");
const grandchildAt = rest.indexOf("--grandchild");

if (grandchildAt !== -1) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), rest[grandchildAt + 1]], {
    stdio: "ignore",
  });
  child.on("error", () => process.exit(99));
}

writeFileSync(pidFile, String(process.pid));

if (exitAt !== -1) {
  const [code, ...others] = rest.slice(exitAt + 1);
  const isWritten = (file) => existsSync(file) && readFileSync(file, "utf8") !== "";
  setInterval(() => {
    if (others.every(isWritten)) process.exit(Number(code));
  }, 25);
  setTimeout(() => process.exit(98), 60_000);
} else {
  setInterval(() => {}, 1000);
}
