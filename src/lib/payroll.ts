// Hónap-tartomány segédek + bérszámítás típusok
import { todayISO } from './labels'
import { addDays } from './calendar'

export function monthRange(ym: string): { start: string; endExclusive: string; startISO: string; endISO: string } {
  // ym = 'YYYY-MM'
  const [y, m] = ym.split('-').map(Number)
  const start = `${ym}-01`
  const nextM = m === 12 ? 1 : m + 1
  const nextY = m === 12 ? y + 1 : y
  const endExclusive = `${nextY}-${String(nextM).padStart(2, '0')}-01`
  // A timestamptz-szűrőknek (recorded_at) a HELYI hónapkezdet UTC-pillanata kell,
  // különben a hó végi éjszakai rögzítések rossz hónapba esnek.
  const startISO = new Date(y, m - 1, 1).toISOString()
  const endISO = new Date(nextY, nextM - 1, 1).toISOString()
  return { start, endExclusive, startISO, endISO }
}

export function currentYm(): string {
  // Helyi naptár szerint (a toISOString() UTC-je hó 1-jén hajnalban még előző hónapot adna)
  return todayISO().slice(0, 7)
}

// Napi részletek a bérlaphoz: mikor dolgozott és milyen szerepben,
// mikor kapott előleget, és mi a levonás indoka.
export type PayRole = 'driver' | 'loader' | 'box' | 'trainee' | 'box_trainee'
export const payRoleLabel: Record<PayRole, string> = { driver: 'XL sofőr', loader: 'XL rakodó', box: 'Box sofőr', trainee: 'XL betanuló', box_trainee: 'Box betanuló' }
// rounds: Box sofőrnél hány kört vitt aznap (1 vagy 2) — a 2. körre külön díj jár
// label: a nap összetevői szövegesen (pl. „XL sofőr + Box sofőr (1. kör)”), ha több dolgot csinált
export interface WorkedDay { date: string; role: PayRole; rate: number; rounds?: number; label?: string }
export interface AdjustmentItem { date: string; amount: number; reason: string | null }

// Csapat-szintű, szerep szerinti napidíjak: a bér a napi beosztott szerep
// (sofőr/rakodó) szerint áll össze. A ledolgozott napok a becsekkolásból,
// a napi szerep a beosztásból (shift) származik.
export interface PayrollRow {
  userId: string
  name: string
  workspace: string
  workspaceId: string | null
  driverDays: number
  loaderDays: number
  traineeDays: number
  boxDays: number
  boxTraineeDays: number
  boxRound2Days: number
  days: number
  driverRate: number
  loaderRate: number
  traineeRate: number
  boxRate: number
  boxTraineeRate: number
  boxRound2Rate: number
  // A ténylegesen kiszámolt alapbér szerep szerint (a becsekkolás
  // munkaterületének napidíjával) — a napidíj × nap szorzat félrevezető
  // lenne annál, aki több munkaterületen dolgozott
  driverPay: number
  loaderPay: number
  traineePay: number
  boxPay: number
  boxTraineePay: number
  boxRound2Pay: number
  // XL sikerdíj: hány napon járt (a napi sikeres címek száma a küszöb felett volt) és mennyi
  xlBonusDays?: number
  xlBonusPay?: number
  advances: number
  deductions: number
  base: number
  // A bérlapon látható tételek összege (előleg NÉLKÜL) — a bérlap ezzel zár
  earned: number
  // A ténylegesen kifizetendő (a már felvett előleggel csökkentve) — csak adminnak
  total: number
  status: string
  // Beosztás szerinti számításnál: a hónap még hátralévő (jövőbeli) beosztott napjai és azok díja
  futureDays?: number
  futurePay?: number
  workedDays: WorkedDay[]
  advanceItems: AdjustmentItem[]
  deductionItems: AdjustmentItem[]
}

// A kiválasztott munkatárs adott havi előlegeinek összege — a TELJES havi listából,
// nem a munkaterület utolsó N tételéből (LOG-10: abból kieshettek a tag korábbi tételei)
export function sumAdvances(rows: { type: string; amount: number | string; work_date: string }[], ym: string): number {
  return rows.filter((a) => a.type === 'advance' && a.work_date.startsWith(ym)).reduce((x, a) => x + Number(a.amount), 0)
}

