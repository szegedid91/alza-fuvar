import { describe, it, expect } from 'vitest'
import { monthRange, currentYm, sumAdvances, buildDayComps, payForDay, advanceCoverage, advanceLimitError, advanceDays, defaultDateForMonth, accountingDate, payrollDays, xlPayOf, boxPayOf, rateSetOf, accountingView, roundDay, isNightRound } from './payroll'

describe('monthRange', () => {
  it('hónap eleje és a következő hónap eleje (kizáró vég)', () => {
    const r = monthRange('2026-10')
    expect(r.start).toBe('2026-10-01')
    expect(r.endExclusive).toBe('2026-11-01')
  })
  it('decemberből a következő évbe lép át', () => {
    const r = monthRange('2026-12')
    expect(r.endExclusive).toBe('2027-01-01')
  })
  it('a timestamptz-szűrő a HELYI hónapkezdet UTC-pillanata', () => {
    const r = monthRange('2026-03')
    expect(new Date(r.startISO).getTime()).toBe(new Date(2026, 2, 1).getTime())
    expect(new Date(r.endISO).getTime()).toBe(new Date(2026, 3, 1).getTime())
  })
})

describe('currentYm', () => {
  it('YYYY-MM a helyi naptár szerint', () => {
    const now = new Date()
    expect(currentYm()).toBe(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  })
})

describe('sumAdvances — havi előleg-összeg (LOG-10)', () => {
  it('csak az adott hónap előlegei, a levonás nem', () => {
    const rows = [
      { type: 'advance', amount: 10000, work_date: '2026-11-02' },
      { type: 'advance', amount: '5000', work_date: '2026-11-20' },
      { type: 'deduction', amount: 3000, work_date: '2026-11-05' },
      { type: 'advance', amount: 7000, work_date: '2026-10-30' },
    ]
    expect(sumAdvances(rows, '2026-11')).toBe(15000)
    expect(sumAdvances(rows, '2026-10')).toBe(7000)
    expect(sumAdvances([], '2026-11')).toBe(0)
  })
})

const RATES = { driver: 25000, loader: 18000, trainee: 10000, box: 20000, boxTrainee: 8000, box2: 7000 }
const box = { category: { box_sheet: true } }
const xl = { category: { box_sheet: false } }

describe('payForDay — egy nap díja a beosztott szerepekből', () => {
  const comps = buildDayComps([
    { driver_id: 'a', loader_id: 'b', trainee_id: 'c', work_date: '2026-11-02', round: 1, car: xl },
    { driver_id: 'a', loader_id: null, trainee_id: null, work_date: '2026-11-03', round: 1, car: box },
    { driver_id: 'a', loader_id: null, trainee_id: 'c', work_date: '2026-11-03', round: 2, car: box },
    { driver_id: 'b', loader_id: null, trainee_id: null, work_date: '2026-11-04', round: 2, car: box },
    { driver_id: 'a', loader_id: null, trainee_id: null, work_date: '2026-11-05', round: 1, car: xl },
    { driver_id: 'a', loader_id: null, trainee_id: null, work_date: '2026-11-05', round: 1, car: box },
  ])
  it('XL sofőr / rakodó / betanuló', () => {
    expect(payForDay(comps.get('a|2026-11-02'), RATES)).toMatchObject({ rate: 25000, role: 'driver', label: 'XL sofőr', driver: 25000, loader: null })
    expect(payForDay(comps.get('b|2026-11-02'), RATES)).toMatchObject({ rate: 18000, role: 'loader', loader: 18000 })
    expect(payForDay(comps.get('c|2026-11-02'), RATES)).toMatchObject({ rate: 10000, role: 'trainee', trainee: 10000 })
  })
  it('Box: mindkét kör = napidíj + 2. kör ráadás; csak a 2. kör = egy napidíj', () => {
    expect(payForDay(comps.get('a|2026-11-03'), RATES)).toMatchObject({ rate: 27000, role: 'box', box: 20000, box2: 7000, rounds: 2, label: 'Box sofőr (2 kör)' })
    expect(payForDay(comps.get('b|2026-11-04'), RATES)).toMatchObject({ rate: 20000, box2: null, label: 'Box sofőr (reggeli kör)' })
    expect(payForDay(comps.get('c|2026-11-03'), RATES)).toMatchObject({ rate: 8000, role: 'box_trainee' })
  })
  it('XL sofőr + Box ugyanazon a napon: mindkét díj, a nap szerepe sofőr', () => {
    expect(payForDay(comps.get('a|2026-11-05'), RATES)).toMatchObject({ rate: 45000, role: 'driver', label: 'XL sofőr + Box sofőr (éjszakai kör)' })
  })
  it('beosztás nélküli becsekkolás rakodóként; hiányzó napidíj 0', () => {
    expect(payForDay(undefined, RATES)).toMatchObject({ rate: 18000, role: 'loader', label: 'XL rakodó (beosztás nélkül)' })
    expect(payForDay(undefined, undefined).rate).toBe(0)
  })
})

describe('advanceCoverage — a ledolgozott napokból mennyi van kifizetve', () => {
  const worked = [
    { date: '2026-11-02', rate: 25000 }, { date: '2026-11-03', rate: 25000 },
    { date: '2026-11-04', rate: 18000 }, { date: '2026-11-05', rate: 18000 },
  ]
  it('megjelölt napok + érték szerinti százalék', () => {
    const c = advanceCoverage(worked, [
      { type: 'advance', amount: 50000, covered_dates: ['2026-11-02', '2026-11-03'] },
      { type: 'deduction', amount: 9000, covered_dates: null },
    ])
    expect([...c.paidDates]).toEqual(['2026-11-02', '2026-11-03'])
    expect(c).toMatchObject({ workedCount: 4, workedValue: 86000, paidCount: 2, advanced: 50000, remaining: 36000, percent: 58 })
  })
  it('nap-megjelölés nélküli (régi) előleg is beleszámít az összegbe', () => {
    const c = advanceCoverage(worked, [{ type: 'advance', amount: '43000' }])
    expect(c).toMatchObject({ paidCount: 0, advanced: 43000, remaining: 43000, percent: 50 })
  })
  it('nem ledolgozott napra tett jelölés nem számít; a százalék 100-nál megáll', () => {
    const c = advanceCoverage(worked, [{ type: 'advance', amount: 100000, covered_dates: ['2026-11-20'] }])
    expect(c).toMatchObject({ paidCount: 0, remaining: 0, percent: 100 })
  })
  it('napidíj nélkül a napok aránya adja a százalékot', () => {
    const c = advanceCoverage([{ date: '2026-11-02', rate: 0 }, { date: '2026-11-03', rate: 0 }], [{ type: 'advance', amount: 5000, covered_dates: ['2026-11-02'] }])
    expect(c.percent).toBe(50)
  })
})

describe('advanceLimitError — előleg legfeljebb a ledolgozott napok értékéig', () => {
  const worked = [{ date: '2026-11-02', rate: 25000 }, { date: '2026-11-03', rate: 25000 }]
  it('a még ki nem fizetett értékig mehet, afölött hiba', () => {
    const c = advanceCoverage(worked, [{ type: 'advance', amount: 20000 }])
    expect(advanceLimitError(30000, c)).toBeNull()
    expect(advanceLimitError(30001, c)).toMatch(/Legfeljebb 30000/)
  })
  it('ledolgozott nap nélkül nem adható; teljesen kifizetett hónapra sem', () => {
    expect(advanceLimitError(1000, advanceCoverage([], []))).toMatch(/nincs ledolgozott/)
    expect(advanceLimitError(1, advanceCoverage(worked, [{ type: 'advance', amount: 50000 }]))).toMatch(/teljes egészében/)
  })
  it('napidíj nélkül nincs mihez mérni — átengedi', () => {
    expect(advanceLimitError(99999, advanceCoverage([{ date: '2026-11-02', rate: 0 }], []))).toBeNull()
  })
})

describe('advanceDays — miből adható előleg', () => {
  const sh = (work_date: string, who: Partial<{ driver_id: string; loader_id: string; trainee_id: string }>) => ({ driver_id: null, loader_id: null, trainee_id: null, work_date, ...who })
  const shifts = [
    sh('2026-11-02', { driver_id: 'u1' }), sh('2026-11-02', { driver_id: 'u1' }), // két kör egy napon → egy nap
    sh('2026-11-03', { loader_id: 'u1' }), sh('2026-11-04', { trainee_id: 'u1' }),
    sh('2026-11-05', { driver_id: 'u2' }), // másé
    sh('2026-11-20', { driver_id: 'u1' }), // jövőbeli
  ]
  it('becsekkolás szerint: a becsekkolt napok, rendezve, ismétlés nélkül', () => {
    expect(advanceDays('checkin', 'u1', ['2026-11-03', '2026-11-01', '2026-11-03'], shifts, '2026-11-06')).toEqual(['2026-11-01', '2026-11-03'])
  })
  it('beosztás szerint: a saját beosztott napok a mai napig, bármelyik szerepben', () => {
    expect(advanceDays('schedule', 'u1', ['2026-11-01'], shifts, '2026-11-06')).toEqual(['2026-11-02', '2026-11-03', '2026-11-04'])
  })
  it('beosztás szerint a mai nap még beleszámít, a holnapi nem', () => {
    expect(advanceDays('schedule', 'u1', [], shifts, '2026-11-20')).toContain('2026-11-20')
    expect(advanceDays('schedule', 'u1', [], shifts, '2026-11-19')).not.toContain('2026-11-20')
  })
})

describe('defaultDateForMonth', () => {
  it('az aktuális hónapban a mai nap, korábbi hónapban a hónap utolsó napja', () => {
    expect(defaultDateForMonth('2026-11', '2026-11-06')).toBe('2026-11-06')
    expect(defaultDateForMonth('2026-10', '2026-11-06')).toBe('2026-10-31')
    expect(defaultDateForMonth('2026-02', '2026-11-06')).toBe('2026-02-28')
    expect(defaultDateForMonth('2028-02', '2028-11-06')).toBe('2028-02-29')
  })
})

describe('advanceLimitError — beosztás szerinti szöveg', () => {
  it('a hibaüzenet a választott alap szavát használja', () => {
    const empty = advanceCoverage([], [])
    expect(advanceLimitError(1000, empty, String, 'beosztott')).toContain('nincs beosztott napja')
    expect(advanceLimitError(1000, empty)).toContain('nincs ledolgozott napja')
    const cov = advanceCoverage([{ date: '2026-11-02', rate: 20000 }], [])
    expect(advanceLimitError(30000, cov, String, 'beosztott')).toContain('a beosztott napok értéke 20000')
    expect(advanceLimitError(20000, cov, String, 'beosztott')).toBeNull()
  })
})

describe('accountingDate — az előleg elszámolási napja a kifizetés napjából', () => {
  it('a hónapon belül a kifizetés napja', () => {
    expect(accountingDate('2026-11', '2026-11-06')).toBe('2026-11-06')
  })
  it('később kifizetett, korábbi hónapra szóló előleg a hónap utolsó napjára kerül', () => {
    expect(accountingDate('2026-10', '2026-11-06')).toBe('2026-10-31')
    expect(accountingDate('2026-02', '2026-03-02')).toBe('2026-02-28')
  })
  it('a hónap előtti kifizetés a hónap első napjára kerül', () => {
    expect(accountingDate('2026-11', '2026-10-30')).toBe('2026-11-01')
  })
})

describe('payrollDays — mely napok fizetendők', () => {
  const sh = (work_date: string, who: Partial<{ driver_id: string; loader_id: string; trainee_id: string }>, workspace_id = 'w1') => ({ driver_id: null, loader_id: null, trainee_id: null, work_date, workspace_id, ...who })
  const shifts = [
    sh('2026-11-02', { driver_id: 'u1', loader_id: 'u2' }), sh('2026-11-02', { driver_id: 'u1' }), // két kör egy napon
    sh('2026-11-06', { trainee_id: 'u1' }), sh('2026-11-07', { driver_id: 'u1' }), sh('2026-11-20', { loader_id: 'u2' }, 'w2'),
  ]
  const checkins = [{ user_id: 'u1', work_date: '2026-11-03', workspace_id: 'w1' }, { user_id: 'u1', work_date: '2026-11-03', workspace_id: 'w1' }]

  it('becsekkolás szerint: csak a becsekkolt napok, jövőbeli terv nélkül', () => {
    const r = payrollDays('checkin', checkins, shifts, '2026-11-06')
    expect([...r.paid.get('u1')!.keys()]).toEqual(['2026-11-03'])
    expect(r.paid.has('u2')).toBe(false)
    expect(r.future.size).toBe(0)
  })
  it('beosztás szerint: a mai napig beosztott napok fizetendők, becsekkolás nélkül is', () => {
    const r = payrollDays('schedule', checkins, shifts, '2026-11-06')
    expect([...r.paid.get('u1')!.keys()]).toEqual(['2026-11-02', '2026-11-06']) // a mai nap még beleszámít
    expect([...r.paid.get('u2')!.keys()]).toEqual(['2026-11-02'])
  })
  it('beosztás szerint a hátralévő napok külön, tervként, a saját munkaterületükkel', () => {
    const r = payrollDays('schedule', checkins, shifts, '2026-11-06')
    expect([...r.future.get('u1')!.keys()]).toEqual(['2026-11-07'])
    expect(r.future.get('u2')!.get('2026-11-20')).toBe('w2')
  })
  it('lezárt (múlt) hónapban minden beosztott nap fizetendő', () => {
    const r = payrollDays('schedule', [], shifts, '2026-12-05')
    expect(r.paid.get('u1')!.size).toBe(3)
    expect(r.future.size).toBe(0)
  })
})

describe('xlPayOf / boxPayOf — a bér XL és AlzaBox része', () => {
  it('az XL a sofőr + rakodó + betanuló, a Box az 1. kör + 2. kör + Box-betanuló', () => {
    const r = { driverPay: 100000, loaderPay: 36000, traineePay: 10000, boxPay: 75000, boxRound2Pay: 30000, boxTraineePay: 5000 }
    expect(xlPayOf(r)).toBe(146000)
    expect(boxPayOf(r)).toBe(110000)
    expect(xlPayOf(r) + boxPayOf(r)).toBe(256000)
  })
})

describe('buildDayComps — a beosztásra mentett Box-jelölés dönt (nem az autó mai kategóriája)', () => {
  const xlNow = { category: { box_sheet: false } } // az autót azóta XL-be sorolták
  const boxNow = { category: { box_sheet: true } }
  it('régi Box-nap Box marad akkor is, ha az autó ma már XL', () => {
    const comps = buildDayComps([
      { driver_id: 'u1', loader_id: null, trainee_id: null, work_date: '2026-10-05', round: 1, is_box: true, car: xlNow },
      { driver_id: 'u1', loader_id: null, trainee_id: null, work_date: '2026-10-05', round: 2, is_box: true, car: xlNow },
    ])
    expect(comps.get('u1|2026-10-05')).toMatchObject({ boxR1: true, boxR2: true, xlDriver: false })
  })
  it('régi XL-nap XL marad akkor is, ha az autó ma már Box', () => {
    const comps = buildDayComps([{ driver_id: 'u1', loader_id: 'u2', trainee_id: null, work_date: '2026-10-06', round: 1, is_box: false, car: boxNow }])
    expect(comps.get('u1|2026-10-06')).toMatchObject({ xlDriver: true, boxR1: false })
    expect(comps.get('u2|2026-10-06')).toMatchObject({ xlLoader: true })
  })
  it('jelölés nélküli (régi) sor: az autó kategóriája a tartalék', () => {
    const comps = buildDayComps([{ driver_id: 'u1', loader_id: null, trainee_id: null, work_date: '2026-10-07', round: 1, is_box: null, car: boxNow }])
    expect(comps.get('u1|2026-10-07')).toMatchObject({ boxR1: true })
  })
})

describe('XL sikerdíj', () => {
  const rate = { driver: 25000, loader: 20000, trainee: 5000, box: 22000, boxTrainee: 0, box2: 10000, xlBonusOver: 40, xlBonus: 3000 }
  const xl = (date: string, car: string, driver: string | null, loader: string | null, extra: object = {}) =>
    ({ work_date: date, car_id: car, driver_id: driver, loader_id: loader, trainee_id: null, round: 1, is_box: false, ...extra })

  it('a küszöb FELETT a sofőr és a rakodó is megkapja, pontosan a küszöbnél még nem', () => {
    const shifts = [xl('2026-11-02', 'c1', 'd', 'l'), xl('2026-11-03', 'c1', 'd', 'l')]
    const comps = buildDayComps(shifts, [
      { car_id: 'c1', work_date: '2026-11-02', success_count: 41 },
      { car_id: 'c1', work_date: '2026-11-03', success_count: 40 },
    ])
    const d = payForDay(comps.get('d|2026-11-02'), rate)
    expect(d.xlBonus).toBe(3000); expect(d.rate).toBe(28000); expect(d.label).toBe('XL sofőr + sikerdíj (41 cím)')
    expect(payForDay(comps.get('l|2026-11-02'), rate).rate).toBe(23000)
    const at = payForDay(comps.get('d|2026-11-03'), rate)
    expect(at.xlBonus).toBeNull(); expect(at.rate).toBe(25000)
  })

  it('adat nélkül, 0 összeggel, Box napon és betanulónak nem jár', () => {
    const shifts = [
      xl('2026-11-02', 'c1', 'd', 'l', { trainee_id: 't' }),
      xl('2026-11-02', 'c2', 'b', null, { is_box: true }),
    ]
    const res = [{ car_id: 'c1', work_date: '2026-11-02', success_count: 60 }, { car_id: 'c2', work_date: '2026-11-02', success_count: 60 }]
    expect(payForDay(buildDayComps(shifts).get('d|2026-11-02'), rate).xlBonus).toBeNull()
    const comps = buildDayComps(shifts, res)
    expect(payForDay(comps.get('d|2026-11-02'), { ...rate, xlBonus: 0 }).rate).toBe(25000)
    expect(payForDay(comps.get('b|2026-11-02'), rate).rate).toBe(22000)
    expect(payForDay(comps.get('t|2026-11-02'), rate).rate).toBe(5000)
    expect(payForDay(comps.get('d|2026-11-02'), rate).rate).toBe(28000)
  })

  it('a díjsorból kiolvassa a küszöböt és az összeget, az XL bér tartalmazza a sikerdíjat', () => {
    const r = rateSetOf({ driver_day_rate: 1, loader_day_rate: 1, trainee_day_rate: 0, box_day_rate: 0, box_trainee_day_rate: 0, box_round2_day_rate: 0, xl_bonus_over: 35, xl_bonus_amount: 2500 })
    expect(r.xlBonusOver).toBe(35); expect(r.xlBonus).toBe(2500)
    expect(rateSetOf({ driver_day_rate: 1, loader_day_rate: 1, trainee_day_rate: 0, box_day_rate: 0, box_trainee_day_rate: 0, box_round2_day_rate: 0 }).xlBonus).toBe(0)
    expect(xlPayOf({ driverPay: 100, loaderPay: 50, traineePay: 0, boxPay: 0, boxRound2Pay: 0, boxTraineePay: 0, xlBonusPay: 30 })).toBe(180)
  })
})

describe('accountingView — minden kör a saját naptári napján', () => {
  const B = { is_box: true }, X = { is_box: false }
  const row = (o: Partial<{ driver_id: string | null; loader_id: string | null; trainee_id: string | null; work_date: string; round: number; is_box: boolean }>) =>
    ({ driver_id: null, loader_id: null, trainee_id: null, work_date: '2026-12-01', round: 1, is_box: true, ...o })
  it('az éjszakai kör az indulás estéjéhez, a reggeli a saját napjához tartozik', () => {
    expect(isNightRound(row({ round: 1 }))).toBe(true)
    expect(isNightRound(row({ round: 2 }))).toBe(false)
    expect(isNightRound(row({ round: 1, ...X }))).toBe(false)
    expect(roundDay(row({ work_date: '2026-12-01', round: 1 }))).toBe('2026-11-30')
    expect(roundDay(row({ work_date: '2026-12-01', round: 2 }))).toBe('2026-12-01')
    expect(roundDay(row({ work_date: '2026-12-01', round: 1, ...X }))).toBe('2026-12-01')
  })
  it('hónapforduló: a 11.30-án este induló kör november, a 12.01-i reggeli december — a pénz ugyanannyi', () => {
    const shifts = [row({ driver_id: 'a', round: 1, ...B }), row({ driver_id: 'a', round: 2, ...B })]
    const nov = accountingView(shifts, [], monthRange('2026-11'))
    const dec = accountingView(shifts, [], monthRange('2026-12'))
    expect(nov.shifts.map((s) => [s.work_date, s.round, s.second])).toEqual([['2026-11-30', 1, false]])
    expect(dec.shifts.map((s) => [s.work_date, s.round, s.second])).toEqual([['2026-12-01', 2, true]])
    const n = payForDay(buildDayComps(nov.shifts).get('a|2026-11-30'), RATES)
    const d = payForDay(buildDayComps(dec.shifts).get('a|2026-12-01'), RATES)
    expect(n).toMatchObject({ rate: 20000, box: 20000, box2: null, boxUnits: 1, box2Units: 0, label: 'Box sofőr (éjszakai kör)' })
    expect(d).toMatchObject({ rate: 7000, box: null, box2: 7000, boxUnits: 0, box2Units: 1, label: 'Box sofőr (reggeli kör)' })
    // nyers beosztásból (régi szabály) ugyanez a műszak egy napon: 20 000 + 7 000
    expect(payForDay(buildDayComps(shifts).get('a|2026-12-01'), RATES).rate).toBe(n.rate + d.rate)
  })
  it('egymást követő műszakok: egy naptári napon a tegnapi műszak reggelije és a mai éjszakai', () => {
    const shifts = [
      row({ driver_id: 'a', work_date: '2026-11-10', round: 1 }), row({ driver_id: 'a', work_date: '2026-11-10', round: 2 }),
      row({ driver_id: 'a', work_date: '2026-11-11', round: 1 }), row({ driver_id: 'a', work_date: '2026-11-11', round: 2 }),
    ]
    const v = accountingView(shifts, [])
    const comps = buildDayComps(v.shifts)
    expect(payForDay(comps.get('a|2026-11-09'), RATES)).toMatchObject({ rate: 20000, boxUnits: 1, box2Units: 0 })
    expect(payForDay(comps.get('a|2026-11-10'), RATES)).toMatchObject({ rate: 27000, boxUnits: 1, box2Units: 1, rounds: 2, label: 'Box sofőr (2 kör)' })
    expect(payForDay(comps.get('a|2026-11-11'), RATES)).toMatchObject({ rate: 7000, boxUnits: 0, box2Units: 1 })
  })
  it('csak a reggelit viszi (az éjszakait más): alapdíj jár érte', () => {
    const v = accountingView([row({ driver_id: 'a', round: 1 }), row({ driver_id: 'b', round: 2 })], [])
    const comps = buildDayComps(v.shifts)
    expect(payForDay(comps.get('a|2026-11-30'), RATES).rate).toBe(20000)
    expect(payForDay(comps.get('b|2026-12-01'), RATES)).toMatchObject({ rate: 20000, boxUnits: 1, box2Units: 0 })
  })
  it('betanuló: az éjszakai és a reggeli együtt EGY betanuló-nap (az indulás estéjén)', () => {
    const v = accountingView([row({ driver_id: 'a', trainee_id: 't', round: 1 }), row({ driver_id: 'a', trainee_id: 't', round: 2 })], [])
    const comps = buildDayComps(v.shifts)
    expect(payForDay(comps.get('t|2026-11-30'), RATES)).toMatchObject({ rate: 8000, role: 'box_trainee' })
    expect(comps.get('t|2026-12-01')).toBeUndefined()
    // csak a reggelin betanuló: a reggel napja
    const w = accountingView([row({ driver_id: 'a', round: 1 }), row({ driver_id: 'a', trainee_id: 't', round: 2 })], [])
    expect(payForDay(buildDayComps(w.shifts).get('t|2026-12-01'), RATES).rate).toBe(8000)
  })
  it('betanuló: két KÜLÖN műszak ugyanazon a naptári napon két betanuló-nap (reggel betanul, este újra indul)', () => {
    const v = accountingView([
      row({ driver_id: 'a', trainee_id: 't', work_date: '2026-10-20', round: 2 }), // 10.20 reggel
      row({ driver_id: 'a', trainee_id: 't', work_date: '2026-10-21', round: 1 }), // 10.20 este
    ], [])
    const d = payForDay(buildDayComps(v.shifts).get('t|2026-10-20'), RATES)
    expect(d).toMatchObject({ rate: 16000, boxTrainee: 16000, boxTraineeUnits: 2 })
  })
  it('betanuló, aki ugyanabban a műszakban maga is vitt kört: arra a műszakra csak a kör díja jár', () => {
    const v = accountingView([row({ driver_id: 'a', trainee_id: 't', round: 1 }), row({ driver_id: 't', round: 2 })], [])
    const comps = buildDayComps(v.shifts)
    expect(comps.get('t|2026-11-30')).toBeUndefined()
    expect(payForDay(comps.get('t|2026-12-01'), RATES)).toMatchObject({ rate: 20000, boxTrainee: null, boxTraineeUnits: 0 })
    // másik műszakban sofőr, ugyanarra a naptári napra esik: mindkettő jár
    const w = accountingView([
      row({ driver_id: 'a', trainee_id: 't', work_date: '2026-12-01', round: 2 }),
      row({ driver_id: 't', work_date: '2026-12-02', round: 1 }),
    ], [])
    expect(payForDay(buildDayComps(w.shifts).get('t|2026-12-01'), RATES)).toMatchObject({ rate: 28000, box: 20000, boxTrainee: 8000 })
  })
  it('az XL-sor és a nem Box-kör változatlan', () => {
    const xlRow = row({ driver_id: 'a', loader_id: 'b', ...X })
    expect(accountingView([xlRow], []).shifts[0]).toMatchObject({ work_date: '2026-12-01', second: null })
  })
  it('becsekkolás: a műszak minden körét fedezi; beosztás nélkül a saját napja marad', () => {
    const shifts = [row({ driver_id: 'a', round: 1 }), row({ driver_id: 'a', round: 2 }), row({ driver_id: 'n', round: 1 })]
    const cis = [{ user_id: 'a', work_date: '2026-12-01', workspace_id: 'w' }, { user_id: 'n', work_date: '2026-12-01', workspace_id: 'w' }, { user_id: 'z', work_date: '2026-12-01', workspace_id: 'w' }]
    const all = accountingView(shifts, cis).checkins.map((c) => `${c.user_id}|${c.work_date}`).sort()
    expect(all).toEqual(['a|2026-11-30', 'a|2026-12-01', 'n|2026-11-30', 'z|2026-12-01'])
    // novemberre szűrve csak az esti indulású körök napja marad
    expect(accountingView(shifts, cis, monthRange('2026-11')).checkins.map((c) => `${c.user_id}|${c.work_date}`).sort()).toEqual(['a|2026-11-30', 'n|2026-11-30'])
    // a betanuló becsekkolása sem hoz létre „beosztás nélküli” napot a reggelre
    const t = accountingView([row({ driver_id: 'a', trainee_id: 't', round: 1 }), row({ driver_id: 'a', trainee_id: 't', round: 2 })], [{ user_id: 't', work_date: '2026-12-01' }])
    expect(t.checkins.map((c) => c.work_date)).toEqual(['2026-11-30'])
  })
})
