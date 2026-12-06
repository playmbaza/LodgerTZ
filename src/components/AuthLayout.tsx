import type { ReactNode } from 'react'

/** Centered card on a neutral canvas, shared by sign-in, registration and password setup. */
export function AuthLayout({ title, description, children, footer }: {
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="brand"><span className="brand-mark">LL</span><div><b>LodgeLedger</b><em>TZ</em></div></div>
        <header className="auth-heading">
          <h1>{title}</h1>
          {description && <p className="auth-description">{description}</p>}
        </header>
        {children}
        {footer && <footer className="auth-footer">{footer}</footer>}
      </section>
    </main>
  )
}
