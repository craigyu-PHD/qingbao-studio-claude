import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROVIDERS, DEFAULT_PROVIDER_IDS, ProviderError, generate, providerCredentialId } from "../server/providers.mjs";
import { providerStore } from "../server/provider-store.mjs";

const accountId = "a".repeat(32);
function fixture(environment = {}) {
  const dir = mkdtempSync(join(tmpdir(), "qingbao-provider-test-"));
  const path = join(dir, "private", "providers.json");
  return { store: providerStore(path, environment), path, clean: () => rmSync(dir, { recursive: true, force: true }) };
}
const reply = data => ({ ok: true, json: async () => data });

test("ten text-only model slots share four credential owners and retain nine legacy specs", () => {
  assert.equal(DEFAULT_PROVIDER_IDS.length, 10);
  assert.equal(Object.keys(PROVIDERS).length, 19);
  assert.equal(PROVIDERS.gemini.model, "gemini-3.5-flash-lite");
  assert.equal(Object.values(PROVIDERS).filter(x => x.defaultEnabled).length, 10);
  assert.equal(new Set(DEFAULT_PROVIDER_IDS.map(providerCredentialId)).size, 4);
  for (const spec of Object.values(PROVIDERS)) {
    assert.equal(spec.research, false);
    assert.ok(spec.signupUrl.startsWith("https://"));
    assert.ok(spec.env.endsWith("_API_KEY"));
    assert.equal(spec.requirements.key, true);
  }
});

test("legacy string keys survive while excluded trial slots stay ineligible even after opt-in", () => {
  const f = fixture();
  try {
    const keys = Object.fromEntries([...new Set(Object.keys(PROVIDERS).map(providerCredentialId))].map(id => [id, `secret-${id}`]));
    assert.throws(() => f.store.update(keys, false));
    f.store.update(keys, true, { accounts: { cloudflare: accountId } });
    assert.equal(f.store.get("gemini"), "secret-gemini");
    assert.equal(Object.keys(PROVIDERS).filter(id => f.store.eligible(id)).length, 10);
    assert.equal(f.store.eligible("cohere"), false);
    assert.equal(f.store.eligible("nvidia"), false);
    f.store.update({}, true, { enabled: { cohere: true, nvidia: true, cerebras: true, groq: false } });
    assert.equal(f.store.eligible("cohere"), false);
    assert.equal(f.store.eligible("nvidia"), false);
    assert.equal(f.store.eligible("cerebras"), false);
    assert.equal(f.store.eligible("groq"), false);
    assert.equal(f.store.eligible("gemini", { search: true }), false);
    assert.equal(f.store.eligible("unknown"), false);
    assert.equal(f.store.public().providers.some(x => ["cohere", "nvidia", "cerebras"].includes(x.id)), false);
    assert.equal(statSync(f.path).mode & 0o777, 0o600);
    assert.deepEqual(f.store.credentials("cloudflare"), { key: "secret-cloudflare", accountId });
    const publicData = JSON.stringify(f.store.public());
    assert.equal(publicData.includes("secret-"), false);
    assert.equal(publicData.includes(accountId), false);
    const restored = providerStore(f.path, {});
    assert.equal(restored.eligible("cohere"), false);
    assert.equal(restored.eligible("groq"), false);
    assert.equal(restored.get("groq"), "secret-groq");
    assert.equal(JSON.parse(readFileSync(f.path)).accounts.cloudflare, accountId);
  } finally { f.clean(); }
});

