import {writeFileSync} from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readExecutionProfile } from "./execution-profile.mjs";

const [command, ...args] = process.argv.slice(2);
if (!["dev", "build"].includes(command)) throw new Error("Expected dev or build.");
if(command==='build'){const buildVersion=JSON.stringify({version:Date.now().toString()});writeFileSync('public/version.json',buildVersion);writeFileSync('lib/build-version.json',buildVersion);}
const retained = command === 'build' ? await import('./retain-assets.mjs') : null;
const managedLinux = readExecutionProfile() === "managed-linux";

if (managedLinux && command === "build") {
  const result = spawnSync("bash", [
    fileURLToPath(new URL("./build-verified.sh", import.meta.url)), ...args,
  ], { stdio: "inherit" });
  if (result.error) throw result.error;
  if(result.status === 0) retained?.retainAssets('compat-assets','dist/client/_next/static');
  process.exit(result.status ?? 1);
}

// Import in this process so the preview owner retains its PID and signals.
const cli = new URL(managedLinux
  ? "../node_modules/vite/bin/vite.js"
  : "../node_modules/vinext/dist/cli.js", import.meta.url);
if(command==='build'){
 const result=spawnSync(process.execPath,[fileURLToPath(cli),command,...args],{stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status===0)retained?.retainAssets('compat-assets','dist/client/_next/static');
 process.exit(result.status??1);
}
process.argv = [process.execPath, fileURLToPath(cli), command,
  ...(!managedLinux && command === "dev" ? ["--port", "5173"] : []), ...args];
await import(cli.href);
