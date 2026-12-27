import {describe,it,expect} from 'vitest'
import {tanzaniaDate,reportRange} from '../../src/lib/reportDates'
describe('Tanzania report dates',()=>{
  it('uses Tanzania day and rollover rather than UTC',()=>{
    expect(tanzaniaDate(new Date('2026-12-31T21:05:00Z'))).toBe('2027-01-01')
    expect(reportRange('last','2027-01-01','','')).toEqual({from:'2026-12-01',to:'2027-01-01'})
    expect(reportRange('month','2027-01-01','','')).toEqual({from:'2027-01-01',to:'2027-01-02'})
  })
  it('includes the last custom day and rejects invalid and excessive ranges',()=>{
    expect(reportRange('custom','2026-12-28','2026-12-01','2026-12-15')).toEqual({from:'2026-12-01',to:'2026-12-16'})
    expect(reportRange('custom','2026-12-28','2026-12-28','2026-12-01')).toBeNull()
    expect(reportRange('custom','2026-12-28','2025-01-01','2026-12-01')).toBeNull()
    expect(reportRange('custom','2026-12-28','2026-12-01','2026-12-29')).toBeNull()
  })
})
