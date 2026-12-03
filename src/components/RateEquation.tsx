import type { ReactNode } from 'react'
import type { RateClass } from '../model'
import { big, cents, kwh } from '../format'

type Props = {
  name: string
  tone: 'default' | 'hp'
  rateClass: RateClass
  revenueLabel: string
  scale: number // customers each home stands in for
  revenueReference: number
  kwhReference: number
  note?: ReactNode
}

// Revenue requirement ÷ kWh = rate, for one rate class.
export const RateEquation = ({ name, tone, rateClass, revenueLabel, scale, revenueReference, kwhReference, note }: Props) => {
  const empty = rateClass.homes === 0
  return (
    <div className={`equation ${tone} ${empty ? 'empty' : ''}`}>
      <div className="equation-name">{name}</div>
      <Term value={empty ? '–' : `$${big(rateClass.volumetricRevenue * scale, revenueReference)}`} label={revenueLabel} />
      <span className="operator">÷</span>
      <Term value={empty ? '–' : `${big(rateClass.kwh * scale, kwhReference)} kWh`} label={`used by ${kwh(rateClass.homes * scale)} customers`} />
      <span className="operator">=</span>
      <Term value={empty || rateClass.rate === null ? '–' : cents(rateClass.rate)} label="per kWh" big />
      {note && <div className="equation-note">{note}</div>}
    </div>
  )
}

const Term = ({ value, label, big }: { value: string; label: string; big?: boolean }) => (
  <div className={`term ${big ? 'big' : ''}`}>
    <div className="term-value">{value}</div>
    <div className="term-label">{label}</div>
  </div>
)
