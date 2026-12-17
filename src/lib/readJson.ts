/**
 * Reads a fetch Response as JSON. If the server sent a web page instead (hosting error, expired Odoo trial,
 * cold start), throws a readable message instead of "Unexpected token '<' ... is not valid JSON".
 */
export async function readJson<T = any>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      `The server returned an unexpected response (HTTP ${response.status}) instead of data. ` +
        `The service may be restarting or temporarily unavailable. Please try again in a minute.`,
    );
  }
}
