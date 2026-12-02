// Heti beosztás-tábla: egy cella (sofőr/rakodó/betanuló/járat) módosításának
// kiszámítása a SZERVERRŐL frissen olvasott sorból — nem a cache-ből (LOG-07:
// két vezető / két fül egymás módosítását törölte, mert a régi cache alapján
// mind a négy mezőt visszaírtuk).
export type ShiftPeople = { driver_id: string | null; loader_id: string | null; trainee_id: string | null; route_id: string | null }
export type ShiftField = keyof ShiftPeople

export function nextShiftValues(current: ShiftPeople | null, field: ShiftField, value: string, extra?: Partial<ShiftPeople>): ShiftPeople {
  return {
    driver_id: current?.driver_id ?? null, loader_id: current?.loader_id ?? null, trainee_id: current?.trainee_id ?? null,
    route_id: current?.route_id ?? null,
    [field]: value || null,
    ...(extra ?? {}),
  }
}

// Üres a cella (senki nincs rajta) → a sor törlendő
export function isEmptyShift(v: ShiftPeople): boolean {
  return !v.driver_id && !v.loader_id && !v.trainee_id
}

// ---- Box-műszak: az éjszakai kör embere egyből viszi a másnap reggelit is ----
// A vezető az ÉJSZAKAI körre ír be valakit; a reggeli (ugyanannak a műszaknak a 2. köre) magától követi,
// amíg „össze van kötve” vele: üres, vagy ugyanaz az ember van rajta, aki eddig az éjszakain volt.
// Ha a reggelire a vezető MÁST írt be (más viszi a reggelit), azt nem írjuk felül.
export interface LinkedEdit { field: ShiftField; value: string; extra?: Partial<ShiftPeople> }

export function linkedMorningEdit(
  nightBefore: ShiftPeople | null, morning: ShiftPeople | null, field: ShiftField, value: string,
  // az éjszakai járathoz szokásos reggeli járat (pl. R → G); null, ha nincs minta vagy a járat aznap reggel foglalt
  routeHint: (nightRouteId: string) => string | null = () => null,
): LinkedEdit | null {
  const nightDriver = nightBefore?.driver_id ?? null
  if (field === 'driver_id') {
    const linked = !morning?.driver_id || morning.driver_id === nightDriver
    if (!linked || (morning?.driver_id ?? '') === value) return null
    // új reggeli sor: az éjszakai betanulója is megy tovább
    const trainee = value && !morning && nightBefore?.trainee_id ? { trainee_id: nightBefore.trainee_id } : undefined
    return { field, value, ...(trainee ? { extra: trainee } : {}) }
  }
  // a többi mező csak akkor követ, ha a reggelit UGYANAZ viszi, aki az éjszakait
  const samePerson = !!morning?.driver_id && morning.driver_id === nightDriver
  if (!samePerson) return null
  if (field === 'trainee_id') {
    const linked = !morning!.trainee_id || morning!.trainee_id === (nightBefore?.trainee_id ?? null)
    return linked && (morning!.trainee_id ?? '') !== value ? { field, value } : null
  }
  if (field === 'route_id') {
    if (!value) return null
    const prevHint = nightBefore?.route_id ? routeHint(nightBefore.route_id) : null
    const linked = !morning!.route_id || morning!.route_id === prevHint
    const hint = routeHint(value)
    return linked && hint && hint !== morning!.route_id ? { field, value: hint } : null
  }
  return null
}

// Melyik éjszakai járathoz melyik reggeli járat szokott tartozni — a korábbi műszakokból tanulva
// (ugyanaz az ember, ugyanaz az autó, ugyanaz a munkanap; a legfrissebb műszak dönt).
export interface PairRow { car_id: string; work_date: string; round: number | null; driver_id: string | null; route_id: string | null; is_box?: boolean | null }
export function routePairs(rows: PairRow[]): Map<string, string> {
  const nights = new Map<string, PairRow>()
  for (const r of rows) if (r.is_box !== false && (r.round ?? 1) === 1 && r.route_id && r.driver_id) nights.set(`${r.car_id}|${r.work_date}`, r)
  const pairs = new Map<string, { to: string; at: string }>()
  for (const m of rows) {
    if (m.is_box === false || (m.round ?? 1) !== 2 || !m.route_id || !m.driver_id) continue
    const n = nights.get(`${m.car_id}|${m.work_date}`)
    if (!n || n.driver_id !== m.driver_id) continue
    const cur = pairs.get(n.route_id!)
    if (!cur || m.work_date >= cur.at) pairs.set(n.route_id!, { to: m.route_id, at: m.work_date })
  }
  return new Map([...pairs].map(([k, v]) => [k, v.to]))
}
