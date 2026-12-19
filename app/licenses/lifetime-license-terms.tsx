import terms from '@/config/lifetime-license-terms.json'

export function LifetimeTermsLink() {
  return <a href={terms.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">Lifetime license agreement</a>
}

export function LifetimeCreditTerms({ credits }: { credits: 20 | 100 }) {
  return <div className="space-y-1 border-l-2 border-border pl-3 text-sm leading-relaxed">
    <p><strong>{credits} promotional credits per month</strong> for the first 12 consecutive months from first activation. Unused credits expire each month. Uncodie Corp may extend this benefit.</p>
    <p className="text-muted-foreground">When the credits end, your license continues for the commercial life of the product.</p>
  </div>
}