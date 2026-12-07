/** First letter of a name for the round avatar. */
export function initial(name: string | null | undefined): string {
  return (name?.trim()[0] ?? "?").toLocaleUpperCase();
}
