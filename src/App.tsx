import { useEffect, useState } from 'react'
import { ResponsiveHouseholds } from './components/Households'
import { RateBar } from './components/RateBar'
import { Sparkline } from './components/Sparkline'
import { compute, DEFAULT_CONFIG, hpFixedShareOf, INITIAL_STATE, type Config, type Result, type State } from './model'
import { big, cents, customerCount, dollars, kwh, percent } from './format'

const near = (a: number, b: number) => Math.abs(a - b) < 0.5

// Two lines. The first always says how far adoption has got, then what that means for heat
// pump homes; the second follows the consequence through to the default rate and fossil homes.
function headline(config: Config, state: State, r: Result, before: Result | null): [string, string] {
  const { fossil, hpDefault, hpRate } = r.counts
  const fair = dollars(r.fairShare)
  const adopted = hpDefault + hpRate
  const offered = state.hpRateAt !== null
  const share =
    adopted === 0
      ? 'No homes have {hp|heat pumps}.'
      : fossil === 0
        ? 'Every home has a {hp|heat pump}.'
        : `${percent(adopted / config.homes)} of homes have {hp|heat pumps}.`

  if (adopted === 0) {
    return offered
      ? [`${share} A heat pump rate is on offer.`, `Every home still uses {kwh|${kwh(config.kwhBefore)} kWh} and pays {bill|${fair}} a year for delivery under the default rate.`]
      : [share, `Every home uses {kwh|${kwh(config.kwhBefore)} kWh} and pays {bill|${fair}} a year for delivery under the default rate.`]
  }

  // Adoption has moved on since auto-enrollment: everyone with a heat pump is on the heat pump rate.
  const justEnrolled = state.enrolledAt == null || state.enrolledAt === state.adopted
  if (before && !justEnrolled && hpDefault === 0 && near(r.bills.hpRate, r.fairShare)) {
    const who = adopted > r.existing ? 'Both new and existing heat pump homes' : 'Existing heat pump homes'
    const lead = `${share} ${who} pay their fair share under the heat pump rate.`
    if (fossil === 0 || r.defaultClass.rate === null) return [lead, 'Nobody is left on the default rate.']
    const fossilPays = near(r.bills.fossil, r.fairShare) ? `also pay their fair share (${fair})` : `pay ${dollars(r.bills.fossil)}`
    return [lead, `Fossil-heated homes stay on the default rate at ${cents(r.defaultClass.rate)} per kWh and ${fossilPays}.`]
  }

  // Just auto-enrolled: compare against the same moment without it.
  if (before && before.counts.hpDefault > 0 && before.defaultClass.rate !== null) {
    const relief = dollars(before.bills.hpDefault - r.bills.hpRate)
    const enrolled = customerCount(r.existing * (config.customers / config.homes))
    // At full adoption the default rate already charged them their fair share.
    if (near(before.bills.hpDefault, r.bills.hpRate))
      return [`${share} ${enrolled} existing heat pump customers are auto-enrolled onto the heat pump rate.`, `They already paid their fair share, so every home still pays ${fair} a year.`]
    // Kept short enough for one line.
    const lead = `${share} ${enrolled} existing heat pump customers enroll in heat pump rate, stop overpaying by ${relief}.`
    if (fossil === 0 || r.defaultClass.rate === null) return [lead, 'Nobody is left on the default rate.']
    const rise = dollars(r.bills.fossil - before.bills.fossil)
    const fossilNow = near(r.bills.fossil, r.fairShare) ? 'to pay their fair share again' : `to ${dollars(r.bills.fossil)}`
    // Tight enough to stay on one line.
    return [
      lead,
      `The {kwh|extra kWh} leave the default rate, back to ${cents(r.defaultClass.rate)}/kWh. Fossil-heat bills go up by ${rise} ${fossilNow}.`,
    ]
  }

  const worst = hpDefault > 0 ? r.bills.hpDefault : r.bills.hpRate
  const over = worst - r.fairShare
  const under = r.fairShare - r.bills.fossil

  // Nobody over or under: everyone at 100% on one rate, or every heat pump home on its own rate.
  if (near(over, 0) && (fossil === 0 || near(under, 0))) {
    if (hpRate > 0 && hpDefault === 0) {
      // Usage up, price down by the same factor. Plain words for the default 2x / 0.5x case.
      const usage = config.kwhAfter / config.kwhBefore
      const price = (r.hpClass.rate ?? 0) / (r.defaultClass.rate ?? config.startRate)
      const ratio = (x: number) => `${+x.toFixed(2)}x`
      const trade =
        Math.abs(usage - 2) < 0.01 && Math.abs(price - 0.5) < 0.01
          ? 'twice the {kwh|usage} but pay half the price'
          : `${ratio(usage)} the {kwh|usage} but pay ${ratio(price)} the price`
      return [`${share} They are all on the heat pump rate.`, `They have ${trade}, so every home still pays {bill|${fair}} a year.`]
    }
    if (hpRate > 0) return [share, `On either rate, every home pays ${fair} a year, the same as before.`]
    const rate = r.defaultClass.rate ?? 0
    return [share, `At ${cents(rate)} per kWh on the default rate, everyone pays ${fair} a year, the same as before.`]
  }

  // New adopters on the heat pump rate at fair share; earlier ones still on the default rate.
  if (offered && hpDefault > 0 && hpRate > 0 && near(r.bills.hpRate, r.fairShare)) {
    const rest =
      fossil === 0
        ? `Those still on the default rate overpay by ${dollars(over)} each.`
        : `Those still on the default rate overpay by ${dollars(over)} each, and fossil-heated homes underpay by ${dollars(under)}.`
    return [`${share} New heat pump homes pay their fair share under the heat pump rate.`, rest]
  }

  if (fossil === 0) return [`${share} Those on the default rate overpay by ${dollars(over)}.`, 'With no fossil-heated homes left, the overpayment has nowhere to go.']
  return [
    `${share} They overpay by ${dollars(over)}.`,
    `Their {kwh|additional kWh} lower the default rate, so fossil-heated homes underpay by ${dollars(under)}.`,
  ]
}

