import { useRef } from 'react'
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
  const rowGap = 30 // from the bottom of one row to the next row's title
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
    if (home.group === 'hpDefault') {
      return hpRateOffered ? null : result.fixedCharge + (1 - config.fixedShare) * config.startRate * config.kwhAfter
    }
    if (home.group === 'hpRate') return reference.bills.hpDefault
    if (before) return before.bills.fossil
    // Nothing is pulling fossil bills down until a heat pump home is on the default rate.
    return result.counts.hpDefault > 0 ? destination : null
  }

  const groups = (['hpDefault', 'fossil', 'hpRate'] as Group[])
    .map((group) => {
      const members = homes.filter((h) => h.group === group)
      if (members.length === 0) return null
      const slots = members.map((h) => h.slot)
      const lo = d3.min(slots)!
      const hi = d3.max(slots)!
      const bill = result.bills[group]
      // Sit above the bar, or above the dashed reference when that is too close to clear.
      const barY = billScale(Math.max(bill, result.fairShare))
      const ghost = ghostFor(members[0])
      const ghostY = ghost === null ? barY : billScale(ghost)
      return {
        group,
        center: (slotX(lo) + slotX(hi) + band) / 2,
        bill,
        delta: bill - result.fairShare,
        top: ghostY < barY && barY - ghostY < (Math.abs(bill - result.fairShare) >= 0.5 ? 44 : 28) ? ghostY : barY,
      }
    })
    .filter((g) => g !== null)

  const hpRateCount = result.counts.hpRate
  const bandX = hpRateCount > 0 ? slotX(N - hpRateCount) - (step - band) / 2 : boundsWidth
  const perHome = config.customers / N
  // Auto-enrolled homes sit at the left of the heat pump rate band, on a slightly deeper green.
  const enrolledCount = homes.filter((h) => h.existing && h.group === 'hpRate').length
  const bandW = Math.max(0, boundsWidth - bandX + 6)
  // When every home on the heat pump rate was auto-enrolled, the deeper green fills the band.
  const allEnrolled = enrolledCount > 0 && enrolledCount === hpRateCount
  const enrolledW = allEnrolled ? bandW : enrolledCount * step

  return (
    <svg width={width} height={height} style={{ display: 'block' }}>
      <g transform={`translate(${MARGIN.left}, ${MARGIN.top})`}>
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

        {/* Customers on each rate */}
        {result.defaultClass.homes > 0 && (
          <RateHeading x={0} customers={result.defaultClass.homes * perHome} rate="default rate" perHome={perHome} />
        )}
        {hpRateOffered && hpRateCount > 0 && (
          <RateHeading x={boundsWidth} anchor="end" customers={hpRateCount * perHome} rate="heat pump rate" />
        )}

        {/* Row titles and reference lines */}
        <RowTitle y={kwhTop - titleGap} title="Electricity use" sub="kWh a year" icon="bolt" />
        <RowTitle y={billTitleY} title="Delivery bill" sub="$ a year" icon="bill" />

        <g transform={`translate(0, ${kwhTop})`}>
          {[config.kwhBefore, config.kwhAfter].map((v) => (
            <g key={v} transform={`translate(0, ${kwhScale(v)})`}>
              <line x2={boundsWidth} stroke={COLORS.rule} strokeDasharray="1 4" />
              <text x={-6} dy="0.32em" textAnchor="end" className="tick">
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

        {/* Fair share line, drawn over the bars */}
        <g transform={`translate(0, ${billTop + billScale(result.fairShare)})`}>
          <line x2={boundsWidth} stroke={COLORS.fairShare} strokeWidth={2} strokeDasharray="7 4" />
          <text x={-6} y={-5} textAnchor="end" className="tick strong fair-share">
            Fair share
          </text>
          <text x={-6} y={10} textAnchor="end" className="tick strong fair-share">
            {dollars(result.fairShare)}
          </text>
        </g>

        {/* One bill label per group */}
        {groups.map((g) => (
          <motion.g
            key={g.group}
            initial={false}
            animate={{ x: g.center, y: billTop + g.top }}
            transition={SPRING}
          >
            <text textAnchor="middle" y={Math.abs(g.delta) >= 0.5 ? -22 : -8} className="bill-label">
              {dollars(g.bill)}
            </text>
            {Math.abs(g.delta) >= 0.5 && (
              <text textAnchor="middle" y={-7} className="delta-label" fill={g.delta > 0 ? COLORS.overText : COLORS.deliveryText}>
                {g.delta > 0 ? `${dollars(g.delta)} over` : `${dollars(-g.delta)} under`}
              </text>
            )}
          </motion.g>
        ))}
      </g>
    </svg>
  )
}

// "590,000 customers on DEFAULT RATE", optionally with how many each home stands for beneath.
const RateHeading = (p: { x: number; anchor?: 'start' | 'end'; customers: number; rate: string; perHome?: number }) => (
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
const RowTitle = ({ y, title, sub, icon }: { y: number; title: string; sub: string; icon?: 'bolt' | 'bill' }) => (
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
          stroke={COLORS.midnight}
          strokeWidth={2}
          strokeDasharray="5 3"
        />
      </g>
    </motion.g>
  )
}
