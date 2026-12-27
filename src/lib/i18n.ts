import i18n from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import { swahili } from './translations'

const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('ll-language') : null
void i18n.use(initReactI18next).init({
  resources: { en: { translation: {} }, sw: { translation: {} } },
  lng: saved === 'en' ? 'en' : 'sw',
  fallbackLng: 'sw',
  initAsync: false,
  interpolation: { escapeValue: false }
})
if (typeof document !== 'undefined') {
  document.documentElement.lang=i18n.language==='en'?'en':'sw'
  i18n.on('languageChanged', (language) => { document.documentElement.lang=language==='en'?'en':'sw' })
}
export function useUiLanguage() { useTranslation() }
export const isSwahili=()=>i18n.language!=='en'
export function tr(value: string | null | undefined): string {
  if (!value) return value ?? ''
  if (!isSwahili()) return value
  const key=value.trim().replace(/\s+/g,' ')
  const translated=swahili[key]
  if(!translated)return value
  return (value.match(/^\s*/)?.[0]??'')+translated+(value.match(/\s*$/)?.[0]??'')
}
export function localizeCountry(code:string, fallback:string):string {
  if (!isSwahili()) return fallback
  try {return new Intl.DisplayNames(['sw'],{type:'region'}).of(code)??fallback}catch{return fallback}
}
export function changeUiLanguage(language: 'sw'|'en') {
  if (typeof localStorage !== 'undefined') localStorage.setItem('ll-language',language)
  return i18n.changeLanguage(language)
}
export default i18n

/** Unknown backend messages remain available in English; show a short, safe Swahili message instead of internals. */
export function uiError(value:string|null|undefined):string {
  if(!value)return ''
  if(!isSwahili())return value
  const translated=tr(value)
  if(translated!==value)return translated
  if(/network|failed to fetch|timeout|fetch failed|connection/i.test(value))return tr('Failed to fetch')
  if(/forbidden|permission denied|access required|not authorized/i.test(value))return tr('Forbidden')
  if(/invalid login|invalid credentials|invalid grant/i.test(value))return tr('Invalid login ID or password.')
  if(/expired/i.test(value))return tr('Your session has expired. Sign in again.')
  return tr('The Supabase request failed. Please try again.')
}
