// The arithmetic of a residential class with one revenue requirement,
// recovered through a default rate and (optionally) a heat pump rate.

export type Config = {
  homes: number // homes drawn on screen
  customers: number // residential customers those homes stand in for
  kwhBefore: number // annual kWh without a heat pump
  kwhAfter: number // annual kWh with a heat pump
  startRate: number // $/kWh delivery rate before any adoption
  fixedShare: number // 0..1 share of a starting bill recovered through the default rate's fixed charge
  hpFixedShare: number | null // the same for the heat pump rate; null follows the default rate
  overpaymentRemoved: number // 0..1 share of the overpayment the heat pump rate removes
  showGhosts: boolean // dashed marks for where each bill came from and is headed
  showSparkline: boolean // the small chart of bills across all adoption levels, beside the rate cards
}

export const DEFAULT_CONFIG: Config = {
  homes: 50, // each home is 2% of adoption; adjustable from 10 to 100
  customers: 1_000_000,
  kwhBefore: 7000,
  kwhAfter: 14000,
  startRate: 0.15,
  fixedShare: 0,
  hpFixedShare: null,
  overpaymentRemoved: 1,
  showGhosts: false,
  showSparkline: false,
}

export const hpFixedShareOf = (config: Config) => config.hpFixedShare ?? config.fixedShare

export type State = {
  adopted: number // homes with a heat pump
  hpRateAt: number | null // adoption count when the heat pump rate was first offered
  enrolledExisting: boolean // existing heat pump homes moved onto the heat pump rate
  enrolledAt?: number | null // adoption count when they were moved; only the headline uses it
}

export const INITIAL_STATE: State = { adopted: 0, hpRateAt: null, enrolledExisting: false }

export type Group = 'fossil' | 'hpDefault' | 'hpRate'

export type RateClass = {
  homes: number
  revenue: number // total collected from the class
  volumetricRevenue: number // revenue less fixed charges
  kwh: number
  addedKwh: number // the part of kwh that heat pumps add on top of every home's base load
  rate: number | null // $/kWh, null when the class is empty
}

export type Result = {
  counts: Record<Group, number>
  existing: number // homes that adopted before the heat pump rate was offered
  fairShare: number
  revenueRequirement: number
  fixedCharge: number // default rate's fixed charge
  fixedCharges: Record<Group, number> // fixed charge each group pays
  bills: Record<Group, number>
  defaultClass: RateClass
  hpClass: RateClass
}

export function compute(config: Config, state: State): Result {
  const { homes: N, kwhBefore: k0, kwhAfter: k1, startRate, fixedShare: f } = config
  const p = config.overpaymentRemoved
  const adopted = Math.max(0, Math.min(N, state.adopted))

  const existing = state.hpRateAt === null ? adopted : Math.min(adopted, state.hpRateAt)
  const e = state.hpRateAt !== null && state.enrolledExisting ? 0 : existing
  const h = adopted - e
  const m = N - adopted

  const B0 = k0 * startRate // every home's bill before anyone electrifies
  const RR = N * B0
  const F = f * B0

  const denominator = m * k0 + e * k1 + h * (1 - p) * k1
  const numerator = RR - (m + e) * F - h * (p * B0 + (1 - p) * F)
  const hasDefaultRate = denominator > 1e-9
  // With nobody left on the default rate, price it as if one heat pump home were.
  const rd = hasDefaultRate ? numerator / denominator : (B0 - F) / k1

  const hpDefaultBill = F + rd * k1
  const hpRateBill = B0 + (1 - p) * (hpDefaultBill - B0)
  const fossilBill = F + rd * k0
  // The heat pump rate's fixed charge splits its bill; it doesn't change what the class collects.
  const Fh = Math.min(hpFixedShareOf(config) * B0, hpRateBill)

  const defaultKwh = m * k0 + e * k1
  const defaultRevenue = m * fossilBill + e * hpDefaultBill

  return {
    counts: { fossil: m, hpDefault: e, hpRate: h },
    existing,
    fairShare: B0,
    revenueRequirement: RR,
    fixedCharge: F,
    fixedCharges: { fossil: F, hpDefault: F, hpRate: Fh },
    bills: { fossil: fossilBill, hpDefault: hpDefaultBill, hpRate: hpRateBill },
    defaultClass: {
      homes: m + e,
      revenue: defaultRevenue,
      volumetricRevenue: defaultRevenue - (m + e) * F,
      kwh: defaultKwh,
      addedKwh: e * (k1 - k0),
      rate: m + e > 0 ? rd : null,
    },
    hpClass: {
      homes: h,
      revenue: h * hpRateBill,
      volumetricRevenue: h * (hpRateBill - Fh),
      kwh: h * k1,
      addedKwh: h * (k1 - k0),
      rate: (hpRateBill - Fh) / k1,
    },
  }
}

export type Home = { id: number; group: Group; slot: number; existing: boolean }

// Homes that adopt before the heat pump rate exists fill in from the left;
// homes that adopt after it fill in from the right, onto the heat pump rate.
// Nobody changes position except when existing homes are enrolled en masse.
export function layoutHomes(config: Config, state: State): Home[] {
  const N = config.homes
  const adopted = Math.max(0, Math.min(N, state.adopted))
  const x = state.hpRateAt === null ? adopted : Math.min(adopted, state.hpRateAt)
  const n = adopted - x
  const enrolled = state.hpRateAt !== null && state.enrolledExisting

  return Array.from({ length: N }, (_, id): Home => {
    if (id < x) {
      return enrolled
        ? { id, group: 'hpRate', slot: N - n - x + id, existing: true }
        : { id, group: 'hpDefault', slot: id, existing: true }
    }
    if (id >= N - n) return { id, group: 'hpRate', slot: id, existing: false }
    return { id, group: 'fossil', slot: enrolled ? id - x : id, existing: false }
  })
}
