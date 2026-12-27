import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "node:test";
import { EventEmitter } from "node:events";
import { getStorage } from "firebase-admin/storage";
import { initializeApp } from "firebase-admin/app";
import { LISTENERS_ALLOWED } from "../src/streams";
import { storagePictures } from "../src/pictures";

it("reads large pictures from the bucket without a word of a leak, and still tells of a real one (27.12)", async () => {
  const file = Buffer.alloc(300_000, 7);
  const server = createServer((_, response) => {
    response.writeHead(206, { "content-type": "image/jpeg", "content-length": file.length });
    response.end(file);
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  process.env.STORAGE_EMULATOR_HOST = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const warned: string[] = [];
  const hear = (warning: Error) => void warned.push(warning.message);
  process.on("warning", hear);
  try {
    const app = initializeApp({ projectId: "demo-streams" }, "streams");
    const { read } = storagePictures(() => getStorage(app).bucket("demo-streams"));
    const found = await Promise.all([1, 2, 3].map((n) => read(`published/a/${n}`, 1024 * 1024)));
    assert.deepEqual(
      found.map((bytes) => bytes?.length),
      [300_000, 300_000, 300_000],
    );
    // Warnings come a moment after what they warn of.
    await new Promise((later) => setTimeout(later, 20));
    assert.deepEqual(warned, []);
    const leaking = new EventEmitter();
    for (let i = 0; i <= LISTENERS_ALLOWED; i++) leaking.on("data", () => undefined);
    await new Promise((later) => setTimeout(later, 20));
    assert.equal(warned.length, 1);
  } finally {
    process.off("warning", hear);
    server.closeAllConnections();
    server.close();
  }
});