// ---- Napi bér: egy ember egy napjának díja a beosztott szerep(ek)ből ----
// A Bérszámítás ÉS az Előleg-képernyő ugyanezt használja, hogy a „ledolgozott napok
// értéke” mindkét helyen ugyanannyi legyen.
// xlBonusOver / xlBonus: XL sikerdíj — ha az autó napi sikeres címeinek száma a küszöb FELETT van, a sofőr és a rakodó
// is megkapja a fix összeget (0 összeg = nincs sikerdíj)
export interface RateSet { driver: number; loader: number; trainee: number; box: number; boxTrainee: number; box2: number; xlBonusOver?: number; xlBonus?: number }
// xlSuccess: az XL autó aznapi sikeres címeinek száma (null / hiányzik = nincs adat)
// boxR1 / boxR2: volt-e aznap éjszakai (1.) / reggeli (2.) Box-köre.
// boxFirst / boxSecond: hány kör megy ALAPDÍJON, és hány a MÁSODIK kör díján. Csak az elszámolási nézetből
// (accountingView) jön; a „második” az, amit valaki ugyanabban a műszakban az éjszakai kör UTÁN visz (a reggeli).
// Ha hiányzik (nyers beosztásból számolva), a régi szabály él: aznap mindkét kör = alapdíj + második kör díja.
// boxTraineeUnits: hány MŰSZAKBAN volt Box-betanuló (műszakonként egy betanuló-nap) — szintén csak az elszámolási nézetből.
export interface DayComp { xlDriver: boolean; xlLoader: boolean; boxR1: boolean; boxR2: boolean; xlTrainee: boolean; boxTrainee: boolean; xlSuccess?: number | null; boxFirst?: number; boxSecond?: number; boxTraineeUnits?: number }
export interface DayPay {
  rate: number
  role: PayRole
  label: string
  rounds?: number
  // szerepenkénti rész-díjak (null = az a szerep aznap nem volt) — a havi bontáshoz
  driver: number | null
  loader: number | null
  box: number | null
  box2: number | null
  // hány kör ment alapdíjon / a második kör díján (0, ha egy sem)
  boxUnits: number
  box2Units: number
  // hány Box betanuló-nap jár aznap (műszakonként egy; 0, ha egy sem)
  boxTraineeUnits: number
  trainee: number | null
  boxTrainee: number | null
  // XL sikerdíj aznap (null = nem járt)
  xlBonus: number | null
}

export interface ShiftLike {
  driver_id: string | null
  loader_id: string | null
  trainee_id: string | null
  work_date: string
  round?: number | null
  // a beosztás sorára mentett jelölés: az a nap Box-autón volt-e (az autó későbbi átsorolása a múltat nem írja át)
  is_box?: boolean | null
  car?: unknown
  // az XL sikerdíjhoz: melyik autón volt (a sikeres címek száma autónként és naponként van meg)
  car_id?: string | null
  // elszámolási nézet: a Box-sofőr köre a műszak MÁSODIK köre-e (true = a második kör díja jár érte)
  second?: boolean | null
}

// Egy XL autó egy napi sikeres címeinek száma
export interface XlResultLike { car_id: string; work_date: string; success_count: number }

// Napi összetevők a beosztásból, kulcs `${userId}|${date}`: egy ember egy napon
// több dolgot is csinálhat (pl. XL sofőr ÉS Box 1. kör) — mindegyik külön díjat kap,
// a nap viszont egy napnak számít
export function buildDayComps(shifts: ShiftLike[], xlResults: XlResultLike[] = []): Map<string, DayComp> {
  const map = new Map<string, DayComp>()
  const successOf = new Map(xlResults.map((x) => [`${x.car_id}|${x.work_date}`, Number(x.success_count)]))
  const compOf = (uid: string, date: string): DayComp => {
    const k = `${uid}|${date}`
    let c = map.get(k)
    if (!c) { c = { xlDriver: false, xlLoader: false, boxR1: false, boxR2: false, xlTrainee: false, boxTrainee: false }; map.set(k, c) }
    return c
  }
  for (const s of shifts) {
    // a sorra mentett jelölés dönt; az autó MAI kategóriája csak tartalék (régi, jelölés nélküli adat)
    const isBox = s.is_box ?? !!(s.car as { category: { box_sheet: boolean } | null } | null)?.category?.box_sheet
    if (s.driver_id) {
      const c = compOf(s.driver_id, s.work_date)
      if (!isBox) c.xlDriver = true
      else {
        if ((s.round ?? 1) === 2) c.boxR2 = true; else c.boxR1 = true
        if (s.second === true) c.boxSecond = (c.boxSecond ?? 0) + 1
        else if (s.second === false) c.boxFirst = (c.boxFirst ?? 0) + 1
      }
    }
    if (s.loader_id) compOf(s.loader_id, s.work_date).xlLoader = true
    // XL sikerdíj: az autó aznapi sikeres címei a sofőrhöz és a rakodóhoz is odakerülnek (betanulóhoz nem)
    const success = !isBox && s.car_id ? successOf.get(`${s.car_id}|${s.work_date}`) : undefined
    if (success != null) for (const uid of [s.driver_id, s.loader_id]) {
      if (!uid) continue
      const c = compOf(uid, s.work_date)
      c.xlSuccess = Math.max(c.xlSuccess ?? 0, success)
    }
    if (s.trainee_id) {
      const c = compOf(s.trainee_id, s.work_date)
      if (!isBox) c.xlTrainee = true
      else { c.boxTrainee = true; if (s.second !== undefined) c.boxTraineeUnits = (c.boxTraineeUnits ?? 0) + 1 }
    }
  }
  return map
}

