/** The preview's little server; `url` ends in a slash. */
export function serve(port?: number): Promise<{ readonly url: string; close(): void }>
