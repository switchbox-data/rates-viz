import { format } from 'd3'

const whole = format(',.0f')

export const dollars = (v: number) => `$${whole(Math.round(v))}`
export const kwh = (v: number) => whole(v)
// Class totals, in the unit that suits the largest figure on screen.
export const big = (v: number, reference: number) =>
  reference >= 1e9 ? `${(v / 1e9).toFixed(2)} billion` : reference >= 1e6 ? `${(v / 1e6).toFixed(1)} million` : whole(v)
export const cents = (rate: number) => `${(rate * 100).toFixed(1)}¢`
export const percent = (share: number) => `${Math.round(share * 100)}%`

// Electricity, delivery and overpayment colors match the heat pump rates deck.
export const COLORS = {
  midnight: '#023047',
  electricity: '#ffc82c',
  delivery: '#5bb4e5',
  deliveryText: '#2b7fb0',
  over: '#f37053',
  overText: '#d2492a',
  fairShare: '#e9b10f',
  band: '#e8f5f9',
  text: '#333333',
  muted: '#8a8b8f',
  rule: '#d8d8d8',
}