// Color the words that name a part of the chart, matching the marks they refer to.
// Figures are marked by hand in the text, e.g. {kwh|7,000 kWh}, {bill|$1,050} or {hp|heat pumps}.
const HIGHLIGHT_CLASS: Record<string, string> = {
  'fair share': 'hl-fair',
  'default rate': 'hl-default-rate',
  'heat pump rate': 'hl-hp-rate',
}
function highlight(text: string) {
  return text.split(/(\{(?:kwh|bill|hp)\|[^}]*\}|fair share|overpa(?:y|ys|ying)\b|underpa(?:y|ys|ying)\b|default rate|heat pump rate)/i).map((part, i) => {
    if (i % 2 === 0) return part
    const marked = part.match(/^\{(kwh|bill|hp)\|(.*)\}$/)
    if (marked)
      return (
        <span key={i} className={`hl-${marked[1]}`}>
          {marked[2]}
        </span>
      )
    const word = part.toLowerCase()
    const className = HIGHLIGHT_CLASS[word] ?? (word.startsWith('overpa') ? 'hl-over' : 'hl-under')
    return (
      <span key={i} className={className}>
        {part}
      </span>
    )
  })
}

// Optional starting scene in homes, e.g. ?adopted=20&offered=10&enrolled=1
function stateFromUrl(): State {
  const params = new URLSearchParams(window.location.search)
  const count = (name: string) => {
    const raw = params.get(name)
    const value = raw === null ? NaN : Number(raw)
    return Number.isInteger(value) && value >= 0 && value <= DEFAULT_CONFIG.homes ? value : null
  }
  const hpRateAt = count('offered')
  return {
    adopted: count('adopted') ?? 0,
    hpRateAt,
    enrolledExisting: hpRateAt !== null && params.get('enrolled') === '1',
    enrolledAt: hpRateAt !== null && params.get('enrolled') === '1' ? (count('adopted') ?? 0) : null,
  }
}

