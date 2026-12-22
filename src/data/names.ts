/** What to call the computer's owner, from their login name; null when there is none. */
export function ownerName(username: () => string): string | null {
  try {
    const [first, ...rest] = username().trim()
    return first ? first.toUpperCase() + rest.join('') : null
  } catch {
    // The system may have no entry for the user.
    return null
  }
}

/** "Fern (Alpha)" is shown as "Fern". */
export function displayName(name: string): string {
  return name.replace(/\s*(?:（[^（）]*）|\([^()]*\))\s*$/, '').trim() || name.trim()
}
