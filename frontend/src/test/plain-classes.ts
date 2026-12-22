/**
 * The classes of `element` matching `pattern` that apply in every state: names
 * with a variant prefix (`hover:`, `md:`) are left out, a `:` inside
 * parentheses is not one. Comparing the whole list, instead of looking for one
 * class, also catches a second class that sets the same property.
 */
export function plainClasses(element: Element, pattern: RegExp): string[] {
  return [...element.classList]
    .filter((name) => !/^[a-z0-9-]+:/.test(name) && pattern.test(name))
    .sort();
}
