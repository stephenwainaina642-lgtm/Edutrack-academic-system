/** An exam's name with its class, so "End of Term 1" for Grade 4 and Grade 5 can be told apart. */
export function examLabel(e: { name: string; classLevel?: { name: string } | null }): string {
  return e.classLevel ? `${e.name} – ${e.classLevel.name}` : e.name;
}
