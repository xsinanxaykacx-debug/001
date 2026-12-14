import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {};
globalThis.alert = message => { throw new Error(String(message)); };
const bulletin = await import("../dist/js/mackolik/bulletin.js?xlsx-regression=20261211");

test("bulk XLSX export keeps both workbook sheets and writes the existing EXORStorage path", async () => {
  const workbook = { sheets: [] };
  let writtenPath = "";
  let writtenBlob = null;
  let savedStatus = "";
  globalThis.XLSX = {
    utils: {
      aoa_to_sheet: data => ({ data }),
      encode_range: range => "A1:U" + (range.e.r + 1),
      encode_cell: cell => "C" + (cell.r + 1),
      book_new: () => workbook,
      book_append_sheet: (wb, sheet, name) => wb.sheets.push({ sheet, name })
    },
    write: (wb, options) => {
      assert.equal(options.bookType, "xlsx");
      assert.equal(options.type, "array");
      return new Uint8Array([0x50, 0x4B, 0x03, 0x04]);
    }
  };
  globalThis.EXORStorage = {
    ready: true,
    writeBlob: async (filePath, blob) => {
      writtenPath = filePath;
      writtenBlob = blob;
      return true;
    },
    status: message => { savedStatus = message; }
  };
  bulletin.setMackolikTopluAnalizSonuclari([{
    failed: true,
    match: { date: "2026-12-11", time: "20:00", league: "Test Lig", home: "Ev", away: "Dep" },
    reason: "Test analizi"
  }]);
  bulletin.mackolikTopluXlsxIndir();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(writtenPath, /^KAYITLAR\/EXCEL\/toplu_mac_analizi_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3}\.xlsx$/);
  assert.equal(writtenBlob.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.deepEqual(workbook.sheets.map(item => item.name), ["Toplu Analiz", "Açıklamalar"]);
  assert.match(savedStatus, /^Excel kaydedildi:/);
});
