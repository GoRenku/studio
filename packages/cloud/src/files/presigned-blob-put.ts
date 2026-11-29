import { AwsClient } from 'aws4fetch';
import { LINK_LIFETIME_MS } from '../links/link-tokens.js';

/** What presigning an R2 upload needs from the Worker's environment. */
export type PresignedPutEnv = Pick<Env, 'R2_ACCOUNT_ID' | 'R2_BUCKET_NAME' | 'R2_ACCESS_KEY_ID' | 'R2_SECRET_ACCESS_KEY'>;

/** A one-hour presigned PUT of one blob, whose payload hash is the SHA-256 the uploader must send and R2 checks. */
export async function presignBlobPut(env: PresignedPutEnv, blobKey: string, sha256: string): Promise<string> {
  const client = new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto' });
  const url = new URL(`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET_NAME}/${blobKey.split('/').map(encodeURIComponent).join('/')}`);
  url.searchParams.set('X-Amz-Expires', String(LINK_LIFETIME_MS / 1000));
  const signed = await client.sign(new Request(url, { method: 'PUT', headers: { 'X-Amz-Content-Sha256': sha256 } }), { aws: { signQuery: true } });
  return signed.url;
}
