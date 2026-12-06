import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: {
      dashboard: 'Dashboard', rooms: 'Rooms', logout: 'Log out', login: 'Sign in',
      adminNav: {
        dashboard: 'Dashboard', users: 'Users', approvals: 'Approvals', lodges: 'Lodges',
        government: 'Government', tra: 'TRA', permissions: 'Permissions', locations: 'Locations',
        'app-management': 'App management', integrations: 'Integrations', notifications: 'Notifications',
        'audit-logs': 'Audit logs', 'system-health': 'System health', settings: 'Settings'
      },
      ownerRegistration: {
        requestTitle: 'Request an owner invitation',
        requestDescription: 'After verifying your email, you can submit lodge and business documents for review.',
        fullName: 'Full name', email: 'Email address', phone: 'Phone number',
        requestInvite: 'Request invitation', lodgeTitle: 'Lodge owner registration',
        businessDetails: 'Lodge and owner details', applicationStatus: 'Application status',
        documents: 'Verification documents', refreshStatus: 'Refresh account status'
      }
    } },
    sw: { translation: {
      dashboard: 'Dashibodi', rooms: 'Vyumba', logout: 'Ondoka', login: 'Ingia',
      adminNav: {
        dashboard: 'Dashibodi', users: 'Watumiaji', approvals: 'Idhini', lodges: 'Lodge',
        government: 'Serikali', tra: 'TRA', permissions: 'Ruhusa', locations: 'Maeneo',
        'app-management': 'Usimamizi wa programu', integrations: 'Miunganisho', notifications: 'Arifa',
        'audit-logs': 'Kumbukumbu za ukaguzi', 'system-health': 'Hali ya mfumo', settings: 'Mipangilio'
      },
      ownerRegistration: {
        requestTitle: 'Omba mwaliko wa mmiliki',
        requestDescription: 'Baada ya kuthibitisha barua pepe yako, unaweza kutuma maelezo na nyaraka za biashara zikaguliwe.',
        fullName: 'Jina kamili', email: 'Barua pepe', phone: 'Nambari ya simu',
        requestInvite: 'Omba mwaliko', lodgeTitle: 'Usajili wa mmiliki wa lodge',
        businessDetails: 'Maelezo ya lodge na mmiliki', applicationStatus: 'Hali ya ombi',
        documents: 'Nyaraka za uthibitishaji', refreshStatus: 'Sasisha hali ya akaunti'
      }
    } }
  },
  lng: localStorage.getItem('ll-language') || 'en',
  fallbackLng: 'en'
})
export default i18n
