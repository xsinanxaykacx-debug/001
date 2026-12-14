import test from "node:test";
import assert from "node:assert/strict";
import { applyBulkRefCheckSnapshot } from "../dist/js/filters/bulk-selection.js";

test("bulk analysis restores only the manually selected markets", () => {
  const boxes = [{id:"chk_KGVar",checked:false},{id:"chk_KGYok",checked:false},{id:"chk_IYMS11",checked:true}];
  assert.equal(applyBulkRefCheckSnapshot(boxes,["chk_KGVar","chk_KGYok"]),true);
  assert.deepEqual(boxes.map(box=>box.checked),[true,true,false]);
});

test("empty manual selection remains empty and does not fall back to saved preset", () => {
  const boxes = [{id:"chk_KGVar",checked:true},{id:"chk_IYMS11",checked:true}];
  assert.equal(applyBulkRefCheckSnapshot(boxes,[]),true);
  assert.deepEqual(boxes.map(box=>box.checked),[false,false]);
});

test("missing snapshot leaves checkboxes untouched", () => {
  const boxes = [{id:"chk_KGVar",checked:true}];
  assert.equal(applyBulkRefCheckSnapshot(boxes,null),false);
  assert.equal(boxes[0].checked,true);
});