test("environment keys respect confirmation, separate trial opt-in and Cloudflare account requirement", () => {
  const f = fixture({ FREE_TIER_CONFIRMED: "1", GEMINI_API_KEY: "g", COHERE_API_KEY: "c", COHERE_ENABLED: "1", NVIDIA_API_KEY: "n", CEREBRAS_API_KEY: "b", CEREBRAS_ENABLED: "1", CLOUDFLARE_API_KEY: "cf" });
  const unconfirmed = fixture({ GEMINI_API_KEY: "g" });
  try {
    assert.equal(unconfirmed.store.get("gemini"), "");
    assert.equal(f.store.eligible("gemini"), true);
    assert.equal(f.store.eligible("cohere"), false);
    assert.equal(f.store.eligible("nvidia"), false);
    assert.equal(f.store.eligible("cerebras"), false);
    assert.equal(f.store.eligible("cloudflare"), false);
    f.store.update({}, true, { accounts: { cloudflare: accountId } });
    assert.equal(f.store.eligible("cloudflare"), true);
    assert.throws(() => f.store.update({}, true, { accounts: { cloudflare: "../bad" } }));
    assert.throws(() => f.store.update({}, true, { enabled: { nvidia: "yes" } }));
    assert.throws(() => f.store.update({ groq: "key\nline" }, true));
    assert.throws(() => f.store.update({ unknown: "key" }, true));
    assert.throws(() => f.store.update(JSON.parse('{"__proto__":"key"}'), true));
  } finally { f.clean(); unconfirmed.clean(); }
});

test("Gemini uses native endpoint and removes thought parts", async () => {
  let captured;
  const result = await generate("gemini", "synthetic-key", "prompt", { fetchImpl: async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return reply({ candidates: [{ content: { parts: [{ text: "private reasoning", thought: true }, { text: "answer" }] } }] });
  } });
  assert.equal(result.text, "answer");
  assert.ok(captured.url.endsWith("/models/gemini-3.5-flash-lite:generateContent"));
  assert.equal(captured.url.includes("synthetic-key"), false);
  assert.equal(captured.options.headers["x-goog-api-key"], "synthetic-key");
  assert.equal(captured.body.tools, undefined);
  assert.equal(result.searched, false);
});

test("all compatible slots use configured endpoint/model, bearer auth and token parameter", async () => {
  for (const [id, spec] of Object.entries(PROVIDERS).filter(([id]) => id !== "gemini")) {
    let captured;
    const result = await generate(id, "synthetic-key", "prompt", { accountId, maxOutputTokens: 8192, fetchImpl: async (url, options) => {
      captured = { url, options, body: JSON.parse(options.body) };
      return reply({ choices: [{ message: { content: `answer-${id}` } }] });
    } });
    assert.equal(captured.url, `${spec.endpoint.replace("{account_id}", accountId)}/chat/completions`);
    assert.equal(captured.body.model, spec.model);
    assert.equal(captured.options.headers.authorization, "Bearer synthetic-key");
    assert.equal(captured.body[spec.tokenField || "max_tokens"], Math.min(8192, spec.maxTokens || 8192));
    assert.equal(result.text, `answer-${id}`);
    assert.deepEqual(result.sources, []);
    assert.equal(result.searched, false);
    assert.equal(captured.body.tools, undefined);
    if (spec.jsonMode) {
      assert.deepEqual(captured.body.response_format, { type: "json_object" });
      assert.equal(captured.body.stream, false);
    } else assert.equal(captured.body.response_format, undefined);
    if (spec.reasoningEffort) {
      assert.equal(captured.body.reasoning_effort, spec.reasoningEffort);
      assert.equal(captured.body.reasoning_format, spec.reasoningFormat);
    } else assert.equal(captured.body.reasoning_effort, undefined);
    assert.equal(captured.body.include_reasoning, providerCredentialId(id) === "groq" && !spec.reasoningFormat ? false : undefined);
    if (id === "zai") {
      assert.equal(captured.body.model, "glm-4.7-flash");
      assert.deepEqual(captured.body.thinking, { type: "disabled" });
    } else assert.equal(captured.body.thinking, undefined);
    if (id === "huggingface") {
      assert.equal(captured.body.model, "openai/gpt-oss-120b:novita");
    }
    if (id === "openrouter") {
      assert.equal(captured.body.model, "nvidia/nemotron-3-super-120b-a12b:free");
      assert.deepEqual(captured.body.provider.max_price, { prompt: 0, completion: 0 });
      assert.equal(captured.body.provider.require_parameters, true);
      assert.deepEqual(captured.body.reasoning, { enabled: false });
    }
    if (id === "cloudflare") {
      // The unquantized predecessor was retired on 2026-05-30 and returns HTTP 410.
      assert.equal(captured.body.model, "@cf/meta/llama-3.1-8b-instruct-fp8");
    }
  }
});

