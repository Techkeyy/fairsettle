// Local testing only: a stand-in for the OpenAI Chat Completions API, so the referee pipeline can be exercised
// (document loading, fingerprint checks, clamping, decide transaction) without a model key.
// It is NOT the model. It awards half of every disputed item and records the last request for inspection.
// Usage: node scripts/fake-openai.mjs [port] [dump-file]
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
const port = Number(process.argv[2] ?? 8790);
const dump = process.argv[3];
createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const j = JSON.parse(body || "{}");
    const user = (j.messages ?? []).find((m) => m.role === "user");
    const content = Array.isArray(user?.content) ? user.content : [];
    const texts = content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
    const images = content.filter((c) => c.type === "image_url").length;
    if (dump) writeFileSync(dump, JSON.stringify({ model: j.model, system: (j.messages ?? []).find((m) => m.role === "system")?.content, tool_choice: j.tool_choice, images, texts }, null, 2));
    const items = [...texts.matchAll(/- Item (\d+): claimed [\d.]+ tUSD8 \((\d+) units\)/g)].map((m) => ({
      index: Number(m[1]),
      award: Math.floor(Number(m[2]) / 2),
      reason: `Stand-in reason (not a model): ${images} verified photos were provided.`,
    }));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ id: "chatcmpl_stub", object: "chat.completion", model: j.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: null, tool_calls: [{ id: "call_stub", type: "function", function: { name: "record_decision", arguments: JSON.stringify({ items, summary: "Stand-in summary from the local test stub." }) } }] } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
  });
}).listen(port, () => console.log(`fake openai on :${port}`));
