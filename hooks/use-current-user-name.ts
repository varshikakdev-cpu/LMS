import { useEffect, useState } from 'react'

import { createClient } from '@/lib/supabase/client'

export const useCurrentUserName = (enabled = true) => {
  const [name, setName] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return

    const fetchProfileName = async () => {
      const { data, error } = await createClient().auth.getSession()
      if (error) {
        console.error(error)
      }

      setName(data.session?.user.user_metadata.full_name ?? '?')
    }

    fetchProfileName()
  }, [enabled])

  return name || '?'
}
