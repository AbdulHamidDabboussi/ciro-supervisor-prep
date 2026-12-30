// Prices are a hypothesis to test, not a decision.
export interface Product {
  id: string
  name: string
  cents: number
  days: number
  exams: string[]
}
export const PRODUCTS: Product[] = [
  { id: 'retail-120', name: 'Retail Securities pass', cents: 5900, days: 120, exams: ['retail-securities'] },
]
export const productById = (id: string) => PRODUCTS.find((p) => p.id === id)
export const productFor = (exam: string) => PRODUCTS.find((p) => p.exams.includes(exam))
export const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`
