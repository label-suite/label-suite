/**
 * The first characters of `JSON.stringify(value, null, 2)` without ever
 * building the whole text (task-new-output-settings design D4). A preview
 * needs 500 characters of a value that may be hundreds of megabytes of
 * nested JSON; serializing it whole could exhaust the Worker's memory on a
 * file step one reads fine. The writer stops as soon as it holds one
 * character more than asked for, which is how it knows the text was cut.
 * Only JSON values occur (the record came from `JSON.parse`).
 */

/** Thrown inside the walk once enough has been written. */
class Full extends Error {}

/** Collects at most `limit` characters. */
class Writer {
  private text = "";

  constructor(private readonly limit: number) {}

  write(piece: string): void {
    this.text += piece.slice(0, this.limit - this.text.length);
    if (this.text.length >= this.limit) throw new Full();
  }

  result(): string {
    return this.text;
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A string literal, escaping only the head the writer can still take. */
function writeString(writer: Writer, text: string, room: number): void {
  // Each character escapes to at most six; a little more than the room is enough.
  let head = text.slice(0, room + 1);
  if (/[\uD800-\uDBFF]$/.test(head) && head.length < text.length) head = text.slice(0, room + 2);
  const literal = JSON.stringify(head);
  writer.write(head.length < text.length ? literal.slice(0, -1) : literal);
  if (head.length < text.length) writer.write(text.slice(head.length, head.length + room));
}

function writeValue(writer: Writer, value: unknown, indent: string, room: number): void {
  if (typeof value === "string") {
    writeString(writer, value, room);
    return;
  }
  if (typeof value === "number") {
    writer.write(Number.isFinite(value) ? String(value) : "null");
    return;
  }
  if (typeof value === "boolean") {
    writer.write(String(value));
    return;
  }
  if (Array.isArray(value)) {
    writeArray(writer, value, indent, room);
    return;
  }
  if (isRecord(value)) {
    writeObject(writer, value, indent, room);
    return;
  }
  writer.write("null");
}

function writeArray(writer: Writer, items: readonly unknown[], indent: string, room: number): void {
  if (items.length === 0) {
    writer.write("[]");
    return;
  }
  const inner = `${indent}  `;
  writer.write("[\n");
  items.forEach((item, index) => {
    writer.write(index === 0 ? inner : `,\n${inner}`);
    writeValue(writer, item === undefined ? null : item, inner, room);
  });
  writer.write(`\n${indent}]`);
}

/**
 * An object, entry by entry in JSON.stringify's order (own enumerable keys,
 * as `for...in` visits them on a parsed object), skipping undefined values.
 * No entries array of [key, value] pairs is built and nothing is filtered up
 * front, so writing stops as soon as the writer is full. `for...in` still
 * makes the engine list the own keys internally: one more array of
 * references the length of the object, a constant factor against an object
 * `JSON.parse` already holds in memory with every key and value.
 */
function writeObject(
  writer: Writer,
  value: Readonly<Record<string, unknown>>,
  indent: string,
  room: number,
): void {
  const inner = `${indent}  `;
  let written = 0;
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue;
    const item = value[key];
    if (item === undefined) continue;
    writer.write(written === 0 ? `{\n${inner}` : `,\n${inner}`);
    written += 1;
    writeString(writer, key, room);
    writer.write(": ");
    writeValue(writer, item, inner, room);
  }
  writer.write(written === 0 ? "{}" : `\n${indent}}`);
}

/** The head of a value's indented JSON: at most `max` characters, and whether more followed. */
export function boundedJson(value: unknown, max: number): { text: string; truncated: boolean } {
  const writer = new Writer(max + 1);
  try {
    writeValue(writer, value, "", max + 1);
  } catch (error) {
    if (!(error instanceof Full)) throw error;
    return { text: writer.result(), truncated: true };
  }
  return { text: writer.result(), truncated: false };
}
