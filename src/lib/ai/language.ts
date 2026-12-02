/** Language instruction for prompts. */
export function languageName(locale: string): string {
  return locale === "pt-BR" ? "Brazilian Portuguese" : "English";
}
