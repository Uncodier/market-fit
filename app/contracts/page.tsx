'use client'

import { ContractsWorkspace } from './workspace'
import { ContractsCollection } from './collection'

export default function ContractsPage() {
  return <ContractsWorkspace>{source => <ContractsCollection source={source}/>}</ContractsWorkspace>
}