// Optional assumptions, e.g. ?fixed=25 for a quarter of revenue through the fixed charge
function configFromUrl(): Config {
  const params = new URLSearchParams(window.location.search)
  const share = (name: string) => {
    const value = Number(params.get(name))
    return params.has(name) && Number.isFinite(value) && value >= 0 && value <= 100 ? value / 100 : null
  }
  return {
    ...DEFAULT_CONFIG,
    fixedShare: share('fixed') ?? DEFAULT_CONFIG.fixedShare,
    hpFixedShare: share('hpfixed'),
    overpaymentRemoved: share('removed') ?? DEFAULT_CONFIG.overpaymentRemoved,
  }
}

export default function App() {
  const [storedConfig, setConfig] = useState<Config>(configFromUrl)
  // Fill in any assumption missing from state kept across a hot reload.
  const config: Config = { ...DEFAULT_CONFIG, ...storedConfig }
  const [state, setState] = useState<State>(stateFromUrl)
  const [playing, setPlaying] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const N = config.homes
  const result = compute(config, state)
  const offered = state.hpRateAt !== null
  const enrolled = offered && state.enrolledExisting
  const before = enrolled ? compute(config, { ...state, enrolledExisting: false }) : null
  const canEnroll = offered && result.existing > 0

  const setAdopted = (adopted: number) => setState((s) => ({ ...s, adopted: Math.max(0, Math.min(N, adopted)) }))
  const toggleHpRate = () =>
    setState((s) =>
      s.hpRateAt === null ? { ...s, hpRateAt: s.adopted } : { ...s, hpRateAt: null, enrolledExisting: false },
    )
  const toggleEnroll = () =>
    setState((s) =>
      s.hpRateAt === null ? s : { ...s, enrolledExisting: !s.enrolledExisting, enrolledAt: s.enrolledExisting ? null : s.adopted },
    )
  const reset = () => {
    setPlaying(false)
    setState(INITIAL_STATE)
  }

  // Playback stops by itself once every home has a heat pump.
  const isPlaying = playing && state.adopted < N

  useEffect(() => {
    if (!isPlaying) return
    const timer = setInterval(() => {
      setState((s) => (s.adopted >= N ? s : { ...s, adopted: s.adopted + 1 }))
    }, Math.max(60, 18000 / N)) // the whole run takes about 18 seconds, however many homes
    return () => clearInterval(timer)
  }, [isPlaying, N])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key.toLowerCase()
      const step = event.shiftKey ? Math.max(1, Math.round(N / 10)) : 1 // shift jumps 10%
      if (key === 'arrowright') setState((s) => ({ ...s, adopted: Math.min(N, s.adopted + step) }))
      else if (key === 'arrowleft') setState((s) => ({ ...s, adopted: Math.max(0, s.adopted - step) }))
      else if (key === ' ') setPlaying(!isPlaying)
      else if (key === 'h') toggleHpRate()
      else if (key === 'e') toggleEnroll()
      else if (key === 'r') reset()
      else if (key === ',') setSettingsOpen((open) => !open)
      else if (key === 'escape') setSettingsOpen(false)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [N, isPlaying])

  const scale = config.customers / N
  const revenueReference = result.revenueRequirement * scale
  const kwhReference = N * config.kwhBefore * scale
  const setFixedShare = (fixedShare: number) => setConfig({ ...config, fixedShare })
  const setHpFixedShare = (hpFixedShare: number) => setConfig({ ...config, hpFixedShare })
  const startRate = (1 - config.fixedShare) * config.startRate // per-kWh rate before any adoption
  const defaultRate = result.defaultClass.rate
  const defaultNote =
    before && before.defaultClass.rate !== null && defaultRate !== null
      ? ['before auto-enrollment', `${big(before.defaultClass.kwh * scale, kwhReference)} kWh at ${cents(before.defaultClass.rate)}`]
      : defaultRate !== null && Math.abs(defaultRate - startRate) > 1e-6
        ? [`started at ${cents(startRate)}`]
        : undefined

  return (
    <div className="page">
      <header>
        <h1>
          {headline(config, state, result, before).map((line, i) => (
            <span key={i} className="headline-line">
              {highlight(line)}
            </span>
          ))}
        </h1>
      </header>

      <section className="equations">
        <div className="equation-stack">
          <RateBar
            name="Default rate"
            tone="default"
            rateClass={result.defaultClass}
            fixedCharge={result.fixedCharges.fossil}
            fixedShare={config.fixedShare}
            onFixedShare={setFixedShare}
            scale={scale}
            revenueReference={revenueReference}
            kwhReference={kwhReference}
            note={defaultNote}
          />
          {offered && (
            <RateBar
              name="Heat pump rate"
              tone="hp"
              rateClass={result.hpClass}
              fixedCharge={result.fixedCharges.hpRate}
              fixedShare={hpFixedShareOf(config)}
              onFixedShare={setHpFixedShare}
              scale={scale}
              revenueReference={revenueReference}
              kwhReference={kwhReference}
            />
          )}
        </div>
        {config.showSparkline && <Sparkline config={config} state={state} />}
      </section>

      <main className="chart">
        <ResponsiveHouseholds config={config} state={state} result={result} before={before} />
      </main>

      <footer>
        <div className="controls">
          <button className="icon" onClick={() => setPlaying(!isPlaying)} aria-label={isPlaying ? 'Pause' : 'Play'}>
            {isPlaying ? '❚❚' : '▶'}
          </button>
          <label className="slider">
            <input
              type="range"
              min={0}
              max={N}
              step={1}
              value={state.adopted}
              onChange={(event) => setAdopted(Number(event.target.value))}
            />
            <span className="slider-value">
              <strong>{percent(state.adopted / N)}</strong> of homes have heat pumps
            </span>
          </label>

          <label className="switch">
            <input type="checkbox" checked={offered} onChange={toggleHpRate} />
            <span className="track" />
            <span>
              Offer a heat pump rate{' '}
              {/* Always laid out, so turning the rate on doesn't shift the controls */}
              <em className="offered-from" style={{ visibility: offered ? 'visible' : 'hidden' }}>
                from {percent((state.hpRateAt ?? 0) / N)} adoption
              </em>
            </span>
          </label>

          {/* Always laid out and sized to its longer label, so neither appearing nor
              switching labels moves anything */}
          <button
            className={`enroll ${enrolled ? 'ghost' : 'primary'}`}
            onClick={toggleEnroll}
            style={{ visibility: canEnroll ? 'visible' : 'hidden' }}
          >
            <span style={{ visibility: enrolled ? 'hidden' : 'visible' }}>Auto-enroll existing HP customers</span>
            <span style={{ visibility: enrolled ? 'visible' : 'hidden' }}>Undo auto-enrollment</span>
          </button>
          <span className="quiet-actions">
            <button
              className={`quiet-link ${settingsOpen ? 'active' : ''}`}
              onClick={() => setSettingsOpen((open) => !open)}
              title="Assumptions (,)"
            >
              <SlidersGlyph /> Assumptions
            </button>
            <button className="quiet-link" onClick={reset} title="Reset (R)">
              <ResetGlyph /> Reset
            </button>
          </span>
        </div>
      </footer>

      {settingsOpen && <Settings config={config} onChange={setConfig} onClose={() => setSettingsOpen(false)} onState={setState} />}
    </div>
  )
}

