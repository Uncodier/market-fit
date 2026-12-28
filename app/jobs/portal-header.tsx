'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CommerceShellHeader, shellClasses } from '@/app/components/commerce/CommerceShellHeader'
import { CommerceShareControl } from '@/app/components/commerce/CommerceShareControl'
import { MakinariHeaderIsotype } from '@/app/components/commerce/MakinariHeaderIsotype'
import { Button } from '@/app/components/ui/button'
import { Moon, Sun } from '@/app/components/ui/icons'
import { useTheme } from '@/app/context/ThemeContext'

export function PortalHeader({demo}:{demo:boolean}) {
  const path=usePathname()
  const root=path.match(/^\/jobs\/[a-z0-9][a-z0-9-]{1,62}(?=\/|$)/)?.[0]
  const {isDarkMode,toggleTheme}=useTheme()
  const shareUrl=typeof window==='undefined' ? undefined : `${window.location.origin}${path}`
  const brand=<><MakinariHeaderIsotype className="block"/>Jobs</>
  const brandClass='flex items-center gap-2 text-xl font-black tracking-tight'
  return <CommerceShellHeader
    headerClassName="supports-[backdrop-filter]:bg-white/85 dark:supports-[backdrop-filter]:bg-[#2c3523]/90"
    brand={root?<Link className={brandClass} href={root}>{brand}</Link>:<span className={brandClass}>{brand}</span>}
    actions={<>
      {root && <Link href={`${root}#positions`} className={`${shellClasses.navItem} ${shellClasses.navItemInactive} !px-2 sm:!px-4`}>Open roles</Link>}
      {!demo && root && !/\/(apply|privacy|talent)$/.test(path) &&
        <CommerceShareControl key={path} url={shareUrl} title="Jobs"/>}
      <Button type="button" variant="ghost" size="icon" className={shellClasses.iconButton}
        aria-label={isDarkMode?'Use light theme':'Use dark theme'} onClick={toggleTheme}>
        {isDarkMode?<Sun className="size-4"/>:<Moon className="size-4"/>}
      </Button>
    </>}
  />
}