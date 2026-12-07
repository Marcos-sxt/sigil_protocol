import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WEB = path.join(ROOT, "apps/web");

function copyIfExists(src, dst) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  return true;
}

const copied = [];
const pairs = [
  [
    path.join(ROOT, "caatinga.artifacts.json"),
    path.join(WEB, "src/generated/artifacts.json"),
  ],
  [
    path.join(ROOT, ".artifacts/zk/main/main_js/main.wasm"),
    path.join(WEB, "public/zk/main.wasm"),
  ],
  [
    path.join(ROOT, ".artifacts/zk/main/circuit_final.zkey"),
    path.join(WEB, "public/zk/circuit_final.zkey"),
  ],
  [
    path.join(ROOT, ".artifacts/zk/main/verification_key.json"),
    path.join(WEB, "public/zk/verification_key.json"),
  ],
  [
    path.join(ROOT, ".artifacts/demo/snapshot.json"),
    path.join(WEB, "public/demo/snapshot.json"),
  ],
];

for (const [src, dst] of pairs) {
  if (copyIfExists(src, dst)) {
    copied.push(path.relative(ROOT, dst));
  }
}

console.log(`Synced ${copied.length} web artifacts: ${copied.join(", ")}`);

