/** Local YYYY-MM-DD for booking keys (device calendar). */
export function dateKeyToday() {
  const d = new Date()
  return toDateKey(d)
}

export function dateKeyTomorrow() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return toDateKey(d)
}

export function toDateKey(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function labelForDateKey(key, todayKey, tomorrowKey) {
  if (key === todayKey) return 'Today'
  if (key === tomorrowKey) return 'Tomorrow'
  return key
}
