/** Orca writes UTC, as `YYYY-MM-DD HH:MM:SS` in its database and as ISO on the wire. */
export function parseTime(text: string): number {
  const at = Date.parse(/[zZ]$/.test(text) ? text : `${text.replace(' ', 'T')}Z`)
  if (Number.isNaN(at)) throw new Error(`not a time: ${text}`)
  return at
}
