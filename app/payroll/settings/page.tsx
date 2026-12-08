import { redirect } from 'next/navigation'
import { payrollSettingsHref } from '../access'

export default function PayrollSettingsPage() {
  redirect(payrollSettingsHref)
}