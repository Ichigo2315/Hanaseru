// Windows: nothing the web server starts should open a terminal window. When the server has no console of
// its own (started detached, e.g. by 重启服务), every console program it spawns without windowsHide gets a
// new, visible one. The Codex SDK spawns codex.exe that way, and the shells Codex runs would follow it.
// So spawn() defaults to windowsHide: true (the child still gets a console, just never shown, and its own
// children inherit it). Imported for its side effect, before anything that spawns.
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

if (process.platform === "win32" && !cp.spawn.hidesWindows) {
  const spawn = cp.spawn;
  cp.spawn = function (file, args, options) {
    if (!Array.isArray(args) && args && typeof args === "object") [args, options] = [[], args];
    return spawn.call(this, file, args ?? [], { windowsHide: true, ...options });
  };
  cp.spawn.hidesWindows = true;
  syncBuiltinESMExports(); // also for `import { spawn } from "node:child_process"`
}
