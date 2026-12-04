import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as d3 from 'd3'
import { motion } from 'motion/react'
import { useDimensions } from '../hooks/use-dimensions'
import { compute, layoutHomes, type Config, type Group, type Home, type Result, type State } from '../model'
import { COLORS, customerCount, dollars, kwh } from '../format'
import homeGas from '../../public/home-gas.svg'
import homeHeatPump from '../../public/home-heat-pump.svg'

type Props = {
  config: Config
  state: State
  result: Result
  before: Result | null // the same moment without mass enrollment, when it has happened
  width: number
  height: number
}

// The left margin only holds tick values and the fair share label; row titles sit above their rows.
const MARGIN = { top: 8, right: 12, bottom: 6, left: 54 }
const SPRING = { type: 'spring', stiffness: 140, damping: 22 } as const
const ICON = { width: 48, height: 44 }
const LABEL_DELAY = 900 // ms of stillness before the direct labels fade back in
const FAIR_TEXT = '#c99400' // the fair share yellow, darkened to read as text

// Rough width of a label, to check it fits in the gap it points into.
const textWidth = (text: string, size = 11) => text.length * size * 0.56

// True once `key` has stopped changing for LABEL_DELAY ms. Labels hide while the chart moves.
const useSettled = (key: string) => {
  const [settledKey, setSettledKey] = useState<string | null>(null)
  useEffect(() => {
    const timer = setTimeout(() => setSettledKey(key), LABEL_DELAY)
    return () => clearTimeout(timer)
  }, [key])
  return settledKey === key
}

export const ResponsiveHouseholds = (props: Omit<Props, 'width' | 'height'>) => {
  const ref = useRef<HTMLDivElement>(null)
  const size = useDimensions(ref)
  return (
    <div ref={ref} style={{ position: 'absolute', inset: 0 }}>
      <Households width={size.width} height={size.height} {...props} />
    </div>
  )
}

