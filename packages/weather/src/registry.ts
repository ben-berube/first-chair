/** Index of the bracket that closes the one at `open`, skipping brackets inside strings. */
function matchingBracket(text: string, open: number): number {
  const pairs: Record<string, string> = { "{": "}", "[": "]" };
  const stack: string[] = [];
  let inString = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch in pairs) stack.push(pairs[ch]!);
    else if (ch === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return i;
    }
  }
  throw new Error(`unbalanced bracket at ${open} in registry JSON`);
}

/**
 * Sets one top-level field on one resort in the registry JSON text, leaving the rest of the file
 * byte for byte, so hand formatting survives. Replaces the field's value when present, otherwise
 * appends it as the resort's last field. Run Prettier afterwards to fix indentation.
 */
export function setResortField(text: string, slug: string, key: string, value: unknown): string {
  const slugAt = text.search(new RegExp(`"slug":\\s*"${slug}"`));
  if (slugAt < 0) throw new Error(`resort ${slug} not found in registry JSON`);
  const start = text.lastIndexOf("{", slugAt);
  const end = matchingBracket(text, start);
  const json = JSON.stringify(value);

  // Walk the resort's own fields; nested objects and arrays are skipped whole.
  for (let i = start + 1; i < end; i++) {
    const ch = text[i]!;
    if (ch === "{" || ch === "[") {
      i = matchingBracket(text, i);
    } else if (ch === '"') {
      const close = text.indexOf('"', i + 1);
      const name = text.slice(i + 1, close);
      i = close;
      const valueStart = text.slice(close + 1).search(/[^\s:]/) + close + 1;
      const first = text[valueStart];
      if (name === key) {
        if (first !== "{" && first !== "[") {
          throw new Error(`${slug}.${key} is not an object or array in registry JSON`);
        }
        return text.slice(0, valueStart) + json + text.slice(matchingBracket(text, valueStart) + 1);
      }
      if (first === '"') i = text.indexOf('"', valueStart + 1);
    }
  }

  let last = end - 1;
  while (/\s/.test(text[last]!)) last--;
  return `${text.slice(0, last + 1)},\n"${key}": ${json}${text.slice(last + 1)}`;
}
