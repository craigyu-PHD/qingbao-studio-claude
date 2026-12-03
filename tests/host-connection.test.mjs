import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
const source = (
  await readFile(new URL("../src/lib/host-bridge-sites.mjs", import.meta.url), "utf8")
).replaceAll("export ", "");
function host() {
  let receive;
  const messages = [],
    timers = new Map();
  const parent = { postMessage: (m) => messages.push(m) };
  const context = vm.createContext({
    window: {
      parent,
      addEventListener: (_, fn) => {
        receive = fn;
      },
    },
    setTimeout: (fn) => {
      const id = timers.size + 1;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  vm.runInContext(source, context);
  return {
    context,
    messages,
    reply: (message, result, error) =>
      receive({
        source: parent,
        data: { jsonrpc: "2.0", id: message.id, result, error },
      }),
    expire: () => [...timers.values()].forEach((fn) => fn()),
  };
}
test("主機初始化失敗不鎖死，重新連接成功後才發訊息", async () => {
  const h = host();
  const first = vm.runInContext("initializeHost()", h.context);
  h.reply(h.messages.at(-1), null, { message: "尚未就緒" });
  await assert.rejects(first, (e) => e.code === "HOST_REJECTED");
  const retry = vm.runInContext(
    'sendTaskMessage({id:"test",label:"連線驗收"})',
    h.context,
  );
  assert.equal(h.messages.at(-1).method, "ui/initialize");
  h.reply(h.messages.at(-1), { hostInfo: { name: "test" } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.messages.at(-1).method, "ui/message");
  h.reply(h.messages.at(-1), {});
  await retry;
});
test("未收到主機回覆與明確拒絕使用不同錯誤，避免把逾時当成未送達", async () => {
  const h = host();
  const wait = vm.runInContext('request("ui/message", {})', h.context);
  h.expire();
  await assert.rejects(wait, (e) => e.code === "HOST_TIMEOUT");
  const rejected = vm.runInContext('request("ui/message", {})', h.context);
  h.reply(h.messages.at(-1), null, { message: "主機拒絕" });
  await assert.rejects(rejected, (e) => e.code === "HOST_REJECTED");
});
