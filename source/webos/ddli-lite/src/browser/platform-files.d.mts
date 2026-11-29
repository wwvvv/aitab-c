export function uploadPlatformFile(options: {
  file: Blob
  appId: string
  projectId?: string
  purpose?: 'artifact' | 'asset' | 'export' | 'package'
  referencePurpose?: 'asset' | 'cover' | 'book' | 'export' | 'package' | 'avatar' | 'attachment'
  fetchImpl?: typeof fetch
  csrfToken?: string
  signal?: AbortSignal
}): Promise<{
  fileId: string
  ownerId: string
  appId: string
  projectId: string
  contentType: string
  size: number
  createdAt: string
}>
