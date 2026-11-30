// Autók SIM-kártyái: telefonszám, kártyaszám és a kódok (PIN, PIN2, PUK, PUK2).
// Csak az admin látja és szerkeszti; a menedzser kártyánként csak azt a kódot látja, amit az admin megosztott vele.
export type SimCodeKey = 'pin' | 'pin2' | 'puk' | 'puk2'
export const SIM_CODES: { key: SimCodeKey; label: string }[] = [
  { key: 'pin', label: 'PIN' },
  { key: 'pin2', label: 'PIN2' },
  { key: 'puk', label: 'PUK' },
  { key: 'puk2', label: 'PUK2' },
]

export interface CarSim {
  id: string
  car_id: string | null
  label: string | null
  phone: string | null
  iccid: string | null
  pin: string | null
  pin2: string | null
  puk: string | null
  puk2: string | null
  manager_fields: string[]
  note?: string | null
  // a telefon kiosk-módjának jelszava — CSAK az admin kapja meg a szervertől, a menedzser soha
  kiosk_password?: string | null
}

// a kód csak számjegy lehet (a beírt szóközök, kötőjelek kiesnek); üres → null
export function cleanCode(v: string): string | null {
  const t = v.replace(/\D/g, '').slice(0, 12)
  return t === '' ? null : t
}
// kártyaszám: csak számjegyek (a SIM-en 19–20 jegy)
export function cleanIccid(v: string): string | null {
  const t = v.replace(/\D/g, '').slice(0, 22)
  return t === '' ? null : t
}
// a kártyaszám utolsó négy jegye — erről ismerhető fel a kártya
export const iccidTail = (iccid: string | null | undefined): string => (iccid ? `…${iccid.slice(-4)}` : '')
// takart kód: annyi pont, ahány jegy
export const maskCode = (code: string | null | undefined): string => (code ? '•'.repeat(code.length) : '—')
// a megosztott kódok érvényes, rendezett listája (ismeretlen kulcs kiesik)
export function cleanManagerFields(fields: string[]): SimCodeKey[] {
  return SIM_CODES.map((c) => c.key).filter((k) => fields.includes(k))
}
// mit lát a menedzser ennél a kártyánál: „PIN, PUK” vagy „semmit”
export function managerSees(fields: string[]): string {
  const f = cleanManagerFields(fields)
  return f.length === 0 ? 'semmit — a kártyát sem látja' : f.map((k) => SIM_CODES.find((c) => c.key === k)!.label).join(', ')
}

// takart jelszó: mindig nyolc pont (a hossza se látsszon); üresen gondolatjel
export const maskSecret = (v: string | null | undefined): string => (v ? '••••••••' : '—')
