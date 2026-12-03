import * as d3 from 'd3'
import { compute, type Config, type State } from '../model'
import { COLORS } from '../format'

const WIDTH = 190
const HEIGHT = 58
const MARGIN = { top: 6, right: 8, bottom: 6, left: 4 }

type Point = { adopted: number; bill: number }

// Bills along the whole path from 0% to 100% adoption, under the current choices.
export const Sparkline = ({ config, state }: { config: Config; state: State }) => {
  const boundsWidth = WIDTH - MARGIN.left - MARGIN.right
  const boundsHeight = HEIGHT - MARGIN.top - MARGIN.bottom

  const hp: Point[] = []
  const fossil: Point[] = []
  let fairShare = 0
  for (let adopted = 0; adopted <= config.homes; adopted++) {
    const r = compute(config, { ...state, adopted })
    fairShare = r.fairShare
    if (r.counts.hpDefault > 0) hp.push({ adopted, bill: r.bills.hpDefault })
    else if (r.counts.hpRate > 0) hp.push({ adopted, bill: r.bills.hpRate })
    if (r.counts.fossil > 0) fossil.push({ adopted, bill: r.bills.fossil })
  }

  const maxBill = Math.max(fairShare, d3.max(hp, (d) => d.bill) ?? 0)
  const minBill = Math.min(fairShare, d3.min(fossil, (d) => d.bill) ?? fairShare) * 0.8
  const xScale = d3.scaleLinear().domain([0, config.homes]).range([0, boundsWidth])
  const yScale = d3.scaleLinear().domain([minBill, maxBill]).range([boundsHeight, 0])
  const line = d3
    .line<Point>()
    .x((d) => xScale(d.adopted))
    .y((d) => yScale(d.bill))

  const now = (points: Point[]) => points.find((d) => d.adopted === state.adopted)

  return (
    <figure className="sparkline">
      <svg width={WIDTH} height={HEIGHT}>
        <g transform={`translate(${MARGIN.left}, ${MARGIN.top})`}>
          <line x2={boundsWidth} y1={yScale(fairShare)} y2={yScale(fairShare)} stroke={COLORS.muted} strokeDasharray="2 3" />
          <path d={line(fossil) ?? ''} fill="none" stroke={COLORS.delivery} strokeWidth={1.5} />
          <path d={line(hp) ?? ''} fill="none" stroke={COLORS.over} strokeWidth={1.5} />
          {[
            { point: now(fossil), color: COLORS.delivery },
            { point: now(hp), color: COLORS.over },
          ].map(
            ({ point, color }) =>
              point && <circle key={color} cx={xScale(point.adopted)} cy={yScale(point.bill)} r={3.5} fill={color} stroke="white" />,
          )}
        </g>
      </svg>
      <figcaption>
        Bills from 0% to 100% adoption: <span style={{ color: COLORS.overText }}>heat pump</span>,{' '}
        <span style={{ color: COLORS.deliveryText }}>fossil</span>, fair share dashed
      </figcaption>
    </figure>
  )
}
