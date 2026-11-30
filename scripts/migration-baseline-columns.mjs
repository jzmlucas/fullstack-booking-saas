export function getBaselineColumns(sql) {
  const requiredColumns = new Map();
  const tablePattern = /CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\n\);/gi;
  for (const match of sql.matchAll(tablePattern)) {
    const lines = match[2].split('\n');
    const declarationIndent = lines.find((line) => /^\s+[a-z_][a-z0-9_]*\s+/i.test(line))?.match(/^\s*/)?.[0].length;
    const columns = lines.flatMap((line) => {
      // Constraint continuation lines may be indented more deeply than declarations.
      const column = line.match(/^(\s+)([a-z_][a-z0-9_]*)\s+/i);
      if (!column || column[1].length !== declarationIndent
          || /^(?:CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|EXCLUDE|REFERENCES|ON)$/i.test(column[2])) return [];
      return [column[2]];
    });
    if (columns.length) requiredColumns.set(match[1], columns);
  }
  return requiredColumns;
}
