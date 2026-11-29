import { describe, expect, it } from 'vitest'
import { inspectionPending, inspectionRequiredFor } from './inspectionRule'

describe('inspectionRequiredFor', () => {
  it('alapból kell a körbefotózás (hiányzó vagy ismeretlen beállításnál is)', () => {
    expect(inspectionRequiredFor(null)).toBe(true)
    expect(inspectionRequiredFor(undefined, '2026-11-29T05:00:00Z')).toBe(true)
    expect(inspectionRequiredFor({}, '2026-11-29T05:00:00Z')).toBe(true)
    expect(inspectionRequiredFor({ require_inspection: true, inspection_required_from: null }, '2026-11-29T05:00:00Z')).toBe(true)
  })
  it('kikapcsolva senkitől nem kér fotót', () => {
    expect(inspectionRequiredFor({ require_inspection: false })).toBe(false)
    expect(inspectionRequiredFor({ require_inspection: false, inspection_required_from: '2026-11-01T00:00:00Z' }, '2026-11-29T05:00:00Z')).toBe(false)
  })
  it('visszakapcsolás után csak az azóta becsekkolóktól kér', () => {
    const rule = { require_inspection: true, inspection_required_from: '2026-11-29T10:00:00Z' }
    expect(inspectionRequiredFor(rule, '2026-11-29T05:30:00Z')).toBe(false) // már úton van, nem zárjuk ki
    expect(inspectionRequiredFor(rule, '2026-11-29T10:00:00Z')).toBe(true)
    expect(inspectionRequiredFor(rule, '2026-11-29T18:20:00Z')).toBe(true)
    expect(inspectionRequiredFor(rule)).toBe(true) // még nem csekkolt be: a következő becsekkolásnál kell
  })
})

describe('inspectionPending', () => {
  const ci = { inspection_waived_at: null }
  it('becsekkolás nélkül nincs zár', () => {
    expect(inspectionPending(null)).toBe(false)
    expect(inspectionPending({ checkin: null, inspectionDone: false })).toBe(false)
  })
  it('becsekkolva, fotó és engedély nélkül zárva', () => {
    expect(inspectionPending({ checkin: ci, inspectionDone: false })).toBe(true)
    expect(inspectionPending({ checkin: ci, inspectionDone: false, inspectionRequired: true })).toBe(true)
  })
  it('fotóval vagy vezetői engedéllyel nyitva', () => {
    expect(inspectionPending({ checkin: ci, inspectionDone: true })).toBe(false)
    expect(inspectionPending({ checkin: { inspection_waived_at: '2026-11-29T05:40:00Z' }, inspectionDone: false })).toBe(false)
  })
  it('kikapcsolt körbefotózásnál soha nincs zár', () => {
    expect(inspectionPending({ checkin: ci, inspectionDone: false, inspectionRequired: false })).toBe(false)
  })
})
