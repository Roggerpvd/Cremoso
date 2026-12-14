// Las bebidas piden elegir «Con azúcar», «Azúcar medio» o «Sin azúcar» antes de entrar al pedido.
// La elección viaja en la observación de cada línea, así llega a cocina y a las cuentas sin cambiar la base de datos.
export const SUGAR_OPTIONS = ['Con azúcar', 'Azúcar medio', 'Sin azúcar'] as const
export type Sugar = (typeof SUGAR_OPTIONS)[number]

/** Cualquier categoría cuyo nombre contenga «bebida» (Bebidas, Bebidas frías, BEBIDAS CALIENTES…). */
export const asksSugar = (categories: { id: string; name: string }[], categoryId: string) =>
  categories.some((c) => c.id === categoryId && c.name.toLowerCase().includes('bebida'))

const SEP = ' · '

/** «Sin azúcar · poco hielo» → { sugar: 'Sin azúcar', rest: 'poco hielo' } */
export function splitSugar(notes: string): { sugar: Sugar | null; rest: string } {
  const sugar = SUGAR_OPTIONS.find((o) => notes === o || notes.startsWith(o + SEP)) ?? null
  return { sugar, rest: sugar ? notes.slice(sugar.length + SEP.length) : notes }
}

export function joinSugar(sugar: Sugar | null | undefined, rest: string): string {
  return [sugar, rest.trim()].filter(Boolean).join(SEP).slice(0, 200)
}

/** Identifica una línea del pedido: el mismo producto puede ir una vez con azúcar y otra sin. */
export const lineKey = (productId: string, sugar: Sugar | null | undefined) => (sugar ? `${productId}|${sugar}` : productId)
