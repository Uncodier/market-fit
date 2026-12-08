import { Metadata } from 'next'
import "@/app/globals.css"

export const metadata: Metadata = {
  title: 'Teleprompter',
  description: 'Write, edit, and read a script in the full-screen teleprompter',
}

export default function TeleprompterLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="fixed inset-0 overflow-hidden bg-black text-white">
      {children}
    </div>
  )
} 