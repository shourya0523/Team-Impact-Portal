import { describe, expect, it } from 'vitest';
import { createS3Storage } from './index';

describe('S3 storage', () => {
  it('signs read links that tell every cache not to keep the file', async () => {
    const storage = createS3Storage({
      endpoint: 'https://storage.example.test',
      region: 'us-east-1',
      bucket: 'files',
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
    });
    const url = new URL(await storage.presignGet('files/post_image/x', 60));
    expect(url.searchParams.get('response-cache-control')).toBe('private, no-store');
  });
});
