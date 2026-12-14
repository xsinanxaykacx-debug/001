importScripts("https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/sql-wasm.js");
self.addEventListener("message", async event => {
  try {
    if (typeof self.initSqlJs !== "function") throw new Error("initSqlJs not found after importScripts");
    const SQL = await self.initSqlJs({ locateFile: file => "https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/" + file });
    const db = new SQL.Database();
    db.run("CREATE TABLE probe (id INTEGER)");
    db.run("INSERT INTO probe VALUES (1)");
    const count = db.exec("SELECT COUNT(*) FROM probe")[0].values[0][0];
    db.close();
    self.postMessage({ status: "PASS", count });
  } catch (error) {
    self.postMessage({ status: "FAIL", name: error?.name, message: error?.message });
  }
});