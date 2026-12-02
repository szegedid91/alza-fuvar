// Hónapzárás előtti ellenőrzőlista: ami a bért torzíthatja, zárás ELŐTT derüljön ki.
//  - Box-kör emberrel, de járat nélkül;
//  - ugyanaz az ember egy műszakban több autón;
//  - több előleg, mint amennyit a hónapban megkeresett;
//  - a hónap még nem ért véget.
// A napok NAPTÁRI napok (az éjszakai kör az indulás estéjén), ahogy a bér is számol.
import { dayNameOf, scheduleWarnings, type PlanShift } from './dayPlan'

export interface CloseGroup { title: string; lines: string[] }
export interface CloseRow { name: string; base: number; advances: number; deductions: number }

const dm = (iso: string) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}.`

export function monthCloseChecks(a: {
  ym: string; today: string
  // a hónap munkanapjai ÉS a hónap utáni első nap (annak az éjszakai köre a hónap utolsó estéjén indul)
  shifts: PlanShift[]
  nameOf: (userId: string) => string
  plateOf: (carId: string) => string
  rows: CloseRow[]
  fmt?: (n: number) => string
  // miből számol a „megkeresett” összeg (pl. 'becsekkolás' / 'beosztás') — kiírjuk, mert a kettő nagyon eltérhet
  basisLabel?: string
}): CloseGroup[] {
  const fmt = a.fmt ?? ((n: number) => `${Math.round(n)} Ft`)
  const inMonth = (d: string) => d.slice(0, 7) === a.ym
  // időrendben: nap, azon belül reggel → este
  const partRank = { '': 0, reggel: 1, este: 2 } as const
  const w = scheduleWarnings(a.shifts, { routes: [], nameOf: a.nameOf, plateOf: a.plateOf, crewOf: () => 1 }).filter((x) => inMonth(x.day))
    .sort((x, y) => x.day.localeCompare(y.day) || partRank[x.part] - partRank[y.part] || x.text.localeCompare(y.text, 'hu'))
  const line = (x: (typeof w)[number]) => `${dm(x.day)} ${dayNameOf(x.day)}${x.part ? ` ${x.part}` : ''} — ${x.text}`
  const groups: CloseGroup[] = []
  const noRoute = w.filter((x) => x.kind === 'no-route').map(line)
  if (noRoute.length) groups.push({ title: `Járat nélküli kör (${noRoute.length})`, lines: noRoute })
  const dup = w.filter((x) => x.kind === 'dup').map(line)
  if (dup.length) groups.push({ title: `Duplán beosztott ember (${dup.length})`, lines: dup })
  const over = a.rows.filter((r) => r.advances > r.base - r.deductions && r.advances > 0)
    .map((r) => `${r.name} — előleg ${fmt(r.advances)}, megkeresett ${fmt(r.base - r.deductions)} (többlet ${fmt(r.advances - (r.base - r.deductions))})`)
  if (over.length) groups.push({ title: `Több előleg, mint amennyit megkeresett (${over.length})${a.basisLabel ? ` — ${a.basisLabel} szerint számolva` : ''}`, lines: over })
  if (a.today.slice(0, 7) === a.ym) {
    const [y, m] = a.ym.split('-').map(Number)
    const left = new Date(y, m, 0).getDate() - Number(a.today.slice(8, 10))
    groups.push({ title: 'A hónap még tart', lines: [left > 0 ? `Még ${left} nap van hátra — zárás után a hátralévő napok beosztása és előlege sem rögzíthető.` : 'Ma van a hónap utolsó napja — az esti indulású kör még ehhez a hónaphoz tartozik.'] })
  } else if (a.today.slice(0, 7) < a.ym) {
    groups.push({ title: 'A hónap még el sem kezdődött', lines: ['Jövőbeli hónapot nem érdemes zárolni.'] })
  }
  return groups
}
