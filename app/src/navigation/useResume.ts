import { useLayoutEffect } from 'react'
import type { Resume } from './History'

export function useResume (apply: (location:Resume)=>void) {
  useLayoutEffect(()=>{
    const handle = (e:Event)=>apply((e as CustomEvent<Resume>).detail)
    window.addEventListener('carrel:resume',handle)
    return ()=>window.removeEventListener('carrel:resume',handle)
  },[apply])
}
