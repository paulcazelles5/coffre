export async function uploadFile(_key: string, _data: Buffer | Uint8Array, _contentType?: string) {
  throw new Error("S3 storage not configured");
}

export async function getSignedUrl(_key: string, _expiresIn = 3600) {
  throw new Error("S3 storage not configured");
}

export async function deleteFile(_key: string) {
  return;
}
