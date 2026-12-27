import { tr, useUiLanguage } from "../lib/i18n"
/** Friendly stand-in for a page that is not connected to live data yet. */
export function ComingSoon({ title, description }: { title: string; description: string }) {
  useUiLanguage()
  return (
    <section className="panel coming-soon">
      <p className="eyebrow">{tr("Coming soon")}</p>
      <h2 className="panel-title">{title}</h2>
      <p className="muted-text">{description}</p>
    </section>
  )
}
