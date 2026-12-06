/** Friendly stand-in for a page that is not connected to live data yet. */
export function ComingSoon({ title, description }: { title: string; description: string }) {
  return (
    <section className="panel coming-soon">
      <p className="eyebrow">Coming soon</p>
      <h2 className="panel-title">{title}</h2>
      <p className="muted-text">{description}</p>
    </section>
  )
}
