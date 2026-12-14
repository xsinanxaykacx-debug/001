import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

function createWorkerContext() {
  let listener;
  const messages = [];
  let record = null;
  const store = {
    put(value) { record = value; },
    get() {
      const request = {};
      queueMicrotask(() => {
        request.result = record;
        request.onsuccess?.();
      });
      return request;
    }
  };
  const database = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx = {
        objectStore: () => store,
        oncomplete: null,
        onerror: null,
        onabort: null
      };
      const originalPut = store.put;
      store.put = value => {
        originalPut(value);
        queueMicrotask(() => tx.oncomplete?.());
      };
      return tx;
    },
    close() {}
  };
  const indexedDB = {
    open() {
      const request = { result: database };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    }
  };
  const self = {
    addEventListener(type, callback) { if (type === "message") listener = callback; },
    postMessage(message) { messages.push(message); }
  };
  const context = vm.createContext({
    self, indexedDB, crypto: webcrypto, Uint8Array, ArrayBuffer,
    Promise, Error, Number, String, Object, Array, Math
  });
  return {
    context, messages,
    send(data) { listener({ data }); },
    getRecord() { return record; },
    setRecord(value) { record = value; }
  };
}

test("SQLite cache Worker writes, restores and validates SHA-256 plus metadata", async () => {
  const source = await readFile(new URL("../dist/js/data/sqlite-cache.worker.js", import.meta.url), "utf8");
  const worker = createWorkerContext();
  vm.runInContext(source, worker.context);
  const buffer = new TextEncoder().encode("EXOR SQLite cache integrity").buffer;
  const meta = { rowCount: 226739, columnCount: 394, columns: Array.from({ length: 394 }, (_, i) => "c" + i) };

  worker.send({ type: "save", requestId: 1, buffer, meta });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(worker.messages.at(-1)?.type, "saved");
  assert.equal(worker.getRecord().meta.integrity.algorithm, "SHA-256");
  assert.equal(worker.getRecord().meta.integrity.byteLength, buffer.byteLength);

  worker.send({ type: "restore", requestId: 2 });
  await new Promise(resolve => setTimeout(resolve, 20));
  const restored = worker.messages.at(-1);
  assert.equal(restored.type, "restored");
  assert.equal(restored.meta.rowCount, 226739);
  assert.equal(restored.meta.columnCount, 394);
  assert.deepEqual(Array.from(new Uint8Array(restored.buffer)), Array.from(new Uint8Array(buffer)));

  const corrupt = worker.getRecord();
  corrupt.meta = { ...corrupt.meta, integrity: { ...corrupt.meta.integrity, digest: "0".repeat(64) } };
  worker.setRecord(corrupt);
  worker.send({ type: "restore", requestId: 3 });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(worker.messages.at(-1)?.type, "error");
  assert.equal(worker.messages.at(-1)?.name, "IntegrityError");
});
