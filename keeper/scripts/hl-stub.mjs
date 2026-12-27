// Local stand-in for Hyperliquid's info API, for scripts/local-demo.sh only. Every value is demo data.
import { createServer } from "node:http";

const port = Number(process.env.HL_STUB_PORT ?? 8787);
const hypeMid = process.env.HL_STUB_HYPE ?? "30.05";

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    let out;
    try {
      const { type } = JSON.parse(body || "{}");
      if (type === "allMids") out = { HYPE: hypeMid };
      else if (type === "userRole") out = { role: "user" };
      else if (type === "extraAgents")
        out = [{ name: "cw-a", address: "0x00000000000000000000000000000000000a9e17", validUntil: Date.now() + 90 * 86_400_000 }];
      else if (type === "clearinghouseState")
        out = {
          marginSummary: { accountValue: "0", totalMarginUsed: "0", totalNtlPos: "0" },
          withdrawable: "0",
          assetPositions: [],
        };
      else {
        res.writeHead(400).end(JSON.stringify({ error: `unknown type ${type}` }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(400).end(JSON.stringify({ error: String(e) }));
    }
  });
}).listen(port, "127.0.0.1", () => console.log(`hl stub on :${port} (HYPE ${hypeMid}, demo data)`));
