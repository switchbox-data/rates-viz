import { useRef, type PointerEvent, type ReactNode } from 'react'
import { useDimensions } from '../hooks/use-dimensions'
import type { RateClass } from '../model'
import { big, cents, COLORS, dollars, kwh, percent } from '../format'

type Props = {
  name: string
  tone: 'default' | 'hp'
  rateClass: RateClass
  fixedCharge: number // $ a year per customer
  fixedShare: number // 0..1, the setting behind the divider
  onFixedShare: (share: number) => void
  scale: number // customers each home stands in for
  revenueReference: number
  kwhReference: number
  note?: string[] // up to two short lines under the name
}

export const HEIGHT = 80
const BORDER = 5
const NAME_X = 16
const FRACTION_X = 172 // where the per-kWh fraction starts
const FRACTION_W = 176 // width of a fraction line, room for base + added kWh
const STEP = 0.05 // the divider snaps to this

// One rate class's revenue requirement as a bar: the per-kWh share on the left,
// the fixed-charge share on the right, each with the arithmetic that sets its price.
// The divider between them is draggable.
export const RateBar = (props: Props) => {
  const ref = useRef<HTMLDivElement>(null)
  const { width } = useDimensions(ref)
  return (
    <div ref={ref} className={`rate-bar ${props.tone}`} style={{ height: HEIGHT }}>
      {width > 0 && <Bar width={width} {...props} />}
    </div>
  )
}

