// A vezető kezdőlapjának „Ma” része: egy páros / futár állapota a becsekkolásból és a jelzéseiből.
export type CrewTone = 'muted' | 'info' | 'success'
export interface CrewState { label: string; tone: CrewTone }

// kinds: a nap jelzései IDŐRENDBEN (set_off, arrived, departed, done, settled, issue…)
export function crewState(a: { kinds: string[]; checkedIn: boolean; checkedOut: boolean; isBox: boolean }): CrewState {
  if (a.checkedOut) return { label: 'végzett', tone: 'success' }
  const flow = a.kinds.filter((k) => k === 'set_off' || k === 'arrived' || k === 'departed' || k === 'done' || k === 'settled')
  const last = flow[flow.length - 1]
  if (last === 'departed') {
    // Box-műszak: az első kiindulás az éjszakai, a második a reggeli kör
    const n = flow.filter((k) => k === 'departed').length
    return { label: a.isBox ? `úton · ${n >= 2 ? 'reggeli' : 'éjszakai'} kör` : 'úton', tone: 'info' }
  }
  if (last === 'done') return { label: 'járat kész', tone: 'success' }
  if (last === 'settled') return { label: 'elszámolt', tone: 'success' }
  if (last === 'arrived') return { label: 'a raktárban', tone: 'info' }
  if (a.checkedIn) return { label: 'becsekkolt', tone: 'info' }
  if (last === 'set_off') return { label: 'elindult', tone: 'info' }
  return { label: 'még nem jelzett', tone: 'muted' }
}

// A következő nap beosztásának állapota egy mondatban
export function planStatus(crews: number, warnings: number): { text: string; tone: 'muted' | 'warning' | 'success' } {
  if (crews === 0) return { text: 'még nincs megírva', tone: 'warning' }
  if (warnings > 0) return { text: `${crews} autó beosztva, ${warnings} dolgot nézz meg`, tone: 'warning' }
  return { text: `kész, ${crews} autó beosztva`, tone: 'success' }
}
