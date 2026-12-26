import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
i18n.use(initReactI18next).init({
  resources: {
    en: { translation: { dashboard: 'Dashboard', rooms: 'Rooms', logout: 'Log out', login: 'Sign in' } },
    sw: { translation: { dashboard: 'Dashibodi', rooms: 'Vyumba', logout: 'Ondoka', login: 'Ingia' } }
  },
  lng: localStorage.getItem('ll-language') || 'en',
  fallbackLng: 'en'
})
export default i18n
