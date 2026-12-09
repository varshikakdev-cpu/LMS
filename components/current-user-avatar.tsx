'use client'

import { useCurrentUserImage } from '@/hooks/use-current-user-image'
import { useCurrentUserName } from '@/hooks/use-current-user-name'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'

interface CurrentUserAvatarProps {
  name?: string | null
}

export const CurrentUserAvatar = ({ name: propName }: CurrentUserAvatarProps = {}) => {
  const trimmedPropName = propName?.trim() || ''
  const profileImage = useCurrentUserImage()
  const hookName = useCurrentUserName(!trimmedPropName)
  const name = trimmedPropName || hookName
  const initials = name
    ?.split(/\s+/)
    ?.filter(Boolean)
    ?.slice(0, 2)
    ?.map((word) => word[0])
    ?.join('')
    ?.toUpperCase()

  return (
    <Avatar>
      {profileImage && <AvatarImage src={profileImage} alt={initials} />}
      <AvatarFallback>{initials}</AvatarFallback>
    </Avatar>
  )
}
