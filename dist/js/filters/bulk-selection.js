// Keeps the user's market checkbox selection stable across every match in a bulk run.
export function applyBulkRefCheckSnapshot(checkboxes, selectedIds) {
  if (!Array.isArray(selectedIds)) return false;
  const selected = new Set(selectedIds);
  for (const checkbox of checkboxes) checkbox.checked = selected.has(checkbox.id);
  return true;
}
