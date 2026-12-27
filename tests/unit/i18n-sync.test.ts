import {describe,it,expect,afterEach} from 'vitest'
import {tr,changeUiLanguage,localizeCountry,uiError} from '../../src/lib/i18n'
import {operationalPollInterval,isOperationalQuery} from '../../src/lib/liveSync'
describe('Swahili and live data rules',()=>{
  afterEach(async()=>{await changeUiLanguage('sw')})
  it('localizes screen labels and errors while retaining unknown user data',async()=>{
    await changeUiLanguage('sw')
    expect(tr('Guest requests')).toBe('Maombi ya wageni')
    expect(tr('Pending')).toBe('Inasubiri')
    expect(tr('Cash')).toBe('Taslimu')
    expect(tr('Mtwiwila Lodge')).toBe('Mtwiwila Lodge')
    expect(localizeCountry('TZ','Tanzania')).toBe('Tanzania')
    expect(uiError('Invalid login credentials')).toBe('Taarifa za kuingia si sahihi.')
    expect(uiError('permission denied for relation guests')).toBe('Huna ruhusa ya kufanya kitendo hiki.')
    await changeUiLanguage('en')
    expect(tr('Guest requests')).toBe('Guest requests')
    expect(tr('Cash')).toBe('Cash')
  })
  it('polls guest requests and stays faster than other operational queries, never location catalogs',()=>{
    expect(operationalPollInterval(['guest-inbox','lodge'])).toBe(5000)
    expect(operationalPollInterval(['guest-stay-status','lodge','secret'])).toBe(5000)
    expect(operationalPollInterval(['reception-rooms','lodge'])).toBe(15000)
    expect(operationalPollInterval(['owner-ledger','lodge'])).toBe(15000)
    expect(isOperationalQuery(['owner-setup-location','ward'])).toBe(false)
    expect(operationalPollInterval(['guest-locations','REGION'])).toBe(false)
  })
})
