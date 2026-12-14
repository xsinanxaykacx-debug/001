self.addEventListener("message", async event => {
  try {
    const mod = await import("https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/sql-wasm.js");
    const initSqlJs = mod.default || mod.initSqlJs || self.initSqlJs;
    if (typeof initSqlJs !== "function") throw new Error("initSqlJs export/global not found: " + Object.keys(mod).join(","));
    const SQL = await initSqlJs({ locateFile: file => "https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/" + file });
    const db = new SQL.Database();
    db.run("CREATE TABLE probe (id INTEGER)");
    db.run("INSERT INTO probe VALUES (1)");
    const count = db.exec("SELECT COUNT(*) FROM probe")[0].values[0][0];
    db.close();
    self.postMessage({ status: "PASS", keys: Object.keys(mod), count });
  } catch (error) {
    self.postMessage({ status: "FAIL", name: error?.name, message: error?.message });
  }
});