import { expect, test } from 'bun:test'
import { compute, DEFAULT_CONFIG, layoutHomes, type State } from '../src/model'
import { customerCount } from '../src/format'

// The arithmetic below is worked out for 20 homes, 5% each; the page shows 50 by default.
const C = { ...DEFAULT_CONFIG, homes: 20 }

const s = (adopted: number, hpRateAt: number | null = null, enrolledExisting = false): State => ({
  adopted,
  hpRateAt,
  enrolledExisting,
})

const collected = (r: ReturnType<typeof compute>) => r.defaultClass.revenue + r.hpClass.revenue

test('no heat pumps: 15 cents, $1,050 each', () => {
  const r = compute(C, s(0))
  expect(r.defaultClass.rate).toBeCloseTo(0.15)
  expect(r.bills.fossil).toBeCloseTo(1050)
  expect(r.revenueRequirement).toBeCloseTo(21000)
})

test('no heat pump rate: rate falls with adoption', () => {
  const r5 = compute(C, s(1))
  expect(r5.defaultClass.rate! * 100).toBeCloseTo(14.2857, 3)
  expect(r5.bills.fossil).toBeCloseTo(1000)
  expect(r5.bills.hpDefault).toBeCloseTo(2000)

  const r50 = compute(C, s(10))
  expect(r50.defaultClass.rate).toBeCloseTo(0.1)
  expect(r50.bills.fossil).toBeCloseTo(700)
  expect(r50.bills.hpDefault).toBeCloseTo(1400)

  const r100 = compute(C, s(20))
  expect(r100.defaultClass.rate).toBeCloseTo(0.075)
  expect(r100.bills.hpDefault).toBeCloseTo(1050)
})

test('heat pump rate from day one: nobody moves off fair share', () => {
  for (let a = 0; a <= 20; a++) {
    const r = compute(C, s(a, 0))
    expect(r.bills.hpRate).toBeCloseTo(1050)
    expect(r.hpClass.rate).toBeCloseTo(0.075)
    if (a < 20) {
      expect(r.bills.fossil).toBeCloseTo(1050)
      expect(r.defaultClass.rate).toBeCloseTo(0.15)
    }
  }
})

test('fork at 20%: new adopters pay fair share, default rate re-set each step', () => {
  const atFork = compute(C, s(4, 4))
  expect(atFork.defaultClass.rate).toBeCloseTo(0.125)
  const later = compute(C, s(8, 4))
  expect(later.counts).toEqual({ fossil: 12, hpDefault: 4, hpRate: 4 })
  expect(later.defaultClass.rate).toBeCloseTo(0.12)
  expect(later.bills.hpRate).toBeCloseTo(1050)
  expect(later.bills.hpDefault).toBeCloseTo(1680)
  expect(later.bills.fossil).toBeCloseTo(840)
})

test('auto-enrolling existing homes restores the default rate', () => {
  const r = compute(C, s(8, 4, true))
  expect(r.counts).toEqual({ fossil: 12, hpDefault: 0, hpRate: 8 })
  expect(r.defaultClass.rate).toBeCloseTo(0.15)
  expect(r.bills.fossil).toBeCloseTo(1050)
  expect(r.bills.hpRate).toBeCloseTo(1050)
})

test('revenue always equals the revenue requirement', () => {
  for (const fixedShare of [0, 0.3, 1])
    for (const overpaymentRemoved of [0, 0.5, 1])
      for (let a = 0; a <= 20; a++)
        for (const fork of [null, 0, 4, 12])
          for (const enrolled of [false, true]) {
            const r = compute({ ...C, fixedShare, overpaymentRemoved }, s(a, fork, enrolled))
            expect(collected(r)).toBeCloseTo(r.revenueRequirement, 6)
          }
})

test('a heat pump rate that removes nothing equals no heat pump rate', () => {
  const none = compute(C, s(8))
  const zero = compute({ ...C, overpaymentRemoved: 0 }, s(8, 0))
  expect(zero.bills.hpRate).toBeCloseTo(none.bills.hpDefault)
  expect(zero.bills.fossil).toBeCloseTo(none.bills.fossil)
})

test('all-fixed recovery: no overpayment at any adoption level', () => {
  const r = compute({ ...C, fixedShare: 1 }, s(8))
  expect(r.bills.hpDefault).toBeCloseTo(1050)
  expect(r.bills.fossil).toBeCloseTo(1050)
})

test('layout: every slot used once; only mass enrollment moves homes', () => {
  for (const st of [s(0), s(5), s(8, 4), s(8, 4, true), s(20, 4), s(3, 0)]) {
    const slots = layoutHomes(C, st).map((h) => h.slot).sort((a, b) => a - b)
    expect(slots).toEqual(Array.from({ length: 20 }, (_, i) => i))
  }
  const before = layoutHomes(C, s(7, 4))
  const after = layoutHomes(C, s(8, 4))
  expect(after.map((h) => h.slot)).toEqual(before.map((h) => h.slot))
})

test('heat pump rate can carry its own fixed charge without changing what it collects', () => {
  const state: State = { adopted: 8, hpRateAt: 4, enrolledExisting: false }
  const shared = compute({ ...C, fixedShare: 0.25 }, state)
  const own = compute({ ...C, fixedShare: 0.25, hpFixedShare: 0.5 }, state)
  expect(own.fixedCharges.hpRate).toBeCloseTo(525)
  expect(own.fixedCharges.fossil).toBeCloseTo(262.5)
  expect(own.bills).toEqual(shared.bills)
  expect(own.defaultClass.rate).toBeCloseTo(shared.defaultClass.rate!)
  expect(own.hpClass.revenue).toBeCloseTo(shared.hpClass.revenue)
  expect(own.hpClass.rate! * C.kwhAfter + own.fixedCharges.hpRate).toBeCloseTo(own.bills.hpRate)
})

test('the page default: 50 homes, so each home is 2% of adoption', () => {
  expect(DEFAULT_CONFIG.homes).toBe(50)
  const slots = layoutHomes(DEFAULT_CONFIG, s(20, 10, true)).map((h) => h.slot).sort((a, b) => a - b)
  expect(slots).toEqual(Array.from({ length: 50 }, (_, i) => i))
  // Same totals as the 20-home tests at the same share of adoption.
  expect(compute(DEFAULT_CONFIG, s(25)).defaultClass.rate).toBeCloseTo(0.1)
  expect(compute(DEFAULT_CONFIG, s(50)).bills.hpDefault).toBeCloseTo(1050)
})

test('customer counts stay readable when the arithmetic lands just under a round number', () => {
  expect(customerCount(999_999.9999)).toBe('1 million')
  expect(customerCount(1_200_000)).toBe('1.2 million')
  expect(customerCount(959_999.9999)).toBe('960k')
  expect(customerCount(20_000)).toBe('20k')
  expect(customerCount(12_500)).toBe('12.5k')
  expect(customerCount(800)).toBe('800')
})
