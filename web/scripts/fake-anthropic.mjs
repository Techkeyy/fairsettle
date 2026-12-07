// Local testing only: a stand-in for the Anthropic Messages API, so the referee pipeline can be exercised
// (document loading, fingerprint checks, clamping, decide transaction) without a model key.
// It is NOT the model. It awards half of every disputed item and records the last request for inspection.
// Usage: node scripts/fake-anthropic.mjs [port] [dump-file]
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
const port = Number(process.argv[2] ?? 8790);
const dump = process.argv[3];
createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const j = JSON.parse(body || "{}");
    const content = j.messages?.[0]?.content ?? [];
    const texts = content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
    const images = content.filter((c) => c.type === "image").length;
    if (dump) writeFileSync(dump, JSON.stringify({ model: j.model, system: j.system, tool_choice: j.tool_choice, images, texts }, null, 2));
    const items = [...texts.matchAll(/- Item (\d+): claimed [\d.]+ tUSD8 \((\d+) units\)/g)].map((m) => ({
      index: Number(m[1]),
      award: Math.floor(Number(m[2]) / 2),
      reason: `Stand-in reason (not a model): ${images} verified photos were provided.`,
    }));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ id: "msg_stub", type: "message", role: "assistant", model: j.model, content: [{ type: "tool_use", id: "tu_stub", name: "record_decision", input: { items, summary: "Stand-in summary from the local test stub." } }], stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
  });
}).listen(port, () => console.log(`fake anthropic on :${port}`));
