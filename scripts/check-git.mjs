import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { maxBuffer: 60 * 1024 * 1024 });
const mode = process.argv[2] || "--staged";
if (!["--staged", "--all"].includes(mode)) throw Error("使用 --staged 或 --all。");
const selected = mode === "--all" ? null : new Set(git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z").toString().split("\0"));
const records = git("ls-files", "--stage", "-z").toString().split("\0").filter(Boolean);
const excludedFolder = /(?:^|\/)(?:node_modules|dist|build|out|\.next|\.nuxt|\.output|\.svelte-kit|\.vite|\.turbo|\.parcel-cache|\.cache|cache|caches|tmp|temp|\.tmp|logs|downloads|download|coverage|test-results|playwright-report|exports|\.local|external-assets|model-downloads)\//;
const excludedFile = /(?:^|\/)(?:auth\.json|credentials\.json|providers\.json|config\.env|\.netrc|LOCAL-CHECKPOINT\.md|API-SETUP-STATUS\.md)$|\.(?:sqlite(?:-.+)?|db(?:-.+)?|pem|key|p12|pfx|jks|keystore|log|tmp|temp|bak|swp|zip|tgz|tar|tar\.gz|7z|rar|dmg|pkg|exe|msi|tsbuildinfo|safetensors|gguf|ggml|ckpt|pt|pth|onnx)$/i;
const credentials = [/AIza[0-9A-Za-z_-]{35}/, /gh[pousr]_[A-Za-z0-9]{36,}/, /github_pat_[A-Za-z0-9_]{40,}/, /hf_[A-Za-z0-9]{30,}/, /gsk_[A-Za-z0-9]{32,}/, /(?:AKIA|ASIA)[0-9A-Z]{16}/, /sk-[A-Za-z0-9_-]{32,}/, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/];
const failures = []; let checked = 0;
for (const record of records) {
  const match = record.match(/^(\d+) ([0-9a-f]+) ([0-3])\t(.+)$/s);
  if (!match) throw Error("無法解析 Git index。");
  const [, fileMode, object, stage, path] = match;
  if (selected && !selected.has(path)) continue;
  checked++;
  if (stage !== "0") { failures.push([path, "尚有合併衝突"]); continue; }
  const size = Number(git("cat-file", "-s", object).toString().trim());
  if (size > 50_000_000) { failures.push([path, `檔案 ${size} bytes 超過 50 MB，請先評估外部儲存或 Git LFS`]); continue; }
  const env = /(?:^|\/)\.env(?:\..+)?$/.test(path) && path !== ".env.example";
  const qa = /^qa\//.test(path) && path !== "qa/.gitkeep";
  if (excludedFolder.test(path) || excludedFile.test(path) || env || qa) failures.push([path, "私密或可重建內容不得提交"]);
  if (fileMode === "120000") failures.push([path, "符號連結須先人工確認目標"]);
  const text = git("cat-file", "blob", object).toString("utf8");
  if (credentials.some(pattern => pattern.test(text))) failures.push([path, "疑似憑證；不顯示內容，請移除後再提交"]);
}
if (failures.length) {
  console.error("Git 檢查未通過：");
  for (const [path, reason] of failures) console.error(`${path}: ${reason}`);
  process.exitCode = 1;
} else console.log(`Git 檢查通過：${checked} 個檔案；無大型檔、已知憑證模式或禁止路徑。`);
