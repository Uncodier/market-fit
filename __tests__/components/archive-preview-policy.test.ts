import { archivePreviewPolicy, archiveStorageSources } from '@/app/components/simple-messages-view/components/archive-preview-policy'

it('admits only the configured image fetch path and never widens other directives', () => {
  const original = process.env.NEXT_PUBLIC_ARCHIVE_CLOUDINARY_CLOUD_NAME
  try {
    process.env.NEXT_PUBLIC_ARCHIVE_CLOUDINARY_CLOUD_NAME = 'test-images'
    expect(archivePreviewPolicy().split(';').filter(rule => rule.includes('cloudinary'))).toEqual([
      expect.stringMatching(/^ img-src .* https:\/\/res\.cloudinary\.com\/test-images\/image\/fetch\/$/),
    ])
    for (const invalid of ['', '../', 'a/b', 'x; connect-src *']) {
      process.env.NEXT_PUBLIC_ARCHIVE_CLOUDINARY_CLOUD_NAME = invalid
      expect(archivePreviewPolicy()).not.toContain('cloudinary')
    }
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_ARCHIVE_CLOUDINARY_CLOUD_NAME
    else process.env.NEXT_PUBLIC_ARCHIVE_CLOUDINARY_CLOUD_NAME = original
  }
})

it('limits the configured project and custom domain to public Storage object paths', () => {
  expect(archiveStorageSources('https://project-ref.supabase.co')).toEqual([
    'https://db.makinari.com/storage/v1/object/public/',
    'https://project-ref.supabase.co/storage/v1/object/public/',
  ])
})

it.each([
  '', 'not a URL', 'http://project-ref.supabase.co', 'https://evil.example.com',
  'https://project-ref.supabase.co.evil.example.com', 'https://app.makinari.com',
  'https://user:password@project-ref.supabase.co', 'https://project-ref.supabase.co:8443',
  'http://localhost:54321',
])('does not broaden access for unsafe or unsupported configuration: %s', value => {
  expect(archiveStorageSources(value)).toEqual(['https://db.makinari.com/storage/v1/object/public/'])
})