const Households = ({ config, state, result, before, width, height }: Props) => {
  const settled = useSettled(JSON.stringify([config, state, width, height]))
  if (width === 0 || height === 0) return null

  const boundsWidth = width - MARGIN.left - MARGIN.right
  const boundsHeight = height - MARGIN.top - MARGIN.bottom
  const N = config.homes
  const homes = layoutHomes(config, state)
  const hpRateOffered = state.hpRateAt !== null

  // Narrower gaps when homes are many, so the bars read as bars rather than stripes.
  const xScale = d3.scaleBand<number>().domain(d3.range(N)).range([0, boundsWidth]).padding(N > 40 ? 0.14 : 0.24)
  const band = xScale.bandwidth()
  const step = xScale.step()
  const slotX = (slot: number) => xScale(slot) ?? 0

  // Rows, top to bottom: customers on each rate (two lines) over the homes, kWh, bills.
  const headerH = 40
  const titleGap = 16 // from a row title's baseline down to its row
  const rowGap = 36 // from the bottom of one row to the next row's title
  const billTitleGap = 56 // the bill title sits further from the kWh row, closer to its bars
  const labelRoom = 40 // above the tallest bill bar, for its label
  const iconSize = Math.min(step * 0.98, 68, boundsHeight * 0.19) // smaller when the chart is short
  const homesTop = headerH + 6
  const kwhTop = homesTop + iconSize + rowGap + 18 + titleGap
  // kWh and bills share one plot height: the heat pump home's kWh reaches as high as its
  // bill would at the starting rate, so the two rows read on the same footing.
  const plotH = Math.max(40, (boundsHeight - kwhTop - billTitleGap - 6 - labelRoom) / 2)
  const kwhH = plotH
  const billTitleY = kwhTop + kwhH + billTitleGap
  const billTop = billTitleY + 6
  const billH = labelRoom + plotH

  const kwhScale = d3.scaleLinear().domain([0, config.kwhAfter]).range([kwhH, 0])
  // The scale tops out at a heat pump bill under an all-volumetric starting rate, so
  // bar heights don't change when revenue moves into the fixed charge.
  const maxBill = Math.max(config.startRate * config.kwhAfter, result.fairShare)
  const billScale = d3.scaleLinear().domain([0, maxBill]).range([billH, labelRoom])

  // Dashed marks: where a bill came from (heat pump homes at the starting rate, or
  // on the default rate) and where it is headed (fossil homes once everyone on the
  // default rate has a heat pump).
  const reference = before ?? result
  const end = compute(config, { ...state, adopted: N })
  const destination =
    end.defaultClass.rate === null ? null : result.fixedCharge + end.defaultClass.rate * config.kwhBefore
  const ghostFor = (home: Home): number | null => {
    if (!config.showGhosts) return null
    if (home.group === 'hpDefault') {
      return hpRateOffered ? null : result.fixedCharge + (1 - config.fixedShare) * config.startRate * config.kwhAfter
    }
    if (home.group === 'hpRate') return reference.bills.hpDefault
    if (before) return before.bills.fossil
    // Nothing is pulling fossil bills down until a heat pump home is on the default rate.
    return result.counts.hpDefault > 0 ? destination : null
  }

  // Where each group's bars run, left to right: heat pump homes on the default rate, fossil, heat pump rate.
  const spans = Object.fromEntries(
    (['hpDefault', 'fossil', 'hpRate'] as Group[]).flatMap((group) => {
      const slots = homes.filter((h) => h.group === group).map((h) => h.slot)
      if (slots.length === 0) return []
      const lo = d3.min(slots)!
      const hi = d3.max(slots)!
      return [[group, { group, lo, hi, x0: slotX(lo), x1: slotX(hi) + band }]]
    }),
  ) as Partial<Record<Group, Span>>

  const annotations = layoutAnnotations({
    spans,
    result,
    N,
    slotX,
    band,
    boundsWidth,
    homesY: homesTop + iconSize,
    kwhTop,
    kwhBase: kwhTop + kwhScale(config.kwhBefore),
    kwhTopY: kwhTop + kwhScale(config.kwhAfter),
    billTop,
    billScale,
    labelRoom,
  })

  // Labels for the bill's parts sit in the left margin like axis labels, against the fossil bar.
  const fairY = billTop + billScale(result.fairShare)
  const fixedCharge = result.fixedCharges.fossil
  const fixedY = billTop + billScale(Math.min(fixedCharge, result.fairShare))
  const zeroY = billTop + billScale(0)
  const hasFixed = fixedCharge > 0.5
  const deliveryLines = hasFixed ? ['Per-kWh', 'charge'] : ['Delivery', 'bill']
  const deliveryY = Math.max(fairY + 18, (fairY + fixedY) / 2 - 3)
  const fixedLines = zeroY - fixedY > 26 ? ['Fixed', 'charge'] : ['Fixed']
  const fixedLabelY = Math.max(deliveryY + 26, (fixedY + zeroY) / 2 - (fixedLines.length - 1) * 5.5)

  const hpRateCount = result.counts.hpRate
  const bandX = hpRateCount > 0 ? slotX(N - hpRateCount) - (step - band) / 2 : boundsWidth
  const perHome = config.customers / N
  // Auto-enrolled homes sit at the left of the heat pump rate band, on a slightly deeper green.
  const enrolledCount = homes.filter((h) => h.existing && h.group === 'hpRate').length
  const bandW = Math.max(0, boundsWidth - bandX + 6)
  const hpDefaultCount = result.counts.hpDefault
  const hpDefaultW =
    hpDefaultCount === 0 ? 0 : hpDefaultCount >= N ? boundsWidth + 12 : slotX(hpDefaultCount) - (step - band) / 2 + 6
  // When every home on the heat pump rate was auto-enrolled, the deeper green fills the band.
  const allEnrolled = enrolledCount > 0 && enrolledCount === hpRateCount
  const enrolledW = allEnrolled ? bandW : enrolledCount * step

  return (
    <svg width={width} height={height} style={{ display: 'block', overflow: 'visible' }}>
      <g transform={`translate(${MARGIN.left}, ${MARGIN.top})`}>
        {/* Heat pump homes on the default rate: a wash so faint it mostly registers as grouping.
            It starts below the rate heading, since that heading covers fossil homes too. */}
        <motion.rect
          initial={false}
          animate={{ width: hpDefaultW, opacity: hpDefaultW > 0 ? 1 : 0 }}
          transition={SPRING}
          x={-6}
          y={homesTop - 8}
          height={boundsHeight - homesTop + 8}
          rx={6}
          fill={COLORS.hpDefaultWash}
        />
        {/* Heat pump rate band */}
        <motion.rect
          initial={false}
          animate={{ x: bandX, width: bandW, opacity: hpRateCount > 0 ? 1 : 0 }}
          transition={SPRING}
          y={0}
          height={boundsHeight}
          rx={6}
          fill={COLORS.hpBand}
        />
        {/* Rounded on the left with the band, square where it meets the newer adopters */}
        <motion.rect
          initial={false}
          animate={{ x: bandX, width: allEnrolled ? bandW : Math.min(enrolledW, 12), opacity: enrolledCount > 0 ? 1 : 0 }}
          transition={SPRING}
          y={0}
          height={boundsHeight}
          rx={6}
          fill={COLORS.hpEnrolled}
        />
        <motion.rect
          initial={false}
          animate={{ x: bandX + 6, width: allEnrolled ? 0 : Math.max(0, enrolledW - 6), opacity: enrolledCount > 0 ? 1 : 0 }}
          transition={SPRING}
          y={0}
          height={boundsHeight}
          fill={COLORS.hpEnrolled}
        />

        {/* The auto-enrolled cohort, named on its own deeper green and moving with it */}
        <motion.text
          initial={false}
          animate={{ x: bandX + 10, opacity: enrolledCount > 0 ? 1 : 0 }}
          transition={SPRING}
          y={33}
          className="row-sub"
        >
          {customerCount(enrolledCount * perHome)} auto-enrolled
        </motion.text>

        {/* Customers on each rate */}
        {result.defaultClass.homes > 0 && (
          <RateHeading x={0} customers={result.defaultClass.homes * perHome} rate="default rate" perHome={perHome} />
        )}
        {hpRateOffered && hpRateCount > 0 && (
          <RateHeading
            x={boundsWidth}
            anchor="end"
            customers={hpRateCount * perHome}
            rate="heat pump rate"
          />
        )}

        {/* Row titles and reference lines */}
        <RowTitle y={kwhTop - titleGap} title="Electricity use" sub="kWh a year" icon="bolt" />
        <RowTitle y={billTitleY} title="Electric delivery bill" sub="$ a year" icon="bill" />

        <g transform={`translate(0, ${kwhTop})`}>
          {[config.kwhBefore, config.kwhAfter].map((v) => (
            <g key={v} transform={`translate(0, ${kwhScale(v)})`}>
              <line x2={boundsWidth} stroke={COLORS.rule} strokeDasharray="1 4" />
              <text x={-11} dy="0.32em" textAnchor="end" className="tick">
                {kwh(v)}
              </text>
            </g>
          ))}
          <line y1={kwhH} y2={kwhH} x2={boundsWidth} stroke={COLORS.text} />
        </g>

        <g transform={`translate(0, ${billTop})`}>
          <line y1={billH} y2={billH} x2={boundsWidth} stroke={COLORS.text} />
        </g>

        {/* Homes */}
        {homes.map((home) => (
          <HomeColumn
            key={home.id}
            home={home}
            x={slotX(home.slot)}
            band={band}
            iconSize={iconSize}
            homesTop={homesTop}
            kwhTop={kwhTop}
            billTop={billTop}
            kwhScale={kwhScale}
            billScale={billScale}
            kwhBefore={config.kwhBefore}
            kwhAfter={config.kwhAfter}
            bill={result.bills[home.group]}
            fixedCharge={result.fixedCharges[home.group]}
            fairShare={result.fairShare}
            ghost={ghostFor(home)}
          />
        ))}

        {/* Fair share line, drawn over the bars, labeled in the margin like an axis value */}
        <g transform={`translate(0, ${fairY})`}>
          <line x2={boundsWidth} stroke={COLORS.fairShare} strokeWidth={2} strokeDasharray="7 4" />
          <text x={-11} y={-9} textAnchor="end" className="tick strong fair-share" style={{ fill: FAIR_TEXT }}>
            Fair share
          </text>
          <text x={-11} dy="0.32em" textAnchor="end" className="tick">
            {dollars(result.fairShare)}
          </text>
        </g>

        {/* What the bill is made of, pointing into the first bar */}
        <MarginLabel y={deliveryY} lines={deliveryLines} fill={COLORS.deliveryText} />
        {hasFixed && <MarginLabel y={fixedLabelY} lines={fixedLines} fill={COLORS.midnight} />}

        {/* Direct labels: hidden while anything moves, fading back in once it settles */}
        <g
          className="annotations"
          style={{ opacity: settled ? 1 : 0, transition: settled ? 'opacity 700ms ease-in' : 'opacity 120ms' }}
          pointerEvents="none"
        >
          {annotations.map((a) => (
            <g key={a.key}>
              {a.leader && (
                <line x1={a.leader[0]} y1={a.leader[1]} x2={a.leader[2]} y2={a.leader[3]} stroke={a.stroke} strokeWidth={1} />
              )}
              <Boxed box={a.box}>
                <text x={a.x} y={a.y} textAnchor={a.anchor} className="annotation" style={{ fill: a.fill }}>
                  {a.strong && <tspan fontWeight={700}>{a.strong} </tspan>}
                  {a.text}
                  {a.trailing && <tspan fontWeight={700} style={{ fill: 'black' }}>{a.trailing}</tspan>}
                </text>
              </Boxed>
              {a.sub && (
                <text x={a.x} y={a.y + 13} textAnchor={a.anchor} className="annotation-sub">
                  {a.sub}
                </text>
              )}
            </g>
          ))}
        </g>
      </g>
    </svg>
  )
}