export function payForDay(c: DayComp | undefined, r: RateSet | undefined): DayPay {
  const out: DayPay = { rate: 0, role: 'loader', label: '', driver: null, loader: null, box: null, box2: null, boxUnits: 0, box2Units: 0, boxTraineeUnits: 0, trainee: null, boxTrainee: null, xlBonus: null }
  const parts: string[] = []
  if (c?.xlDriver) { out.driver = r?.driver ?? 0; out.rate += out.driver; parts.push('XL sofőr'); out.role = 'driver' }
  else if (c?.xlLoader) { out.loader = r?.loader ?? 0; out.rate += out.loader; parts.push('XL rakodó'); out.role = 'loader' }
  // XL sikerdíj: a küszöb FELETTI sikeres címszámnál fix összeg (sofőrnek és rakodónak egyformán)
  if ((c?.xlDriver || c?.xlLoader) && (r?.xlBonus ?? 0) > 0 && c.xlSuccess != null && c.xlSuccess > (r?.xlBonusOver ?? 0)) {
    out.xlBonus = r!.xlBonus!
    out.rate += out.xlBonus
    parts.push(`sikerdíj (${c.xlSuccess} cím)`)
  }
  if (c?.boxR1 || c?.boxR2) {
    // Box-nap díja jár, ha aznap bármelyik kört vitte; a 2. kör díja RÁADÁS, ha UGYANAZON A NAPTÁRI NAPON két kört vitt
    // (a reggelit és az esti indulású éjszakait — lásd accountingView)
    const counted = c.boxFirst != null || c.boxSecond != null
    out.boxUnits = counted ? c.boxFirst ?? 0 : 1
    out.box2Units = counted ? c.boxSecond ?? 0 : c.boxR1 && c.boxR2 ? 1 : 0
    if (out.boxUnits > 0) { out.box = out.boxUnits * (r?.box ?? 0); out.rate += out.box }
    if (out.box2Units > 0) { out.box2 = out.box2Units * (r?.box2 ?? 0); out.rate += out.box2 }
    if (out.boxUnits + out.box2Units > 1) out.rounds = out.boxUnits + out.box2Units
    parts.push(c.boxR1 && c.boxR2 ? 'Box sofőr (2 kör)' : c.boxR2 ? 'Box sofőr (reggeli kör)' : 'Box sofőr (éjszakai kör)')
    if (out.role !== 'driver') out.role = 'box'
  }
  if (c?.xlTrainee && !c.xlDriver && !c.xlLoader) { out.trainee = r?.trainee ?? 0; out.rate += out.trainee; parts.push('XL betanuló'); if (parts.length === 1) out.role = 'trainee' }
  // Box-betanuló: műszakonként egy betanuló-nap. Az elszámolási nézetben az „ugyanabban a műszakban sofőr is volt”
  // eset már ki van szűrve, ezért ott a számláló dönt; nyers beosztásnál a régi szabály: aznap nem vitt Box-kört.
  if (c?.boxTrainee && (c.boxTraineeUnits != null || (!c.boxR1 && !c.boxR2))) {
    out.boxTraineeUnits = c.boxTraineeUnits ?? 1
    out.boxTrainee = out.boxTraineeUnits * (r?.boxTrainee ?? 0); out.rate += out.boxTrainee; parts.push('Box betanuló'); if (parts.length === 1) out.role = 'box_trainee'
  }
  if (parts.length === 0) {
    // Ha nincs beosztott szerep aznap (becsekkolt, de nincs beosztva), rakodóként számoljuk (alacsonyabb díj)
    out.loader = r?.loader ?? 0; out.rate += out.loader; parts.push('XL rakodó (beosztás nélkül)'); out.role = 'loader'
  }
  out.label = parts.join(' + ')
  return out
}

