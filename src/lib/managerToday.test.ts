import { describe, it, expect } from 'vitest'
import { crewState, planStatus } from './managerToday'

describe('crewState — hol tart a páros / futár', () => {
  const s = (kinds: string[], o: Partial<{ checkedIn: boolean; checkedOut: boolean; isBox: boolean }> = {}) =>
    crewState({ kinds, checkedIn: false, checkedOut: false, isBox: true, ...o }).label
  it('jelzés nélkül, elindulva, becsekkolva, a raktárban', () => {
    expect(s([])).toBe('még nem jelzett')
    expect(s(['set_off'])).toBe('elindult')
    expect(s(['set_off'], { checkedIn: true })).toBe('becsekkolt')
    expect(s(['set_off', 'arrived'], { checkedIn: true })).toBe('a raktárban')
  })
  it('Box: az első kiindulás az éjszakai, a második a reggeli kör', () => {
    expect(s(['arrived', 'departed'], { checkedIn: true })).toBe('úton · éjszakai kör')
    expect(s(['arrived', 'departed', 'done'], { checkedIn: true })).toBe('járat kész')
    expect(s(['arrived', 'departed', 'done', 'settled', 'arrived', 'departed'], { checkedIn: true })).toBe('úton · reggeli kör')
    expect(s(['departed'], { checkedIn: true, isBox: false })).toBe('úton')
  })
  it('az autó lerakása után végzett; a hibajelzés nem számít fázisnak', () => {
    expect(s(['departed', 'done', 'settled'], { checkedIn: true, checkedOut: true })).toBe('végzett')
    expect(s(['arrived', 'departed', 'issue'], { checkedIn: true })).toBe('úton · éjszakai kör')
  })
})

describe('planStatus', () => {
  it('nincs megírva / nézd meg / kész', () => {
    expect(planStatus(0, 0)).toEqual({ text: 'még nincs megírva', tone: 'warning' })
    expect(planStatus(6, 2).text).toBe('6 autó beosztva, 2 dolgot nézz meg')
    expect(planStatus(7, 0)).toEqual({ text: 'kész, 7 autó beosztva', tone: 'success' })
  })
})
