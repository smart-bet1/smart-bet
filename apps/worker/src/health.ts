import { once } from "node:events";
import { createServer } from "node:http";

export async function startHealthProbe(port = 3003) {
  const server = createServer((req, res) => {
    res.writeHead(req.method === "GET" && req.url === "/health" ? 200 : 404).end();
  });
  await once(server.listen(port, "127.0.0.1"), "listening");
  return server;
}
