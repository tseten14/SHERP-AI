import { strict as assert } from "node:assert";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { geoVideoReady } from "../apps/web/src/lib/geo-video-readiness.mjs";

test("Geo-Video identifies the local capabilities response and rejects other listeners", async () => {
  let service = "another app";
  const server = createServer((request, response) => {
    if (request.url === "/capabilities" && service === "Geo-Video") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          "open-source": { available: true },
          geovision: { available: false },
          yolo: { available: false },
          sam3: { available: false },
          "sam3.1": { available: false },
        }),
      );
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<title>Another service</title>");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal(await geoVideoReady(origin), false);
    service = "Geo-Video";
    assert.equal(await geoVideoReady(origin), true);
  } finally {
    server.close();
    await once(server, "close");
  }
});
