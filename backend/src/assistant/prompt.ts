/**
 * Escapes text placed inside the XML-like tags of a prompt, so a customer
 * message or an article can't close its tag and pose as instructions.
 */
export function escapeForPrompt(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** <tag a="1">text</tag>, with attributes and text escaped. */
export function tag(
  name: string,
  attributes: Record<string, string | number>,
  text: string,
): string {
  const attrs = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escapeForPrompt(String(value))}"`)
    .join('');
  return `<${name}${attrs}>\n${escapeForPrompt(text)}\n</${name}>`;
}
