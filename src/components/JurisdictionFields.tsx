import { tr, useUiLanguage } from "../lib/i18n"
import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

type Selection = { region: string; district: string; council: string; ward: string }
const levels = ['region', 'district', 'council', 'ward'] as const

function useLocationOptions(level: typeof levels[number], parent: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['owner-setup-location', level, parent],
    enabled: enabled && Boolean(supabase),
    staleTime: 5 * 60 * 1000,
    retry: false,
    networkMode: 'always',
    queryFn: async ({ signal }) => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const controller = new AbortController()
      const abort = () => controller.abort()
      if (signal.aborted) abort()
      else signal.addEventListener('abort', abort, { once: true })
      const timeout = setTimeout(abort, 12000)
      try {
        const { data, error } = await supabase.rpc('guest_location_options', {
          p_parent: parent, p_level: level.toUpperCase()
        }).retry(false).abortSignal(controller.signal)
        if (error) throw error
        return data ?? []
      } finally {
        clearTimeout(timeout)
        signal.removeEventListener('abort', abort)
      }
    }
  })
}

export function JurisdictionFields({ value, onChange }: {
  value: Selection
  onChange: (value: Selection) => void
}) {
  useUiLanguage()
  const id = useId()
  const regions = useLocationOptions('region', null, true)
  const districts = useLocationOptions('district', value.region || null, Boolean(value.region))
  const councils = useLocationOptions('council', value.district || null, Boolean(value.district))
  const wards = useLocationOptions('ward', value.council || null, Boolean(value.council))
  const queries = [regions, districts, councils, wards]

  return <>{levels.map((level, index) => {
    const parentReady = index === 0 || Boolean(value[levels[index - 1]])
    const query = queries[index]
    const options = query.data ?? []
    const label = tr(level[0].toUpperCase() + level.slice(1))
    const fieldId = id + '-' + level
    const loading = parentReady && query.isFetching && options.length === 0
    const failed = parentReady && (query.isError || !supabase) && options.length === 0
    const empty = parentReady && query.isSuccess && options.length === 0
    const placeholder = loading ? tr('Loading')+' '+label+'…'
      : failed ? tr('Could not load')+' '+label
      : empty ? tr('No options found.')
      : tr('Select')+' '+label

    return <div className="field" key={level}>
      <label htmlFor={fieldId}>{label}</label>
      <select id={fieldId} name={level} value={value[level]} required
        aria-busy={loading} disabled={!parentReady || options.length === 0}
        onChange={event => {
          const next = { ...value, [level]: event.currentTarget.value }
          for (const child of levels.slice(index + 1)) next[child] = ''
          onChange(next)
        }}>
        <option value="" disabled>{placeholder}</option>
        {options.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
      {failed && <p className="field-error" role="alert">
        {tr('Could not load')} {label}.{' '}
        {supabase && <button type="button" className="link-button" onClick={() => void query.refetch()} disabled={query.isFetching}>{tr("Retry")}</button>}
      </p>}
      {empty && <p className="field-error" role="status">{tr("No options found.")}{' '}
        <button type="button" className="link-button" onClick={() => void query.refetch()} disabled={query.isFetching}>{tr("Retry")}</button>
      </p>}
    </div>
  })}</>
}
