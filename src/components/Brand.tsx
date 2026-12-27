import { tr, useUiLanguage, isSwahili, changeUiLanguage } from "../lib/i18n"
import type { ReactNode } from 'react'

/** The same original lodge-and-ledger mark is used on all product surfaces. */
export function Brand({ className = '', children }: { className?: string; children?: ReactNode }) {
  useUiLanguage()
  return <span className={`brand ${className}`}>
    <img className="brand-mark" src="/lodgeledger-mark.svg?v=3" width={44} height={44} alt="" />
    <span className="brand-wordmark">LodgeLedger<span className="brand-country">TZ</span></span>
    {children}
  </span>
}

export function SiteFooter({ guest = false }: { guest?: boolean }) {
  useUiLanguage()
  return <footer className="site-footer">
    {guest && <p className="footer-help">{tr("Need help? Please speak to lodge reception.")}</p>}
    <p>© {new Date().getFullYear()}{" " + tr("LodgeLedger TZ. All rights reserved.")}</p>
    <p>{tr("Created by") + " "}<strong>David Mbaza</strong>{" " + tr("· Under") + " "}<strong>PlayGO Tanzania</strong></p>
  </footer>
}

export function LanguageSwitch() {
  useUiLanguage()
  return <button type="button" className="secondary language-switch" aria-label={tr('Change language')} onClick={()=>void changeUiLanguage(isSwahili()?'en':'sw')}>{isSwahili()?'EN':'SW'}</button>
}
