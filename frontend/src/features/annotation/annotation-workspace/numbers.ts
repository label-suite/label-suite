/** Numbers as the workspace writes them (design/system/brand.md: a comma between thousands). */
const COUNT = new Intl.NumberFormat("en-US");

/**
 * A count or a position, the same in both languages: 1,248.
 *
 * @param value A whole number.
 */
export function countText(value: number): string {
  return COUNT.format(value);
}
