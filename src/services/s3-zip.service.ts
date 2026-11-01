import path from 'path';
import { ZipArchive } from 'archiver';
import { PassThrough } from 'stream';
import { getEffectiveS3Credentials, buildS3Url, getSigV4Headers, s3HttpGet } from './s3-client';
import { getS3StudyKeys, type S3StudyRetrievalOptions } from './s3-retrieval.service';

export async function createS3StudyZipBuffer(
  accessionOrList: string | string[],
  options?: S3StudyRetrievalOptions
): Promise<Buffer | null> {
  const accList = (Array.isArray(accessionOrList) ? accessionOrList : [accessionOrList])
    .map((a) => (a || '').trim())
    .filter(Boolean);
  if (accList.length === 0) return null;

  const creds = getEffectiveS3Credentials();
  if (!creds.enabled || !creds.bucket) return null;

  const allKeyEntries: Array<{ accession: string; key: string }> = [];
  for (const acc of accList) {
    const keys = await getS3StudyKeys(acc, options);
    for (const k of keys) {
      allKeyEntries.push({ accession: acc, key: k });
    }
  }
  if (allKeyEntries.length === 0) return null;
  const isMulti = accList.length > 1;

  // Fast Path: Single-Object Study ZIP already exists in S3
  if (!isMulti) {
    const directZipKey = allKeyEntries.find((e) => e.key.endsWith('.zip'))?.key;
    if (directZipKey) {
      const getUrl = buildS3Url(creds, directZipKey);
      let headers: Record<string, string> = {};
      if (creds.accessKeyId && creds.secretAccessKey) {
        headers = getSigV4Headers('GET', getUrl, creds.region, creds.accessKeyId, creds.secretAccessKey);
      }
      try {
        const res = await s3HttpGet(getUrl, headers, 60000);
        if (res.ok) {
          const arr = await res.arrayBuffer();
          return Buffer.from(arr);
        }
      } catch (err) {
        console.warn('[S3_DIRECT_ZIP_DOWNLOAD_WARN]', directZipKey, err);
      }
    }
  }

  const archive = new ZipArchive({ zlib: { level: 6 } });
  const passThrough = new PassThrough();
  archive.pipe(passThrough);

  const chunks: Uint8Array[] = [];
  passThrough.on('data', (c) => chunks.push(c));

  for (const { accession: acc, key: k } of allKeyEntries) {
    const getUrl = buildS3Url(creds, k);
    let headers: Record<string, string> = {};
    if (creds.accessKeyId && creds.secretAccessKey) {
      headers = getSigV4Headers('GET', getUrl, creds.region, creds.accessKeyId, creds.secretAccessKey);
    }

    try {
      const res = await s3HttpGet(getUrl, headers, 15000);
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const parts = k.split('/');
        const relativeName = isMulti
          ? (parts.length > 4 ? parts.slice(4).join('/') : `${acc}/${path.basename(k)}`)
          : (parts.length > 5 ? parts.slice(5).join('/') : path.basename(k));
        archive.append(Buffer.from(arr), { name: relativeName.endsWith('.dcm') ? relativeName : `${relativeName}.dcm` });
      }
    } catch (e) {
      console.warn('[S3_ZIP_ENTRY_ERR]', k, e);
    }
  }

  archive.finalize();

  await new Promise((resolve, reject) => {
    passThrough.on('end', resolve);
    passThrough.on('error', reject);
    archive.on('error', reject);
  });

  return Buffer.concat(chunks);
}