// Three sliders, drawn small enough to sit in a line of text.
const SlidersGlyph = () => (
  <svg width="12" height="11" viewBox="0 0 12 11" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
      <line x1="0.5" y1="1.5" x2="11.5" y2="1.5" />
      <line x1="0.5" y1="5.5" x2="11.5" y2="5.5" />
      <line x1="0.5" y1="9.5" x2="11.5" y2="9.5" />
    </g>
    <g fill="white" stroke="currentColor" strokeWidth="1.1">
      <circle cx="8" cy="1.5" r="1.4" />
      <circle cx="3.5" cy="5.5" r="1.4" />
      <circle cx="7" cy="9.5" r="1.4" />
    </g>
  </svg>
)

// A counterclockwise arrow in the same thin line as the sliders.
const ResetGlyph = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.2 4.2 A4.3 4.3 0 1 1 1.7 7.2" />
      <path d="M1.8 1.4 L2.2 4.2 L5 3.8" />
    </g>
  </svg>
)

type NumericKey = Exclude<keyof Config, 'showGhosts' | 'showSparkline'>
type Field = { key: NumericKey; label: string; scale: number; min: number; max: number; step: number; slider?: boolean; unit?: string }

const FIELDS: Field[] = [
  { key: 'homes', label: 'Homes shown', scale: 1, min: 10, max: 100, step: 10, slider: true, unit: '' },
  { key: 'customers', label: 'Residential customers', scale: 1, min: 1, max: 20000000, step: 50000 },
  { key: 'kwhBefore', label: 'kWh a year before heat pump', scale: 1, min: 1000, max: 30000, step: 500 },
  { key: 'kwhAfter', label: 'kWh a year with heat pump', scale: 1, min: 1000, max: 40000, step: 500 },
  { key: 'startRate', label: 'Starting delivery rate (¢/kWh)', scale: 100, min: 1, max: 50, step: 0.5 },
  { key: 'fixedShare', label: 'Default rate: revenue through the fixed charge', scale: 100, min: 0, max: 100, step: 5, slider: true },
  { key: 'hpFixedShare', label: 'Heat pump rate: revenue through the fixed charge', scale: 100, min: 0, max: 100, step: 5, slider: true },
  { key: 'overpaymentRemoved', label: 'Overpayment removed by the heat pump rate', scale: 100, min: 0, max: 100, step: 5, slider: true },
]

