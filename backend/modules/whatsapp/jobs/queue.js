const WhatsAppJob = require('../models/WhatsAppJob');

const handlers = new Map();
let bullQueue = null;
let bullWorker = null;
let redisConn = null;
let mongoPollTimer = null;
let processingLock = false;

function isRedisConfigured() {
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim());
}

/**
 * Register a job processor function for a given job_type.
 */
function registerJobHandler(jobType, fn) {
  handlers.set(jobType, fn);
}

/**
 * Enqueue a background job with exponential backoff retries.
 * Uses BullMQ when REDIS_URL is configured; otherwise persists to MongoDB WhatsAppJob.
 */
async function enqueueJob(jobType, payload = {}, opts = {}) {
  const maxAttempts = opts.maxAttempts || 5;

  if (bullQueue) {
    return bullQueue.add(jobType, payload, {
      attempts: maxAttempts,
      backoff: { type: 'exponential', delay: opts.delayMs || 3000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    });
  }

  const job = await WhatsAppJob.create({
    job_type:     jobType,
    payload,
    status:       'pending',
    attempts:     0,
    max_attempts: maxAttempts,
    next_run_at:  opts.runAt ? new Date(opts.runAt) : new Date(),
  });

  // Trigger an immediate async tick so interactive jobs run without waiting for poll interval
  setImmediate(() => {
    processPendingMongoJobs().catch((err) =>
      console.warn('WhatsApp queue tick warning:', err.message)
    );
  });

  return job;
}

async function processPendingMongoJobs() {
  if (processingLock) return;
  processingLock = true;
  try {
    // Claim up to 10 due jobs atomically
    for (let i = 0; i < 10; i++) {
      const now = new Date();
      const job = await WhatsAppJob.findOneAndUpdate(
        { status: 'pending', next_run_at: { $lte: now } },
        { $set: { status: 'processing' }, $inc: { attempts: 1 } },
        { sort: { next_run_at: 1, createdAt: 1 }, new: true }
      );
      if (!job) break;

      const handler = handlers.get(job.job_type);
      if (!handler) {
        await WhatsAppJob.findByIdAndUpdate(job._id, {
          status: 'failed',
          last_error: `No handler registered for job_type "${job.job_type}"`,
        });
        continue;
      }

      try {
        await handler(job.payload, job);
        await WhatsAppJob.findByIdAndUpdate(job._id, {
          status: 'completed',
          completed_at: new Date(),
          last_error: '',
        });
      } catch (err) {
        const retryable = err?.retryable !== false;
        const canRetry = retryable && job.attempts < job.max_attempts;
        if (canRetry) {
          const backoffMs = Math.min(300_000, 3000 * Math.pow(2, job.attempts - 1));
          await WhatsAppJob.findByIdAndUpdate(job._id, {
            status: 'pending',
            next_run_at: new Date(Date.now() + backoffMs),
            last_error: err.message || 'Unknown error',
          });
        } else {
          await WhatsAppJob.findByIdAndUpdate(job._id, {
            status: 'failed',
            last_error: err.message || 'Permanent job failure',
          });
        }
      }
    }
  } finally {
    processingLock = false;
  }
}

async function startQueueWorkers() {
  if (isRedisConfigured()) {
    try {
      const { Queue, Worker } = require('bullmq');
      const IORedis = require('ioredis');
      redisConn = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
      bullQueue = new Queue('speednet-whatsapp', { connection: redisConn });
      bullWorker = new Worker(
        'speednet-whatsapp',
        async (job) => {
          const handler = handlers.get(job.name);
          if (!handler) throw new Error(`Missing handler for ${job.name}`);
          return handler(job.data, job);
        },
        { connection: redisConn, concurrency: 5 }
      );
      bullWorker.on('failed', (job, err) => {
        console.warn(`⚠️  BullMQ job ${job?.name} failed:`, err.message);
      });
      console.log('✅  WhatsApp queue running via BullMQ + Redis');
      return { backend: 'bullmq' };
    } catch (err) {
      console.warn('⚠️  Redis/BullMQ init failed, falling back to MongoDB job queue:', err.message);
      bullQueue = null;
      bullWorker = null;
    }
  }

  if (!mongoPollTimer) {
    mongoPollTimer = setInterval(() => {
      processPendingMongoJobs().catch((err) =>
        console.warn('WhatsApp Mongo queue error:', err.message)
      );
    }, 3000);
    if (mongoPollTimer.unref) mongoPollTimer.unref();
  }
  console.log('✅  WhatsApp queue running via MongoDB retry worker (set REDIS_URL for BullMQ)');
  return { backend: 'mongodb' };
}

async function stopQueueWorkers() {
  if (mongoPollTimer) {
    clearInterval(mongoPollTimer);
    mongoPollTimer = null;
  }
  if (bullWorker) {
    await bullWorker.close();
    bullWorker = null;
  }
  if (bullQueue) {
    await bullQueue.close();
    bullQueue = null;
  }
  if (redisConn) {
    await redisConn.quit();
    redisConn = null;
  }
}

function getQueueBackendName() {
  return bullQueue ? 'bullmq' : 'mongodb';
}

module.exports = {
  registerJobHandler,
  enqueueJob,
  processPendingMongoJobs,
  startQueueWorkers,
  stopQueueWorkers,
  getQueueBackendName,
  isRedisConfigured,
};
