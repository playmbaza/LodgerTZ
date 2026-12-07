type Jurisdiction = { id: string; parent_id: string | null; level: string; name: string }
type Selection = { region: string; district: string; council: string; ward: string }
const levels = ['region', 'district', 'council', 'ward'] as const

export function JurisdictionFields({ rows, value, onChange, depth = 4 }: {
  depth?: number
  rows: Jurisdiction[]
  value: Selection
  onChange: (value: Selection) => void
}) {
  return <>{levels.slice(0, depth).map((level, index) => {
    const parent = index > 0 ? value[levels[index - 1]] : null
    const options = rows.filter(row => row.level === level.toUpperCase() && (index === 0 || row.parent_id === parent))
    const label = level[0].toUpperCase() + level.slice(1)
    return <label key={level}>{label}<select name={level} value={value[level]} required disabled={index > 0 && !parent} onChange={event => {
      const next = { ...value, [level]: event.currentTarget.value }
      for (const child of levels.slice(index + 1)) next[child] = ''
      onChange(next)
    }}><option value="" disabled>Select {level}</option>{options.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
  })}</>
}