type RateCols = {
  driver_day_rate: number | null; loader_day_rate: number | null; trainee_day_rate: number | null
  box_day_rate: number | null; box_trainee_day_rate: number | null; box_round2_day_rate: number | null
  xl_bonus_over?: number | null; xl_bonus_amount?: number | null
}
export function rateSetOf(r: RateCols): RateSet {
  return {
    driver: Number(r.driver_day_rate ?? 0), loader: Number(r.loader_day_rate ?? 0), trainee: Number(r.trainee_day_rate ?? 0),
    box: Number(r.box_day_rate ?? 0), boxTrainee: Number(r.box_trainee_day_rate ?? 0), box2: Number(r.box_round2_day_rate ?? 0),
    xlBonusOver: Number(r.xl_bonus_over ?? 0), xlBonus: Number(r.xl_bonus_amount ?? 0),
  }
}

// ---- Előleg: mely ledolgozott napok vannak már kifizetve ----
export interface AdvanceLike { type: string; amount: number | string; covered_dates?: string[] | null }
export interface AdvanceCoverage {
  workedCount: number
  workedValue: number
  // előlegként megjelölt (fizetett) ledolgozott napok
  paidDates: Set<string>
  paidCount: number
  // a hónapban eddig felvett előleg összesen (a nap-megjelölés nélküli régi tételekkel együtt)
  advanced: number
  // még adható előleg: a ledolgozott napok értéke mínusz a már felvett előleg (sosem negatív)
  remaining: number
  // a ledolgozott napok hány százaléka van kifizetve: érték szerint, ha van napidíj; különben napok szerint
  percent: number
}

export function advanceCoverage(worked: { date: string; rate: number }[], adjustments: AdvanceLike[]): AdvanceCoverage {
  const workedDates = new Set(worked.map((w) => w.date))
  const workedValue = worked.reduce((s, w) => s + w.rate, 0)
  const paidDates = new Set<string>()
  let advanced = 0
  for (const a of adjustments) {
    if (a.type !== 'advance') continue
    advanced += Number(a.amount)
    for (const d of a.covered_dates ?? []) if (workedDates.has(d)) paidDates.add(d)
  }
  const workedCount = workedDates.size
  const paidCount = paidDates.size
  const ratio = workedValue > 0 ? advanced / workedValue : workedCount > 0 ? paidCount / workedCount : 0
  return {
    workedCount, workedValue, paidDates, paidCount, advanced,
    remaining: Math.max(0, workedValue - advanced),
    percent: Math.min(100, Math.round(ratio * 100)),
  }
}

// Az új előleg ellenőrzése: legfeljebb a még ki nem fizetett ledolgozott napok értékéig mehet.
// null = rendben; különben a hibaüzenet. Napidíj nélkül (0 Ft érték) nincs mihez mérni — átengedjük.
// dayWord: milyen napokból számolunk ('ledolgozott' = becsekkolás szerint, 'beosztott' = beosztás szerint).
export function advanceLimitError(amount: number, cov: AdvanceCoverage, fmt: (n: number) => string = String, dayWord = 'ledolgozott'): string | null {
  if (cov.workedCount === 0) return `Ebben a hónapban még nincs ${dayWord} napja — előleg csak ${dayWord} napra adható.`
  if (cov.workedValue <= 0) return null
  if (amount > cov.remaining) {
    return cov.remaining <= 0
      ? `A ${dayWord} napjai már teljes egészében ki vannak fizetve előlegként.`
      : `Legfeljebb ${fmt(cov.remaining)} adható: a ${dayWord} napok értéke ${fmt(cov.workedValue)}, ebből már felvett ${fmt(cov.advanced)}.`
  }
  return null
}

// ---- Előleg: miből adható — becsekkolás vagy beosztás szerint ----
export type AdvanceBasis = 'checkin' | 'schedule'

