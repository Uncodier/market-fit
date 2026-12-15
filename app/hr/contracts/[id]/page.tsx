import { ContractView } from '../view'

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  return <ContractView id={(await params).id} />
}