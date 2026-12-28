import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
export function isOperationalQuery(key:readonly unknown[]) {
  const name=String(key[0]??'')
  return /^(owner-|reception-|guest-|portal-|stay-|payment-|receipt-)/.test(name)
    && !['owner-setup-location','guest-locations','reception-user-id'].includes(name)
}
export function operationalPollInterval(key:readonly unknown[]):number|false {
  const name=String(key[0]??'')
  return !isOperationalQuery(key)?false:['guest-inbox','guest-inbox-detail','guest-stay-status','guest-catalog'].includes(name)?5000:15000
}
export function useLodgeLiveSync(lodgeId:string|null|undefined,ready:boolean,allOwnerLodges=false) {
  const queryClient=useQueryClient()
  const [online,setOnline]=useState(typeof navigator==='undefined'||navigator.onLine)
  const [connected,setConnected]=useState(false)
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine)
    window.addEventListener('online',update);window.addEventListener('offline',update)
    return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}
  },[])
  useEffect(()=>{
    setConnected(false)
    if(!supabase||!ready||!lodgeId)return
    let timer:ReturnType<typeof setTimeout>|undefined
    let active=true
    const refresh=()=>{
      if(!active)return
      clearTimeout(timer)
      timer=setTimeout(()=>void queryClient.invalidateQueries({predicate:q=>isOperationalQuery(q.queryKey),refetchType:'active'}),250)
    }
    const channel=supabase.channel('lodge-sync:'+(allOwnerLodges?'owner-all':lodgeId))
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'lodge_sync_versions',...(allOwnerLodges?{}:{filter:'lodge_id=eq.'+lodgeId})},refresh)
      .subscribe(status=>{if(active){setConnected(status==='SUBSCRIBED');if(status==='SUBSCRIBED')refresh()}})
    return()=>{active=false;clearTimeout(timer);void supabase!.removeChannel(channel)}
  },[lodgeId,ready,queryClient,allOwnerLodges])
  return {online,connected}
}