// "590,000 customers on DEFAULT RATE", optionally with how many each home stands for beneath.
const RateHeading = (p: {
  x: number
  anchor?: 'start' | 'end'
  customers: number
  rate: string
  perHome?: number
}) => (
  <g transform={`translate(${p.x}, 0)`}>
    <text y={16} textAnchor={p.anchor ?? 'start'} className="row-title">
      {customerCount(p.customers)} customers on <tspan className="rate-name">{p.rate}</tspan>
    </text>
    {p.perHome !== undefined && (
      <text y={33} textAnchor={p.anchor ?? 'start'} className="row-sub">
        Each home is {customerCount(p.perHome)} customers
      </text>
    )}
  </g>
)

const BOLT = 'M10 0 L1 11 H7 L5 20 L15 8 H9 Z'

// A row's title and unit on one line, sitting on baseline y above the row and aligned with its bars.
const RowTitle = ({ y, title, sub, icon, extra }: { y: number; title: string; sub: string; icon?: 'bolt' | 'bill'; extra?: ReactNode }) => (
  <g transform={`translate(0, ${y})`}>
    {/* The icon hangs in the left margin so the title lines up with the bars */}
    {icon === 'bolt' && <path d={BOLT} transform="translate(-16, -13) scale(0.75)" fill={COLORS.electricity} />}
    {icon === 'bill' && (
      <g transform="translate(-18, -13)">
        <rect width={12} height={15} rx={2} fill={COLORS.delivery} />
        <text x={6} y={11.5} textAnchor="middle" className="bill-glyph">
          $
        </text>
      </g>
    )}
    <text className="row-title">
      {title}
      <tspan className="row-sub" dx={8}>
        {sub}
      </tspan>
      {extra}
    </text>
  </g>
)

