// Egy beosztás-cella (autó + munkanap + kör) mentése a szerverre — a heti tábla és a napi nézet közös mentése.
// A módosítás alapja a SZERVER aktuális sora, nem a cache (LOG-07) — így két vezető / két fül nem írja felül egymás
// beírását (korábban mind a négy mező a régi cache-ből ment vissza).
import { supabase } from './supabase'
import { nextShiftValues, isEmptyShift, type ShiftField, type ShiftPeople } from './shiftCell'

export async function saveShiftCell(a: {
  carId: string; date: string; round: number
  field: ShiftField; value: string; extra?: Partial<ShiftPeople>
  // vegyes (kategória nélküli) autónál: Box-sor-e — kategóriás autónál a szerver állítja be (hagyd üresen)
  isBox?: boolean
  ws: string; uid: string
}): Promise<void> {
  const { data: cur, error: curErr } = await supabase.from('shifts').select('id, driver_id, loader_id, trainee_id, route_id')
    .eq('car_id', a.carId).eq('work_date', a.date).eq('round', a.round).maybeSingle()
  if (curErr) throw curErr
  const next = nextShiftValues(cur, a.field, a.value, a.extra)
  // LOG-28: járat személy nélkül nem menthető — ne tűnjön el csendben
  if (a.field === 'route_id' && a.value && isEmptyShift(next)) throw new Error('Előbb válassz sofőrt vagy rakodót, utána a járatot.')
  if (isEmptyShift(next)) {
    // Minden mező üres → a napi (köri) beosztás törlődik
    if (cur) {
      const { error } = await supabase.from('shifts').delete().eq('id', cur.id)
      if (error) throw error
    }
  } else if (cur) {
    const { error } = await supabase.from('shifts').update(next).eq('id', cur.id)
    if (error) throw error
  } else {
    const { error } = await supabase.from('shifts').upsert({
      workspace_id: a.ws, work_date: a.date, car_id: a.carId, round: a.round,
      ...next, created_by: a.uid,
      ...(a.isBox != null ? { is_box: a.isBox } : {}),
    }, { onConflict: 'car_id,work_date,round' })
    if (error) throw error
  }
}

// A mentés hibaüzenete olvashatóan (a „járat foglalt” szerver-hiba kódja nélkül)
export function shiftSaveError(msg: string): string {
  return /ROUTE_TAKEN/.test(msg) ? msg.replace(/^.*ROUTE_TAKEN:\s*/, 'Nem menthető: ') : msg
}
