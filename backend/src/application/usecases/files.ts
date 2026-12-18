import type { FilePurpose, PhotoKind } from "@dazu/shared";
import type { Actor } from "../../domain/constants";
import type { JobPhoto, StoredFile } from "../../domain/entities";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";
import { jobTopic } from "../ports/providers";
import { canView } from "./queries";

const MAX_BYTES = 8 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Runner uploads a document (ID, selfie, police clearance) or a job photo. */
export class UploadFile {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; bytes: Buffer; mime: string; purpose: FilePurpose }): Promise<StoredFile> {
    const { uow, ids, files } = this.deps;
    if (input.actor.role !== "RUNNER" || !input.actor.userId) throw forbidden("Only runners upload documents and photos");
    const ext = EXTENSIONS[input.mime];
    if (!ext) throw new AppError("VALIDATION", "UNSUPPORTED_FILE", "Upload a JPG, PNG, WebP photo or a PDF");
    if (input.mime === "application/pdf" && input.purpose.endsWith("_PHOTO")) throw new AppError("VALIDATION", "UNSUPPORTED_FILE", "Job proof must be a photo");
    if (input.bytes.length === 0) throw new AppError("VALIDATION", "EMPTY_FILE", "The file is empty");
    if (input.bytes.length > MAX_BYTES) throw new AppError("VALIDATION", "FILE_TOO_LARGE", "The file is larger than 8 MB");

    const path = await files.save(input.bytes, ext);
    return uow.run((r) =>
      r.files.create({ id: ids.newId(), ownerId: input.actor.userId!, purpose: input.purpose, mime: input.mime, sizeBytes: input.bytes.length, path }),
    );
  }
}

/** Download a file: the owner, an admin, or anyone who may view the job a photo is attached to. */
export class GetFile {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; fileId: string }): Promise<{ file: StoredFile; bytes: Buffer }> {
    const { uow, files } = this.deps;
    const file = await uow.run(async (r) => {
      const f = await r.files.findById(input.fileId);
      if (!f) throw notFound("File");
      if (input.actor.role === "ADMIN" || f.ownerId === input.actor.userId) return f;
      const photo = await r.photos.findByFileId(f.id);
      const job = photo ? await r.jobs.findById(photo.jobId) : null;
      if (job && canView(input.actor, job)) return f;
      throw forbidden("You cannot view this file");
    });
    return { file, bytes: await files.read(file.path) };
  }
}

const PHOTO_STATES: Record<PhotoKind, string[]> = {
  PICKUP: ["ACCEPTED", "AT_PICKUP", "PICKED_UP"],
  DROPOFF: ["AT_DROPOFF", "DELIVERED"],
};

/** Runner attaches photo proof (taken with the camera) to their job at pickup or drop-off. */
export class AttachJobPhoto {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; jobId: string; kind: PhotoKind; fileId: string }): Promise<JobPhoto> {
    const { uow, ids, clock, events } = this.deps;
    const photo = await uow.run(async (r) => {
      const job = await r.jobs.findById(input.jobId);
      if (!job) throw notFound("Job");
      if (input.actor.role !== "RUNNER" || input.actor.userId !== job.runnerId) throw forbidden("This is not your job");
      if (!PHOTO_STATES[input.kind].includes(job.status)) {
        throw new AppError("CONFLICT", "WRONG_STEP", `A ${input.kind.toLowerCase()} photo can't be added while the job is ${job.status}`);
      }
      const file = await r.files.findById(input.fileId);
      if (!file || file.ownerId !== input.actor.userId || file.purpose !== `${input.kind}_PHOTO`) {
        throw new AppError("VALIDATION", "BAD_FILE", "Upload the photo first, with the matching purpose");
      }
      const p = await r.photos.add({ id: ids.newId(), jobId: job.id, kind: input.kind, fileId: file.id, uploadedById: input.actor.userId! });
      await r.jobs.addEvent({
        jobId: job.id, action: `PHOTO_${input.kind}`, fromStatus: job.status, toStatus: job.status,
        actorRole: "RUNNER", actorId: input.actor.userId!, metadata: { fileId: file.id }, at: clock.now(),
      });
      return { photo: p, status: job.status };
    });
    events.publish(jobTopic(input.jobId), { type: "job.status", jobId: input.jobId, status: photo.status, action: `PHOTO_${input.kind}`, at: clock.now().toISOString() });
    return photo.photo;
  }
}