const Bar = ({ width, name, tone, rateClass, fixedCharge, fixedShare, onFixedShare, scale, revenueReference, kwhReference, note }: Props & { width: number }) => {
  const empty = rateClass.homes === 0
  const fixedRevenue = rateClass.revenue - rateClass.volumetricRevenue
  // What the background shows: this class's actual split. The divider is the setting.
  const actualShare = rateClass.revenue > 0 ? fixedRevenue / rateClass.revenue : fixedShare
  const splitX = BORDER + (1 - actualShare) * (width - BORDER)
  const hasFixed = fixedCharge > 0
  const money = (v: number) => (empty ? '–' : `$${big(v * scale, revenueReference)}`)
  const customers = empty ? '–' : `${kwh(rateClass.homes * scale)} customers`
  // kWh as every home's base load plus what heat pumps add, the added part in the bars' yellow:
  // "7.00 + 0.14 billion kWh". Both parts share the larger total's unit.
  const kwhParts = (): ReactNode => {
    if (empty) return '–'
    const added = rateClass.addedKwh * scale
    const total = big(rateClass.kwh * scale, kwhReference)
    if (added < 0.5) return `${total} kWh`
    const [base, unit] = splitUnit(big((rateClass.kwh - rateClass.addedKwh) * scale, kwhReference))
    const [extra] = splitUnit(big(added, kwhReference))
    return (
      <>
        {base}
        <tspan className="bar-added"> + {extra}</tspan>
        {unit ? ` ${unit}` : ''} kWh
      </>
    )
  }
  const accent = tone === 'hp' ? COLORS.deliveryText : COLORS.midnight

  const svgRef = useRef<SVGSVGElement>(null)
  const dragging = useRef(false)
  const shareAt = (event: PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect()
    const x = (event.clientX - rect.left - BORDER) / (rect.width - BORDER)
    const share = Math.round((1 - x) / STEP) * STEP
    return Math.max(0, Math.min(1, share))
  }
  const start = (event: PointerEvent) => {
    dragging.current = true
    svgRef.current!.setPointerCapture(event.pointerId)
    onFixedShare(shareAt(event))
  }
  const move = (event: PointerEvent) => {
    if (!dragging.current) return
    const share = shareAt(event)
    if (Math.abs(share - fixedShare) > 1e-9) onFixedShare(share)
  }
  const stop = () => {
    dragging.current = false
  }

  // Right-anchored fixed fraction
  const resultX = width - 16
  const fixedFractionCx = resultX - 78 - 26 - FRACTION_W / 2
  const volResultX = FRACTION_X + FRACTION_W + 30

  return (
    <svg ref={svgRef} width={width} height={HEIGHT} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} style={{ display: 'block' }}>
      {/* Revenue requirement: per-kWh share, then fixed-charge share */}
      <rect x={BORDER} width={Math.max(0, splitX - BORDER)} height={HEIGHT} fill={tone === 'hp' ? COLORS.hpBand : COLORS.band} />
      <rect x={splitX} width={Math.max(0, width - splitX)} height={HEIGHT} fill={tone === 'hp' ? COLORS.hpFixed : COLORS.fixedBand} />
      <rect width={BORDER} height={HEIGHT} fill={tone === 'hp' ? COLORS.hpEdge : COLORS.midnight} />

      {/* Name and note */}
      <text x={NAME_X} y={24} className="bar-name" fill={accent}>
        {name}
      </text>
      {note?.map((line, i) => (
        <text key={i} x={NAME_X} y={41 + i * 14} className="bar-note">
          {line}
        </text>
      ))}

      {/* Per-kWh: revenue ÷ kWh = rate */}
      <g className={empty ? 'empty' : ''}>
        <Fraction cx={FRACTION_X + FRACTION_W / 2} top={money(rateClass.volumetricRevenue)} bottom={kwhParts()} />
        <text x={volResultX - 16} y={46} className="bar-operator" textAnchor="middle">
          =
        </text>
        <text x={volResultX} y={47} className="bar-result">
          {empty || rateClass.rate === null ? '–' : cents(rateClass.rate)}
        </text>
        <text x={volResultX} y={62} className="bar-unit">
          per kWh
        </text>
        <text x={FRACTION_X} y={HEIGHT - 8} className="bar-share">
          {empty ? '' : `${percent(1 - actualShare)} collected per kWh`}
        </text>
      </g>

      {/* Fixed charge: revenue ÷ customers = charge */}
      <g className={empty ? 'empty' : ''} style={{ transition: 'opacity 200ms' }} opacity={hasFixed ? 1 : 0}>
        <Fraction cx={fixedFractionCx} top={money(fixedRevenue)} bottom={customers} />
        <text x={resultX - 78 - 10} y={46} className="bar-operator" textAnchor="middle">
          =
        </text>
        <text x={resultX} y={47} className="bar-result" textAnchor="end" fill={COLORS.midnight}>
          {empty ? '–' : dollars(fixedCharge)}
        </text>
        <text x={resultX} y={62} className="bar-unit" textAnchor="end">
          a year each
        </text>
      </g>
      <text x={resultX} y={HEIGHT - 8} className="bar-share" textAnchor="end">
        {empty ? '' : hasFixed ? `${percent(actualShare)} through the fixed charge` : 'no fixed charge'}
      </text>

      {/* Divider: the tint boundary, with a tab at the bottom to drag revenue between the two */}
      <g style={{ cursor: 'ew-resize' }} onPointerDown={start}>
        <rect x={splitX - 12} width={24} height={HEIGHT} fill="transparent" />
        <g transform={`translate(${Math.min(Math.max(splitX, BORDER + 8), width - 8)}, ${HEIGHT - 8})`}>
          <rect x={-5} y={-5} width={10} height={10} rx={2} fill="white" stroke={COLORS.midnight} strokeOpacity={0.5} strokeWidth={0.75} />
          <line x1={-1} y1={-2} x2={-1} y2={2} stroke={COLORS.midnight} strokeOpacity={0.5} strokeWidth={0.75} />
          <line x1={1} y1={-2} x2={1} y2={2} stroke={COLORS.midnight} strokeOpacity={0.5} strokeWidth={0.75} />
        </g>
      </g>
    </svg>
  )
}

// "7.00 billion" → ["7.00", "billion"]; plain numbers have no unit.
const splitUnit = (text: string): [string, string] => {
  const match = text.match(/^(.*) (billion|million)$/)
  return match ? [match[1], match[2]] : [text, '']
}

const Fraction = ({ cx, top, bottom }: { cx: number; top: string; bottom: ReactNode }) => (
  <g>
    <text x={cx} y={30} className="bar-numerator" textAnchor="middle">
      {top}
    </text>
    <line x1={cx - FRACTION_W / 2} x2={cx + FRACTION_W / 2} y1={36} y2={36} stroke={COLORS.text} strokeWidth={1} />
    <text x={cx} y={52} className="bar-denominator" textAnchor="middle">
      {bottom}
    </text>
  </g>
)
