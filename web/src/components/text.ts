/** Counts Unicode code points the way the server's limits do. */
export function countCharacters(value: string): number {
  return [...value].length;
}
