import OSS from 'ali-oss';
import Credential from '@alicloud/credentials';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const identifier = /^[\w-]{1,80}$/;
const fail = () => Object.assign(new Error('视频云端保存未完成，可重试原任务。'), { code: 'VIDEO_STORAGE_FAILED' });
const failureCodes = new Set(['VIDEO_STORAGE_FAILED', 'VIDEO_SUBTITLES_FAILED', 'VIDEO_SPEECH_ALIGNMENT_FAILED', 'VIDEO_SPEECH_RECOGNITION_FAILED']);

export function videoObjectKeys(prefix, job) {
  if (![job.userId, job.id, job.nodeId].every(value => identifier.test(value))) throw fail();
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix)) throw fail();
  const attempt = Number(job.storageAttempt || 0);
  if (!Number.isSafeInteger(attempt) || attempt < 0 || attempt > 1000) throw fail();
  const base = `${prefix}/${job.userId}/${job.id}/${job.nodeId}-${attempt}`;
  return { objectKey: `${base}.mp4`, resultKey: `${base}.json`, taskId: createHash('sha256').update(base).digest('hex') };
}

export function validateVideoSource(value) {
  let url; try { url = new URL(value); } catch { throw fail(); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !['liblib.cloud', 'liblib.art', 'liblib.tv'].some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain))) throw fail();
  return url.href;
}

export function ossClientOptions(env = process.env) {
  return {
    region: env.EDU_OSS_REGION, bucket: env.EDU_OSS_BUCKET,
    accessKeyId: env.EDU_OSS_ACCESS_KEY_ID || env.ALIBABA_CLOUD_ACCESS_KEY_ID,
    accessKeySecret: env.EDU_OSS_ACCESS_KEY_SECRET || env.ALIBABA_CLOUD_ACCESS_KEY_SECRET,
    stsToken: env.EDU_OSS_SECURITY_TOKEN || env.ALIBABA_CLOUD_SECURITY_TOKEN || undefined,
    ...(env.EDU_OSS_ENDPOINT ? { endpoint: env.EDU_OSS_ENDPOINT } : {}), secure: true, timeout: 30000,
  };
}

export function createOssVideoStorage({ env = process.env, client: suppliedClient, credentialProvider: suppliedCredentials, clientFactory = options => new OSS(options), fetchImpl = fetch, sleep = delay, pollMs = 5000, waitMs = 10 * 60 * 1000 } = {}) {
  const options = ossClientOptions(env), prefix = env.EDU_OSS_VIDEO_PREFIX || 'education-videos';
  const workerUrl = env.EDU_VIDEO_WORKER_URL, username = env.EDU_VIDEO_WORKER_USERNAME, password = env.EDU_VIDEO_WORKER_PASSWORD;
  const roleName = env.EDU_OSS_ECS_ROLE;
  const credentialProvider = suppliedCredentials || (roleName ? new Credential.default(new Credential.Config({ type: 'ecs_ram_role', roleName, disableIMDSv1: true })) : null);
  const configured = Boolean((suppliedClient || options.region && options.bucket && (credentialProvider || options.accessKeyId && options.accessKeySecret)) && workerUrl && username && password);
  let client = configured ? suppliedClient || (!credentialProvider ? clientFactory(options) : null) : null, clientPromise;
  if (configured && (new URL(workerUrl).protocol !== 'https:' || password.length < 24 || options.endpoint && new URL(options.endpoint).protocol !== 'https:' || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix))) throw new Error('OSS 视频配置无效');
  async function ensureClient() {
    if (!configured) throw fail();
    if (client) return client;
    if (!clientPromise) clientPromise = (async () => {
      const refreshSTSToken = async () => {
        const credential = await credentialProvider.getCredential();
        return { accessKeyId: credential.accessKeyId, accessKeySecret: credential.accessKeySecret, stsToken: credential.securityToken };
      };
      client = clientFactory({ ...options, ...await refreshSTSToken(), refreshSTSToken, refreshSTSTokenInterval: 0 });
      return client;
    })().catch(() => { clientPromise = null; throw fail(); });
    return clientPromise;
  }
  const validRef = (ref, userId) => Boolean(ref?.storage === 'oss' && ref.bucket === options.bucket && identifier.test(userId) && ref.mimeType === 'video/mp4' && typeof ref.objectKey === 'string' && ref.objectKey.startsWith(`${prefix}/${userId}/`) && new RegExp(`^${prefix}/${userId}/[\\w-]{1,80}/[\\w-]{1,80}-\\d{1,4}\\.mp4$`).test(ref.objectKey));
  async function result(key) {
    try {
      const response = await client.get(key);
      if (response.content.length > 65536) throw fail();
      return JSON.parse(response.content.toString());
    } catch (error) { if (error.code === 'NoSuchKey' || error.status === 404) return null; throw fail(); }
  }
  return {
    configured, mode: 'oss', validRef,
    async signedUrl(ref, { method = 'GET', download = false } = {}) {
      const target = await ensureClient();
      // Async signing refreshes role credentials before issuing the URL.
      const sign = target.asyncSignatureUrl || target.signatureUrl;
      return sign.call(target, ref.objectKey, { method: method === 'HEAD' ? 'HEAD' : 'GET', expires: 900, response: {
        'content-disposition': download ? 'attachment; filename="AI-family-education.mp4"' : 'inline', 'cache-control': 'private, no-store',
      } });
    },
    async store(job, sourceUrl) {
      await ensureClient();
      const source = validateVideoSource(sourceUrl), keys = videoObjectKeys(prefix, job);
      let receipt = await result(keys.resultKey);
      if (!receipt) {
        let response;
        try {
          response = await fetchImpl(workerUrl, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000), headers: {
            'content-type': 'application/json', authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`,
            'x-fc-invocation-type': 'Async', 'x-fc-async-task-id': keys.taskId,
          }, body: JSON.stringify({ userId: job.userId, id: job.id, nodeId: job.nodeId, storageAttempt: job.storageAttempt || 0, sourceUrl: source, brief: job.brief }) });
        } catch { throw fail(); }
        // Stateful FC tasks reject duplicate IDs. Reopening a task only observes
        // the original import; video generation is never submitted here.
        if (![202, 409].includes(response.status)) throw fail();
      }
      const until = Date.now() + waitMs;
      while (Date.now() < until) {
        receipt ||= await result(keys.resultKey);
        if (receipt?.status === 'failed') throw Object.assign(fail(), { code: failureCodes.has(receipt.code) ? receipt.code : 'VIDEO_STORAGE_FAILED' });
        if (receipt?.status === 'completed') {
          const ref = receipt.ref;
          if (!validRef(ref, job.userId) || ref.objectKey !== keys.objectKey || !Number.isFinite(ref.bytes) || ref.bytes <= 0 || ref.bytes > 100 * 1024 * 1024 || !Number.isFinite(ref.duration) || Math.abs(ref.duration - 30) > .7 || ref.height !== 480 || !Number.isFinite(ref.width) || Math.abs(ref.width / ref.height - 16 / 9) > .015) throw fail();
          const metadata = await client.head(keys.objectKey);
          if (Number(metadata.res.headers['content-length']) !== ref.bytes) throw fail();
          return { ref, ...(receipt.audit ? { audit: receipt.audit } : {}) };
        }
        receipt = null; await sleep(pollMs);
      }
      throw fail();
    },
  };
}