// The homes from the heat pump rates deck, without the poles and wires: one with
// a gas meter, one with a heat pump's outdoor unit. Both are drawn and cross-faded.
const HomeIcon = ({ heatPump }: { heatPump: boolean }) => (
  <>
    <image
      href={homeGas}
      width={ICON.width}
      height={ICON.height}
      style={{ transition: 'opacity 250ms' }}
      opacity={heatPump ? 0 : 1}
    />
    <image
      href={homeHeatPump}
      width={ICON.width}
      height={ICON.height}
      style={{ transition: 'opacity 250ms' }}
      opacity={heatPump ? 1 : 0}
    />
  </>
)

type ColumnProps = {
  home: Home
  x: number
  band: number
  iconSize: number
  homesTop: number
  kwhTop: number
  billTop: number
  kwhScale: d3.ScaleLinear<number, number>
  billScale: d3.ScaleLinear<number, number>
  kwhBefore: number
  kwhAfter: number
  bill: number
  fixedCharge: number
  fairShare: number
  ghost: number | null
}

const HomeColumn = (p: ColumnProps) => {
  const hasHeatPump = p.home.group !== 'fossil'
  const zeroKwh = p.kwhScale(0)
  const baseY = p.kwhScale(p.kwhBefore)
  const totalY = p.kwhScale(hasHeatPump ? p.kwhAfter : p.kwhBefore)
  const zeroBill = p.billScale(0)
  const fairY = p.billScale(p.fairShare)
  const billY = p.billScale(p.bill)
  const paidY = Math.max(billY, fairY) // top of the part at or below fair share
  const fixedY = p.billScale(Math.min(p.fixedCharge, p.bill)) // the fixed charge sits at the bottom
  const scale = p.iconSize / ICON.width

  return (
    <motion.g initial={false} animate={{ x: p.x }} transition={SPRING}>
      {/* Home */}
      <g transform={`translate(${(p.band - p.iconSize) / 2}, ${p.homesTop}) scale(${scale})`}>
        <HomeIcon heatPump={hasHeatPump} />
      </g>

      {/* Electricity use: the same base load for everyone, plus the heat pump's */}
      <g transform={`translate(0, ${p.kwhTop})`}>
        <rect y={baseY} width={p.band} height={zeroKwh - baseY} fill={COLORS.electricity} fillOpacity={0.45} />
        <motion.rect
          initial={false}
          animate={{ y: totalY, height: baseY - totalY }}
          transition={SPRING}
          width={p.band}
          fill={COLORS.electricity}
        />
      </g>

      {/* Delivery bill against fair share */}
      <g transform={`translate(0, ${p.billTop})`}>
        <motion.rect
          initial={false}
          animate={{ y: paidY, height: Math.max(0, fixedY - paidY) }}
          transition={SPRING}
          width={p.band}
          fill={COLORS.delivery}
        />
        <motion.rect
          initial={false}
          animate={{ y: fixedY, height: zeroBill - fixedY }}
          transition={SPRING}
          width={p.band}
          fill={COLORS.midnight}
        />
        <motion.rect
          initial={false}
          animate={{ y: Math.min(billY, fairY), height: Math.max(0, fairY - billY) }}
          transition={SPRING}
          width={p.band}
          fill={COLORS.over}
        />
        <motion.rect
          initial={false}
          animate={{ y: fairY, height: Math.max(0, billY - fairY) }}
          transition={SPRING}
          width={p.band}
          fill={COLORS.delivery}
          fillOpacity={0.16}
          stroke={COLORS.delivery}
          strokeDasharray="3 2"
          strokeOpacity={billY - fairY > 0.5 ? 1 : 0}
        />
        <motion.line
          initial={false}
          animate={{
            y1: p.billScale(p.ghost ?? p.bill),
            y2: p.billScale(p.ghost ?? p.bill),
            opacity: p.ghost !== null && Math.abs(p.ghost - p.bill) > 0.5 ? 1 : 0,
          }}
          transition={SPRING}
          x1={-2}
          x2={p.band + 2}
          stroke="#9a9a9a"
          strokeWidth={0.6}
          strokeDasharray="3 2"
        />
      </g>
    </motion.g>
  )
}

