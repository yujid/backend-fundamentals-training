import { randomUUID } from 'node:crypto';
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { AuditService } from '@/core/audit/audit.service';
import { PhotoStorage } from '@/core/storage/photo-storage';
import { StorageCleanupJob } from '../entities/storage-cleanup-job.entity';
import { User } from '../entities/user.entity';

const minute = 60_000;
const hour = 60 * minute;

@Injectable()
export class StorageCleanupService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private nextScan = 0;

  constructor(
    @InjectRepository(StorageCleanupJob)
    private readonly jobs: Repository<StorageCleanupJob>,
    private readonly photos: PhotoStorage,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), minute);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;

    try {
      await this.processDue();

      if (Date.now() >= this.nextScan) {
        await this.findOrphans();
        this.nextScan = Date.now() + hour;
      }
    } catch {
      this.audit.write({ event: 'storage_cleanup', result: 'unavailable' });
    } finally {
      this.running = false;
    }
  }

  async enqueue(objectKey: string, reason: StorageCleanupJob['reason']) {
    const id = randomUUID();
    await this.jobs.insert({ id, objectKey, reason });
    this.audit.write({
      event: 'storage_cleanup',
      jobId: id,
      reason,
      result: 'created',
    });
  }

  async processDue() {
    const due = await this.jobs.find({
      where: { status: 'queued', nextAttemptAt: LessThanOrEqual(new Date()) },
      select: { id: true },
      order: { nextAttemptAt: 'ASC' },
      take: 100,
    });

    for (const { id } of due) await this.processJob(id);
  }

  @Transactional()
  private async processJob(id: string) {
    const job = await this.jobs.findOne({
      where: {
        id,
        status: 'queued',
        nextAttemptAt: LessThanOrEqual(new Date()),
      },
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
    });
    if (!job) return;

    const result = await this.photos.delete(job.objectKey);
    job.attempts++;
    if (result.status === 'unavailable') {
      job.status = job.attempts >= 5 ? 'failed' : 'queued';
      job.lastErrorCode = 'storage_unavailable';
      job.nextAttemptAt = new Date(Date.now() + minute);
    } else {
      job.status = 'succeeded';
      job.lastErrorCode = null;
    }

    await this.jobs.save(job);
    this.audit.write({
      event: 'storage_cleanup',
      jobId: id,
      attempt: job.attempts,
      result: job.status,
    });
  }

  async findOrphans() {
    for await (const keys of this.photos.listBefore(
      new Date(Date.now() - hour),
    )) {
      const users = await this.jobs.manager.find(User, {
        select: { photoKey: true },
        where: { photoKey: In(keys) },
      });
      const jobs = await this.jobs.find({
        select: { objectKey: true },
        where: { objectKey: In(keys) },
      });

      const known = new Set([
        ...users.map((user) => user.photoKey),
        ...jobs.map((job) => job.objectKey),
      ]);
      for (const key of keys) {
        if (!known.has(key)) await this.enqueue(key, 'orphan_upload');
      }
    }
  }
}
