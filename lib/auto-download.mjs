export function downloadCandidates(rows) {
  return rows.filter(row =>
    row.height > 0 && row.height <= 720 && !row.silent &&
    row.mode.startsWith("v:") && (!row.bytes || row.bytes <= 128 * 1024 * 1024)
  ).sort((a, b) => b.height - a.height);
}
