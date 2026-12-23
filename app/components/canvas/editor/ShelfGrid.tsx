import type { ReactNode } from 'react'
import styles from './shelf-tiles.module.css'

export function ShelfGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>
}