// Up to two short lines in the left margin, right-aligned, with a tick pointing into the first bar.
const MarginLabel = ({ y, lines, fill }: { y: number; lines: string[]; fill: string }) => (
  <g transform={`translate(0, ${y})`}>
    {lines.map((line, i) => (
      <text key={line} x={-11} y={i * 11} dy="0.32em" textAnchor="end" className="tick strong margin-label" style={{ fill }}>
        {line}
      </text>
    ))}
    <line x1={-8} x2={4} y1={((lines.length - 1) * 11) / 2} y2={((lines.length - 1) * 11) / 2} stroke={fill} />
  </g>
)

type Span = { group: Group; lo: number; hi: number; x0: number; x1: number }

type Annotation = {
  key: string
  x: number
  y: number
  anchor: 'start' | 'end' | 'middle'
  text: string
  sub?: string // a smaller gray line beneath
  box?: boolean // set in a small copy of the underpayment box
  strong?: string
  fill: string
  stroke: string
  leader?: [number, number, number, number] // x1, y1, x2, y2
  trailing?: string // bold, after the text
}

// Places the direct labels in the empty space the bars leave: above the fossil homes' kWh
// and above the fair share line. Each label is dropped when its gap is too narrow to hold it.
const layoutAnnotations = (p: {
  spans: Partial<Record<Group, Span>>
  result: Result
  N: number
  slotX: (slot: number) => number
  band: number
  boundsWidth: number
  homesY: number
  kwhTop: number
  kwhBase: number
  kwhTopY: number
  billTop: number
  billScale: d3.ScaleLinear<number, number>
  labelRoom: number
}): Annotation[] => {
  const out: Annotation[] = []
  const fairY = p.billTop + p.billScale(p.result.fairShare)
  const { spans, result, band, boundsWidth } = p
  const gap = 22 // between neighboring labels

  // Homes: a label under the first heat pump home and the first fossil home. When the
  // second would crowd the first, it moves along to a later home of its kind on the same
  // line; only when none has room does it drop to a second line under its first home.
  const slotsOf = (groups: Group[]) =>
    groups.flatMap((g) => (spans[g] ? d3.range(spans[g].lo, spans[g].hi + 1) : [])).sort((a, b) => a - b)
  const homeLabels = [
    { key: 'homes-hp', slots: slotsOf(['hpDefault', 'hpRate']), text: 'homes with heat pumps', fill: '#7d8a2e' },
    { key: 'homes-fossil', slots: slotsOf(['fossil']), text: 'homes with fossil heating', fill: '#6b6b6b' },
  ]
    .filter((h) => h.slots.length > 0)
    .sort((a, b) => a.slots[0] - b.slots[0])
  const place = (slot: number, w: number) => {
    const cx = p.slotX(slot) + band / 2
    const fitsRight = cx - 3 + w <= boundsWidth
    return { cx, fitsRight, left: fitsRight ? cx - 3 : cx + 3 - w }
  }
  let homesEnd = -Infinity
  for (const h of homeLabels) {
    const w = textWidth(h.text)
    const clear = h.slots.map((slot) => place(slot, w)).find((at) => at.left >= homesEnd + gap)
    const at = clear ?? place(h.slots[0], w)
    const y = p.homesY + 16 + (clear ? 0 : 13)
    homesEnd = at.left + w
    out.push({
      key: h.key,
      x: at.fitsRight ? at.cx - 3 : at.cx + 3,
      y,
      anchor: at.fitsRight ? 'start' : 'end',
      text: h.text,
      fill: h.fill,
      stroke: h.fill,
      leader: [at.cx, p.homesY + 2, at.cx, y - 10],
    })
  }

  // Electricity: the space above the fossil bars, between the heat pump groups on either side.
  // "added by heat pump" points sideways at the dark yellow; "before heat pump" points down at a
  // pale fossil bar. Side by side when the gap is wide; stacked, one over the other, when not.
  const fossil = spans.fossil
  const electricText = '#b88600'
  if (fossil) {
    const lo = fossil.x0
    const hi = spans.hpRate ? spans.hpRate.x0 : boundsWidth
    const added = 'added by heat pump'
    const addedW = textWidth(added)
    const before = 'before heat pump'
    const beforeW = textWidth(before)
    const side = spans.hpDefault && lo + 15 + addedW <= hi ? 'left' : spans.hpRate && hi - 15 - addedW >= lo ? 'right' : null
    const addedAt = (cy: number): Annotation => {
      const style = { key: 'kwh-added', y: cy + 4, text: added, fill: electricText, stroke: COLORS.electricity }
      if (side === 'left') {
        const x0 = spans.hpDefault!.x1
        return { ...style, x: x0 + 15, anchor: 'start', leader: [x0 + 3, cy, x0 + 12, cy] }
      }
      const x1 = spans.hpRate!.x0
      return { ...style, x: x1 - 15, anchor: 'end', leader: [x1 - 12, cy, x1 - 3, cy] }
    }
    // Points down at the first fossil bar whose label fits between from and to.
    const beforeAt = (from: number, to: number): Annotation | null => {
      const slot = d3.range(fossil.lo, fossil.hi + 1).find((s) => p.slotX(s) + band / 2 - 3 >= from)
      if (slot === undefined) return null
      const cx = p.slotX(slot) + band / 2
      if (cx - 3 + beforeW > to) return null
      const y = p.kwhBase - 12
      return { key: 'kwh-before', x: cx - 3, y, anchor: 'start', text: before, fill: electricText, stroke: COLORS.electricity, leader: [cx, y + 4, cx, p.kwhBase - 2] }
    }
    if (side === null) {
      const b = beforeAt(lo, hi)
      if (b) out.push(b)
    } else {
      const besideFrom = side === 'left' ? spans.hpDefault!.x1 + 15 + addedW + gap : lo
      const besideTo = side === 'right' ? spans.hpRate!.x0 - 15 - addedW - gap : hi
      const beside = beforeAt(besideFrom, besideTo)
      const tallEnough = p.kwhBase - p.kwhTopY >= 32
      if (beside || !tallEnough) {
        out.push(addedAt((p.kwhBase + p.kwhTopY) / 2))
        if (beside) out.push(beside)
      } else {
        out.push(addedAt(p.kwhTopY + 9))
        const stacked = beforeAt(lo, hi)
        if (stacked) out.push(stacked)
      }
    }
  }

  // Bills: overpayment beside the coral blocks, underpayment pointing down into the pale boxes.
  const describe = (delta: number) => ({
    strong: dollars(Math.abs(delta)),
    text: delta > 0 ? 'overpayment' : 'underpayment',
    // Underpayment wears its box (pale fill, dashed blue edge) so it doesn't read as the delivery bill's blue.
    fill: delta > 0 ? COLORS.overText : COLORS.midnight,
    stroke: delta > 0 ? COLORS.over : COLORS.delivery,
    box: delta < 0,
  })
  const deltaOf = (g: Group) => result.bills[g] - result.fairShare
  const labelW = (delta: number) => textWidth(`${dollars(Math.abs(delta))} ${delta > 0 ? 'overpayment' : 'underpayment'}`) + (delta < 0 ? 12 : 4)
  const wanted = (['hpDefault', 'fossil', 'hpRate'] as Group[]).filter((g) => spans[g] && Math.abs(deltaOf(g)) >= 0.5)

  // With lift, the side labels rise clear of the labels above the fair share line, so the
  // two no longer need to share one line.
  const billLabels = (lift: boolean): Annotation[] => {
    const labels: Annotation[] = []
    let freeFrom = 0
    let freeTo = boundsWidth
    // Side labels share a line with the labels above the fair share line (their text sits 12px
    // above it), or rise clear of them with lift. The leader runs level into the coral block when
    // the block reaches that high, and angles down to a thinner block's middle when it doesn't.
    const sideY = (g: Group) => {
      const top = p.billTop + p.billScale(result.bills[g])
      const y = fairY - (lift ? 36 : 16)
      return { mid: Math.min(fairY - 1, Math.max(top + 1, y)), y }
    }
    // Coral blocks on the heat pump groups get a label at their side, in the empty space above fair share.
    const left = spans.hpDefault
    if (left && deltaOf('hpDefault') >= 0.5) {
      const d = deltaOf('hpDefault')
      const { mid, y } = sideY('hpDefault')
      const w = labelW(d)
      if (left.x1 + 15 + w <= boundsWidth) {
        labels.push({ key: 'bill-hpDefault', x: left.x1 + 15, y: y + 4, anchor: 'start', ...describe(d), leader: [left.x1 + 3, mid, left.x1 + 12, y] })
        if (!lift) freeFrom = left.x1 + 15 + w + gap
      }
    }
    const right = spans.hpRate
    if (right && deltaOf('hpRate') >= 0.5) {
      const d = deltaOf('hpRate')
      const { mid, y } = sideY('hpRate')
      const w = labelW(d)
      if (right.x0 - 15 - w >= (lift ? 0 : freeFrom)) {
        labels.push({ key: 'bill-hpRate', x: right.x0 - 15, y: y + 4, anchor: 'end', ...describe(d), leader: [right.x0 - 12, y, right.x0 - 3, mid] })
        if (!lift) freeTo = right.x0 - 15 - w - gap
      }
    }
    // Anything else (the fossil homes, or a heat pump group below fair share): a label above
    // the fair share line with a leader down into the box.
    for (const g of ['fossil', 'hpDefault', 'hpRate'] as Group[]) {
      const span = spans[g]
      const d = deltaOf(g)
      if (!span || Math.abs(d) < 0.5 || labels.some((a) => a.key === `bill-${g}`)) continue
      const billY = p.billTop + p.billScale(result.bills[g])
      const midY = (billY + fairY) / 2
      const y = Math.min(billY, fairY) - 12
      const w = labelW(d)
      const slot = d3.range(span.lo, span.hi + 1).find((s) => p.slotX(s) + band / 2 - 3 >= freeFrom)
      if (slot === undefined) continue
      const cx = p.slotX(slot) + band / 2
      if (cx - 3 + w > freeTo) continue
      labels.push({ key: `bill-${g}`, x: cx - 3, y, anchor: 'start', ...describe(d), leader: [cx, y + 4, cx, Math.max(midY, y + 8)] })
      freeFrom = cx - 3 + w + gap
    }
    return labels
  }
  const flat = billLabels(false)
  out.push(...(flat.length < wanted.length ? billLabels(true) : flat))

  // Totals: one per group, in a row above the tallest a bill can be, centered over the group:
  // "Annual bill: $1,400" with who pays it in gray beneath. Shortened to the amount alone
  // when the full label would crowd its neighbor.
  const WHO: Record<Group, string> = {
    hpDefault: 'heat pump, default rate',
    fossil: 'fossil heat, default rate',
    hpRate: 'heat pump, heat pump rate',
  }
  let totalsEnd = -Infinity
  const totalsY = p.billTop + p.labelRoom - 24
  for (const g of ['hpDefault', 'fossil', 'hpRate'] as Group[]) {
    const span = spans[g]
    if (!span) continue
    const amount = dollars(result.bills[g])
    const center = (span.x0 + span.x1) / 2
    for (const [text, sub] of [['Annual bill: ', WHO[g]], ['', undefined]] as const) {
      const w = Math.max(textWidth(text + amount), sub ? textWidth(sub, 10) : 0)
      const x = Math.max(w / 2, Math.min(boundsWidth - w / 2, center))
      if (x - w / 2 < totalsEnd + gap) continue
      out.push({ key: `total-${g}`, x, y: totalsY, anchor: 'middle', text, trailing: amount, sub, fill: '#4d4d4d', stroke: 'none' })
      totalsEnd = x + w / 2
      break
    }
  }

  return out
}

// Draws the underpayment box behind a label: measured after layout, so it fits the text exactly.
const Boxed = ({ box, children }: { box?: boolean; children: ReactNode }) => {
  const ref = useRef<SVGGElement>(null)
  const [bounds, setBounds] = useState<DOMRect | null>(null)
  useLayoutEffect(() => {
    if (!box || !ref.current) return
    const next = ref.current.getBBox()
    setBounds((prev) =>
      prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height ? prev : next,
    )
  })
  if (!box) return <>{children}</>
  return (
    <>
      {bounds && (
        <rect
          x={bounds.x - 4}
          y={bounds.y - 1}
          width={bounds.width + 8}
          height={bounds.height + 2}
          fill={COLORS.underBox}
          stroke={COLORS.delivery}
          strokeWidth={1}
          strokeDasharray="3 2"
        />
      )}
      <g ref={ref}>{children}</g>
    </>
  )
}
