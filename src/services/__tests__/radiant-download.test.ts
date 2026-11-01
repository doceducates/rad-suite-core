import { describe, it, expect, vi } from 'vitest';
import { createS3StudyZipBuffer } from '../s3-retrieval.service';

describe('RadiAnt DICOM S3 Download & ZIP Archive', () => {
  it('returns null gracefully when study has 0 keys in S3', async () => {
    const res = await createS3StudyZipBuffer('NON_EXISTENT_ACCESSION_999999');
    expect(res).toBeNull();
  });

  it('returns null gracefully when empty accessions array is passed', async () => {
    const res = await createS3StudyZipBuffer([]);
    expect(res).toBeNull();
  });
});
