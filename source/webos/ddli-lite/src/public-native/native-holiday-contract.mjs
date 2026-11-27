// Native iTab uses holiday as a date fallback when start/end are absent.
// Preserve those rows intact; never synthesize a date range at the bridge.
export function validNativeHolidays(rows) {
  if (!Array.isArray(rows) || rows.length > 90) return false
  return rows.every(row => {
    if (!row || typeof row.name !== 'string' || row.name.length > 150) return false
    if (row.start === undefined) {
      if (!Number.isSafeInteger(row.year) || row.year < 2000 || row.year > 2099 ||
          typeof row.holiday !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(row.holiday))
        return false
      const date = new Date(row.holiday + 'T00:00:00Z')
      if (!Number.isFinite(date.valueOf()) || date.getUTCFullYear() !== row.year ||
          date.toISOString().slice(0,10) !== row.holiday) return false
    } else if (typeof row.start !== 'string' && !Number.isFinite(row.start)) return false
    if (row.end !== undefined && typeof row.end !== 'string' && !Number.isFinite(row.end)) return false
    return true
  })
}