test("HF and Z.ai keep small token limits, public diagnostics and downstream message validation", async () => {
  for (const id of ["huggingface", "zai"]) {
    let body;
    const result = await generate(id, "synthetic-key", "Return JSON", { maxOutputTokens: 128, fetchImpl: async (_url, options) => {
      body = JSON.parse(options.body);
      return reply({ choices: [{ finish_reason: "stop", message: { content: '{"kind":"message"}', reasoning_content: "synthetic-private-reasoning" } }] });
    } });
    assert.equal(body.max_tokens, 128);
    assert.equal(result.text, '{"kind":"message"}');
    assert.deepEqual(result.diagnostics, { finish_reason: "stop", content_empty: false });
    assert.equal(JSON.stringify(result).includes("synthetic-private-reasoning"), false);
    await assert.rejects(generate(id, "synthetic-key", "Return JSON", { maxOutputTokens: 128, fetchImpl: async () => reply({ choices: [{ finish_reason: "length", message: { content: null, reasoning_content: "synthetic-private-reasoning" } }] }) }), error => {
      assert.equal(error.status, 502);
      assert.deepEqual(error.diagnostics, { finish_reason: "length", content_empty: true });
      assert.equal(JSON.stringify(error).includes("synthetic-private-reasoning"), false);
      return true;
    });
  }
});

test("empty compatible responses fail with public diagnostics and never substitute reasoning", async () => {
  for (const content of [null, "", "  ", { text: "not a content string" }]) {
    const response = { choices: [{ finish_reason: "length", message: { content, reasoning: "synthetic-private-reasoning" } }] };
    await assert.rejects(generate("groq", "synthetic-key", "JSON prompt", { fetchImpl: async () => reply(response) }), error => {
      assert.equal(error.status, 502);
      assert.deepEqual(error.diagnostics, { finish_reason: "length", content_empty: true });
      assert.match(error.message, /finish_reason=length/);
      assert.equal(JSON.stringify(error).includes("synthetic-private-reasoning"), false);
      return true;
    });
  }
  const result = await generate("groq", "synthetic-key", "JSON prompt", { fetchImpl: async () => reply({ choices: [{ finish_reason: "stop", message: { content: '{"kind":"message"}', reasoning: "synthetic-private-reasoning" } }] }) });
  assert.equal(result.text, '{"kind":"message"}');
  assert.deepEqual(result.diagnostics, { finish_reason: "stop", content_empty: false });
  assert.equal(JSON.stringify(result).includes("synthetic-private-reasoning"), false);
  const error = new ProviderError("public message", 502, 0, { finish_reason: "synthetic-private-value", content_empty: true, reasoning: "synthetic-private-reasoning" });
  assert.deepEqual(error.diagnostics, { finish_reason: null, content_empty: true });
  assert.equal(JSON.stringify(error).includes("synthetic-private"), false);
});

test("all search requests reject before fetch and errors cannot leak secrets", async () => {
  let calls = 0;
  for (const id of Object.keys(PROVIDERS)) {
    await assert.rejects(generate(id, "synthetic-key", "prompt", { search: true, fetchImpl: async () => { calls++; } }), e => e instanceof ProviderError && e.status === 400);
  }
  assert.equal(calls, 0);
  await assert.rejects(generate("cloudflare", "synthetic-key", "p"), e => e.status === 400);
  await assert.rejects(generate("groq", "synthetic-key", "p", { fetchImpl: async () => { throw Error("URL had synthetic-key"); } }), e => e.status === 502 && !e.message.includes("synthetic-key"));
  await assert.rejects(generate("groq", "synthetic-key", "p", { fetchImpl: async () => ({ ok: false, status: 429, headers: new Headers({ "retry-after": "2" }), json: async () => ({ error: "synthetic-key" }) }) }), e => e.status === 429 && e.retryAfter === 2000 && !e.message.includes("synthetic-key"));
  await assert.rejects(generate("groq", "synthetic-key", "p", { fetchImpl: async () => ({ ok: true, json: async () => { throw Error("synthetic-key"); } }) }), e => e.status === 502 && !e.message.includes("synthetic-key"));
});
