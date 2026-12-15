import { cn } from '@/lib/utils'

export const compactIconTabList = 'h-8 p-0.5 bg-secondary/50 rounded-full font-inter transition-opacity duration-200'

export function compactIconTab(selected: boolean) {
  return cn(
    'h-7 w-7 px-0 flex items-center justify-center rounded-full font-inter transition-all duration-200 border-0',
    '[&>*]:flex [&>*]:items-center [&>*]:justify-center',
    'data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-md data-[state=active]:ring-1 data-[state=active]:ring-border',
    selected ? 'bg-background text-foreground shadow-md ring-1 ring-border' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
  )
}