const Settings = ({
  config,
  onChange,
  onClose,
  onState,
}: {
  config: Config
  onChange: (config: Config) => void
  onClose: () => void
  onState: (state: State) => void
}) => (
  <aside className="settings">
    <div className="settings-head">
      <h2>Assumptions</h2>
      <button className="ghost quiet" onClick={onClose}>
        Close
      </button>
    </div>
    <label className="check-field">
      <input type="checkbox" checked={config.showGhosts} onChange={(event) => onChange({ ...config, showGhosts: event.target.checked })} />
      Show earlier bills as dashed lines
    </label>
    <label className="check-field">
      <input type="checkbox" checked={config.showSparkline} onChange={(event) => onChange({ ...config, showSparkline: event.target.checked })} />
      Show bills across all adoption levels
    </label>
    {FIELDS.map((field) => {
      const value = +((config[field.key] ?? hpFixedShareOf(config)) * field.scale).toFixed(4)
      const follows = field.key === 'hpFixedShare' && config.hpFixedShare === null
      return (
        <label key={field.key} className={field.slider ? 'slider-field' : ''}>
          <span>
            {field.label}
            {field.slider && <strong>{value}{field.unit ?? '%'}</strong>}
          </span>
          <input
            type={field.slider ? 'range' : 'number'}
            min={field.min}
            max={field.max}
            step={field.step}
            value={value}
            onChange={(event) => {
              const raw = Number(event.target.value)
              if (!Number.isFinite(raw) || raw < field.min || raw > field.max) return
              const next = { ...config, [field.key]: raw / field.scale }
              if (next.kwhAfter < next.kwhBefore) return
              if (field.key === 'homes') onState(INITIAL_STATE)
              onChange(next)
            }}
          />
          {field.key === 'hpFixedShare' && (
            <small>
              {follows ? 'Follows the default rate.' : <button className="link" onClick={() => onChange({ ...config, hpFixedShare: null })}>Follow the default rate</button>}
            </small>
          )}
        </label>
      )
    })}
    <button
      className="ghost"
      onClick={() => {
        onState(INITIAL_STATE)
        onChange(DEFAULT_CONFIG)
      }}
    >
      Restore defaults
    </button>
    <p className="keys">← → adoption · space play · H heat pump rate · E auto-enroll · R reset · , assumptions</p>
  </aside>
)
