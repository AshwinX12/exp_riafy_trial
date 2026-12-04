function capitalizeWord(word: string) {
  return word.replace(/^\p{Ll}(?=[^\p{Lu}]*$)/u, (letter) => letter.toLocaleUpperCase('en-IN'))
}

export function formatName(value: string, previous?: string) {
  return value === previous ? value : value.trim().split(/\s+/u).map(capitalizeWord).join(' ')
}

export function formatTitle(value: string, previous?: string) {
  return value === previous ? value : value.trim().replace(/^\S+/u, capitalizeWord)
}
