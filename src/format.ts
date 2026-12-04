import { format } from 'd3'

const whole = format(',.0f')

export const dollars = (v: number) => `$${whole(Math.round(v))}`
export const kwh = (v: number) => whole(v)
// Class totals, in the unit that suits the largest figure on screen.
export const big = (v: number, reference: number) =>
  reference >= 1e9 ? `${(v / 1e9).toFixed(2)} billion` : reference >= 1e6 ? `${(v / 1e6).toFixed(1)} million` : whole(v)
export const cents = (rate: number) => `${(rate * 100).toFixed(1)}¢`
export const percent = (share: number) => `${Math.round(share * 100)}%`
// 1 million, 960k, 10k: short enough to keep headings tidy. Counts come from customers ÷ homes
// × homes, so they can land a hair under a round number (999,999.99); round first, and use
// the 'r' format, which never switches to exponent notation the way the default does (1e+3k).
const short = format('.3~r')
export const customerCount = (n: number) => {
  const v = Math.round(n)
  if (v >= 999_500) return `${short(v / 1_000_000)} million`
  if (v >= 1_000) return `${short(v / 1_000)}k`
  return whole(v)
}

// Electricity, delivery and overpayment colors match the heat pump rates deck.
export const COLORS = {
  midnight: '#023047',
  electricity: '#ffc82c',
  delivery: '#5bb4e5',
  deliveryText: '#2b7fb0',
  over: '#f37053',
  overText: '#d2492a',
  fairShare: '#e9b10f',
  // The default rate echoes the bill bars: a faded delivery blue for the per-kWh part and a
  // faded midnight, kept blue rather than gray, for the fixed charge.
  band: '#e4f2fa',
  fixedBand: '#d0deea',
  // The heat pump rate is pistachio, from the heat pump house icon, to set it apart from the
  // default rate's blues: an edge, a lighter fixed-charge fill and a pale band.
  hpEdge: '#b8c26f',
  hpFixed: '#e1e6c3',
  hpBand: '#f2f4e3',
  hpEnrolled: '#e6ebcb', // behind auto-enrolled homes: a step deeper than the band
  hpDefaultWash: '#fafaf8', // behind heat pump homes on the default rate: barely there, just enough to group them
  underBox: '#e5f3fb', // the underpayment box's pale blue, made opaque
  text: '#333333',
  muted: '#8a8b8f',
  rule: '#d8d8d8',
}
