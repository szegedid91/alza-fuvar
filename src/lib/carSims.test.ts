import { describe, expect, it } from 'vitest'
import { cleanCode, cleanIccid, cleanManagerFields, iccidTail, managerSees, maskCode, maskSecret } from './carSims'

describe('SIM-kártyák', () => {
  it('a kódból és a kártyaszámból csak a számjegyek maradnak; az üres érték null', () => {
    expect(cleanCode(' 12 34 ')).toBe('1234')
    expect(cleanCode('12-34-56-78')).toBe('12345678')
    expect(cleanCode('')).toBeNull()
    expect(cleanCode('abc')).toBeNull()
    expect(cleanIccid('8936 3043 2510 1266 261')).toBe('8936304325101266261')
    expect(cleanIccid('  ')).toBeNull()
  })
  it('a kártya az utolsó négy jegyéről ismerhető fel; a takart kód annyi pont, ahány jegy', () => {
    expect(iccidTail('8936304325101266261')).toBe('…6261')
    expect(iccidTail(null)).toBe('')
    expect(maskCode('1234')).toBe('••••')
    expect(maskCode('12345678')).toBe('••••••••')
    expect(maskCode(null)).toBe('—')
    // a kiosk jelszó takarva mindig ugyanolyan hosszú — a hossza se áruljon el semmit
    expect(maskSecret('ab')).toBe('••••••••')
    expect(maskSecret('nagyon-hosszu-jelszo-123')).toBe('••••••••')
    expect(maskSecret(null)).toBe('—')
  })
  it('a menedzserrel megosztott kódok: csak ismert kulcs, rögzített sorrendben', () => {
    expect(cleanManagerFields(['puk', 'iccid', 'pin'])).toEqual(['pin', 'puk'])
    expect(managerSees(['puk', 'pin'])).toBe('PIN, PUK')
    expect(managerSees([])).toBe('semmit — a kártyát sem látja')
  })
})
