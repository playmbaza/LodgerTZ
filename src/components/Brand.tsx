import type { ReactNode } from 'react'

/** The same original lodge-and-ledger mark is used on all product surfaces. */
export function Brand({ className = '', children }: { className?: string; children?: ReactNode }) {
  return <span className={`brand ${className}`}>
    <img className="brand-mark" src="/lodgeledger-mark.svg?v=3" width={44} height={44} alt="" />
    <span className="brand-wordmark">LodgeLedger<span className="brand-country">TZ</span></span>
    {children}
  </span>
}

export function SiteFooter({ guest = false }: { guest?: boolean }) {
  return <footer className="site-footer">
    {guest && <p className="footer-help">Need help? Please speak to lodge reception.</p>}
    <p>© {new Date().getFullYear()} LodgeLedger TZ. All rights reserved.</p>
    <p>Created by <strong>David Mbaza</strong> · Under <strong>PlayGO Tanzania</strong></p>
  </footer>
}