// A napok, amelyekből előleg adható a hónapban:
//  - 'checkin': amikor a munkatárs becsekkolt (ez a bérszámítás alapja);
//  - 'schedule': amikre be volt osztva (sofőr / rakodó / betanuló), legfeljebb a mai napig —
//    jövőbeli beosztásra nem adható előleg.
export function advanceDays(basis: AdvanceBasis, userId: string, checkinDates: string[], shifts: ShiftLike[], today: string): string[] {
  const dates = basis === 'checkin'
    ? checkinDates
    : shifts.filter((s) => s.work_date <= today && (s.driver_id === userId || s.loader_id === userId || s.trainee_id === userId)).map((s) => s.work_date)
  return [...new Set(dates)].sort()
}

// A tétel alap-dátuma a kiválasztott hónapban: az aktuális hónapban a mai nap, korábbiban a hónap utolsó napja
export function defaultDateForMonth(ym: string, today: string): string {
  if (ym === today.slice(0, 7)) return today
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
}

// Az előleg ELSZÁMOLÁSI dátuma (work_date) a kifizetés napjából: a kiválasztott hónapon belül
// maga a kifizetés napja; ha a kifizetés a hónapon kívül esik (pl. novemberben fizetett októberi
// előleg), a hónap legközelebbi napja. A kifizetés napja külön tárolódik (paid_on).
export function accountingDate(ym: string, paidOn: string): string {
  const { start } = monthRange(ym)
  const [y, m] = ym.split('-').map(Number)
  const end = `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
  return paidOn < start ? start : paidOn > end ? end : paidOn
}

// ---- Bérszámítás: mely napok fizetendők ----
// userId → (dátum → munkaterület). 'checkin': a becsekkolt napok; 'schedule': a beosztott napok
// a mai napig (paid), a hónap hátralévő beosztott napjai külön (future) — azok csak tervként látszanak.
export type DayMap = Map<string, Map<string, string>>
export interface CheckinLike { user_id: string; work_date: string; workspace_id: string }
export interface PayShiftLike extends ShiftLike { workspace_id: string }

export function payrollDays(basis: AdvanceBasis, checkins: CheckinLike[], shifts: PayShiftLike[], today: string): { paid: DayMap; future: DayMap } {
  const paid: DayMap = new Map()
  const future: DayMap = new Map()
  const add = (map: DayMap, uid: string | null, date: string, wsId: string) => {
    if (!uid) return
    if (!map.has(uid)) map.set(uid, new Map())
    map.get(uid)!.set(date, wsId)
  }
  if (basis === 'schedule') {
    for (const s of shifts) {
      const map = s.work_date <= today ? paid : future
      add(map, s.driver_id, s.work_date, s.workspace_id); add(map, s.loader_id, s.work_date, s.workspace_id); add(map, s.trainee_id, s.work_date, s.workspace_id)
    }
  } else {
    for (const c of checkins) add(paid, c.user_id, c.work_date, c.workspace_id)
  }
  return { paid, future }
}

// ---- ELSZÁMOLÁSI NÉZET: minden kör a SAJÁT naptári napján ----
// A beosztásban egy Box-műszak egy „munkanap” (work_date = a reggel napja): az 1. kör az ÉJSZAKAI, ami előző este
// indul, a 2. kör a REGGELI. Az elszámolás viszont naptári nap szerint megy: a hétfő este induló éjszakai kör
// HÉTFŐHÖZ tartozik, a kedd reggeli KEDDHEZ — hónapfordulón a kettő más hónapba esik.
// A bér, az előleg és a havi kimutatások ezért NEM a nyers beosztásból, hanem ebből a nézetből számolnak.
// A Box-körök szokásos indulása (kiíráshoz): az éjszakai este, a reggeli hajnalban
export const NIGHT_START = '23:30'
export const MORNING_START = '5:30'
const isBoxRow = (s: ShiftLike): boolean => s.is_box ?? !!(s.car as { category: { box_sheet: boolean } | null } | null)?.category?.box_sheet
// Éjszakai kör-e a sor (Box-sor 1. köre)
export function isNightRound(s: ShiftLike): boolean { return isBoxRow(s) && (s.round ?? 1) === 1 }
// A kör naptári napja: az éjszakai az indulás estéje (a munkanap előtti nap), minden más a munkanap
export function roundDay(s: ShiftLike): string { return isNightRound(s) ? addDays(s.work_date, -1) : s.work_date }

// A lekérdezés tartománya az elszámolási nézethez: a hónap napjai ÉS a következő nap (annak az éjszakai köre
// még ebbe a hónapba esik). A szűrés: work_date >= start és work_date <= endInclusive.
export function accountingFetchRange(range: { start: string; endExclusive: string }): { start: string; endInclusive: string } {
  return { start: range.start, endInclusive: range.endExclusive }
}

// A nyers beosztás és becsekkolás átírása naptári napokra, a megadott tartományra szűrve.
//  - Box éjszakai kör: egy nappal korábbra kerül.
//  - Betanuló: műszakonként EGY betanuló-nap — ha valaki az éjszakai és a reggeli körön is betanul, a reggeli
//    sorról lekerül (a nap az éjszakaié, vagyis az indulás estéjéé). Két KÜLÖN műszak (pl. reggel betanul, este
//    újra indul) két betanuló-nap, akkor is, ha ugyanarra a naptári napra esik.
//  - Becsekkolás: egy becsekkolás a műszak MINDEN körét fedezi — az éjszakait az előző napon is. Akinek arra a
//    munkanapra nincs beosztása, annál a becsekkolás napja marad.
export function accountingView<S extends ShiftLike, C extends { user_id: string; work_date: string }>(
  shifts: S[], checkins: C[], range?: { start: string; endExclusive: string },
): { shifts: (S & { second: boolean | null })[]; checkins: C[] } {
  const inRange = (d: string) => !range || (d >= range.start && d < range.endExclusive)
  const nightTrainee = new Set<string>()
  // sofőr + munkanap, ahol az éjszakai kört is ő vitte → a reggeli köre a műszak MÁSODIK köre
  const nightDriver = new Set<string>()
  // sofőr + munkanap: aki a műszakban maga is vitt Box-kört, annak arra a műszakra nem jár betanuló-nap
  const boxDriver = new Set<string>()
  for (const s of shifts) {
    if (isBoxRow(s) && s.driver_id) boxDriver.add(`${s.driver_id}|${s.work_date}`)
    if (!isNightRound(s)) continue
    if (s.trainee_id) nightTrainee.add(`${s.trainee_id}|${s.work_date}`)
    if (s.driver_id) nightDriver.add(`${s.driver_id}|${s.work_date}`)
  }
  const outShifts: (S & { second: boolean | null })[] = []
  // ember + munkanap → mely naptári napokra esik a munkája (a becsekkolás ezekre a napokra számít)
  const daysOf = new Map<string, Set<string>>()
  for (const s of shifts) {
    const box = isBoxRow(s)
    const day = roundDay(s)
    const trainee = box && s.trainee_id && (boxDriver.has(`${s.trainee_id}|${s.work_date}`) || ((s.round ?? 1) === 2 && nightTrainee.has(`${s.trainee_id}|${s.work_date}`))) ? null : s.trainee_id
    for (const uid of [s.driver_id, s.loader_id, trainee]) {
      if (!uid) continue
      const k = `${uid}|${s.work_date}`
      if (!daysOf.has(k)) daysOf.set(k, new Set())
      daysOf.get(k)!.add(day)
    }
    if (!inRange(day)) continue
    const second = box && s.driver_id ? (s.round ?? 1) === 2 && nightDriver.has(`${s.driver_id}|${s.work_date}`) : null
    outShifts.push({ ...s, work_date: day, trainee_id: trainee, second })
  }
  const outCheckins: C[] = []
  for (const c of checkins) {
    const days = daysOf.get(`${c.user_id}|${c.work_date}`)
    if (!days) { if (inRange(c.work_date)) outCheckins.push(c); continue }
    for (const d of days) if (inRange(d)) outCheckins.push(d === c.work_date ? c : { ...c, work_date: d })
  }
  return { shifts: outShifts, checkins: outCheckins }
}

// ---- Bér bontása: XL (sofőr, rakodó, betanuló) és AlzaBox (napi kör, második kör, Box-betanuló) ----
type PayParts = Pick<PayrollRow, 'driverPay' | 'loaderPay' | 'traineePay' | 'boxPay' | 'boxRound2Pay' | 'boxTraineePay' | 'xlBonusPay'>
export const xlPayOf = (r: PayParts): number => r.driverPay + r.loaderPay + r.traineePay + (r.xlBonusPay ?? 0)
export const boxPayOf = (r: PayParts): number => r.boxPay + r.boxRound2Pay + r.boxTraineePay
