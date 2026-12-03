// Stores each object at `s3://${bucket}/${prefix}${name}`.
//
// Credentials and region come from the standard AWS SDK chain (AWS_REGION, AWS_ACCESS_KEY_ID /
// AWS_SECRET_ACCESS_KEY, AWS_PROFILE, or an attached IAM role). `endpoint` and `forcePathStyle`
// are for S3-compatible services such as MinIO or Cloudflare R2.
//
// The viewer needs s3:GetObject. Grant s3:ListBucket on the bucket as well, or S3 answers 403
// rather than 404 for keys that do not exist, which surfaces as a server error instead of
// "not found". scripts/encrypt-credential.mjs also needs s3:PutObject.
export function createS3Source({ bucket, prefix = '', endpoint, forcePathStyle = false, client }) {
  if (!bucket) {
    throw new Error('S3_BUCKET is required for the s3 credential store');
  }
  const keyPrefix = prefix && !prefix.endsWith('/') ? `${prefix}/` : prefix;

  // The SDK is loaded on first use so that deployments not using S3 never load it.
  let sdkPromise;
  const sdk = () => (sdkPromise ??= import('@aws-sdk/client-s3'));
  let s3 = client;
  async function getClient() {
    if (!s3) {
      const { S3Client } = await sdk();
      s3 = new S3Client({ ...(endpoint && { endpoint }), forcePathStyle });
    }
    return s3;
  }

  return {
    async read(name) {
      const { GetObjectCommand } = await sdk();
      try {
        const res = await (await getClient()).send(
          new GetObjectCommand({ Bucket: bucket, Key: keyPrefix + name }),
        );
        return await res.Body.transformToString('utf8');
      } catch (e) {
        if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) {
          return null;
        }
        throw e;
      }
    },

    async write(name, body) {
      const { PutObjectCommand } = await sdk();
      const Key = keyPrefix + name;
      await (await getClient()).send(
        new PutObjectCommand({ Bucket: bucket, Key, Body: body, ContentType: 'application/json' }),
      );
      return `s3://${bucket}/${Key}`;
    },
  };
}
