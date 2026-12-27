import { useUiLanguage } from "../lib/i18n"
import type { ReactNode } from 'react'
import { Brand, SiteFooter, LanguageSwitch } from './Brand'

/** Centered card on a neutral canvas, shared by sign-in, registration and password setup. */
export function AuthLayout({ title, description, children, footer }: {
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
}) {
  useUiLanguage()
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="language-brand"><Brand /><LanguageSwitch /></div>
        <header className="auth-heading">
          <h1>{title}</h1>
          {description && <p className="auth-description">{description}</p>}
        </header>
        {children}
        {footer && <footer className="auth-footer">{footer}</footer>}
      </section>
      <SiteFooter />
    </main>
  )
}
