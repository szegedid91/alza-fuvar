// Kéri-e az app az autó körbefotózását becsekkolás után — munkaterületenként az admin kapcsolja.
// Régi (a kapcsoló előtti) tárolt adatnál a mező hiányzik: az bekapcsoltnak számít, ahogy eddig is működött.
export interface InspectionRule {
  require_inspection?: boolean | null
  // a legutóbbi BEkapcsolás ideje: aki ennél korábban csekkolt be, attól a visszakapcsolás nem kér utólag fotót
  inspection_required_from?: string | null
}

export function inspectionRequiredFor(rule: InspectionRule | null | undefined, checkedInAt?: string | null): boolean {
  if (rule?.require_inspection === false) return false
  const from = rule?.inspection_required_from
  if (from && checkedInAt && new Date(checkedInAt).getTime() < new Date(from).getTime()) return false
  return true
}

// Zárva van-e még a nap a körbefotózás miatt: van becsekkolás, kell a fotó, és se fotó, se vezetői engedély
export function inspectionPending(today: {
  checkin: { inspection_waived_at: string | null } | null
  inspectionDone: boolean
  inspectionRequired?: boolean
} | null | undefined): boolean {
  if (!today?.checkin) return false
  if (today.inspectionRequired === false) return false
  return !today.inspectionDone && !today.checkin.inspection_waived_at
}
